import { eq, and, between, sql, sum } from 'drizzle-orm';
import { db } from '../db';
import {
  projects,
  invoices,
  expenseInvoices,
  consultantPayments,
  consultantPaymentLines,
  expensePayments,
  expensePaymentItems,
  expenses,
  projectInstallments,
  projectAllocations,
  timeEntries,
  users,
} from '../db/schema';
import { appError } from '../utils/app-error';
import { monthsRangeCondition } from '../utils/month-range';
import * as projectCostService from './project-cost.service';
import * as projectWithdrawalService from './project-withdrawal.service';

const MSG = {
  PROJECT_NOT_FOUND: { message: 'Projeto não encontrado.', code: 'FINANCIAL_OVERVIEW_PROJECT_NOT_FOUND' },
} as const;

export type MonthRange = { yearStart: number; monthStart: number; yearEnd: number; monthEnd: number };

function periodBounds(yearStart: number, monthStart: number, yearEnd: number, monthEnd: number) {
  const from = `${yearStart}-${String(monthStart).padStart(2, '0')}-01`;
  const lastDay = new Date(yearEnd, monthEnd, 0).getDate();
  const to = `${yearEnd}-${String(monthEnd).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { from, to };
}

function monthKey(year: number, month: number) {
  return `${year}-${month}`;
}

function keyFromDateString(dateStr: string) {
  const [year, month] = dateStr.split('-');
  return monthKey(Number(year), Number(month));
}

function addToMap<T>(map: Map<string, T>, key: string, factory: () => T): T {
  let entry = map.get(key);
  if (!entry) {
    entry = factory();
    map.set(key, entry);
  }
  return entry;
}

type ConsultantCost = { userId: string; userName: string; hours: number; amount: number };
type ConsultantHours = { userId: string; userName: string; hours: number; hasNoTimesheet: boolean };
type OperationalCost = { id: string; description: string; amount: number; category: string | null; notes: string | null; isRecurring: boolean; recurringId: string | null };
type WithdrawalEntry = { id: string; description: string; amount: number };

type MonthEntry = {
  year: number;
  month: number;
  revenue: { installments: number; hourly: number; expenses: number; total: number };
  costs: { consultants: ConsultantCost[]; consultantsTotal: number; expenseReimbursements: number; operational: OperationalCost[]; operationalTotal: number; total: number };
  hours: { consultants: ConsultantHours[]; totalHours: number; budgetHours: number | null; utilizationPercent: number };
  withdrawals: WithdrawalEntry[];
  withdrawalsTotal: number;
  margin: number;
  marginPercent: number;
  cumulativeBalance: number;
  pendingInstallments: boolean;
};

export async function getFinancialOverview(projectId: string, range: MonthRange) {
  const { yearStart, monthStart, yearEnd, monthEnd } = range;

  const [project] = await db.select({
    id: projects.id,
    name: projects.name,
    billingType: projects.billingType,
    fixedPriceTotal: projects.fixedPriceTotal,
    budgetHours: projects.budgetHours,
    budgetType: projects.budgetType,
  }).from(projects).where(eq(projects.id, projectId)).limit(1);

  if (!project) throw appError(MSG.PROJECT_NOT_FOUND, 404);

  const { from, to } = periodBounds(yearStart, monthStart, yearEnd, monthEnd);
  const budgetHours = project.budgetHours ?? null;
  const budgetType = project.budgetType === 'total' ? 'total' : 'monthly';

  // 1. Invoices (hourly + fixed_price), paid
  const invoiceRows = await db.select({
    year: invoices.year,
    month: invoices.month,
    invoiceType: invoices.invoiceType,
    totalAmount: invoices.totalAmount,
  }).from(invoices).where(and(
    eq(invoices.projectId, projectId),
    eq(invoices.status, 'paid'),
    monthsRangeCondition(invoices.year, invoices.month, yearStart, monthStart, yearEnd, monthEnd),
  ));

  const revenueMap = new Map<string, { installments: number; hourly: number }>();
  for (const row of invoiceRows) {
    const key = monthKey(row.year, row.month);
    const entry = addToMap(revenueMap, key, () => ({ installments: 0, hourly: 0 }));
    if (row.invoiceType === 'fixed_price') entry.installments += Number(row.totalAmount);
    else entry.hourly += Number(row.totalAmount);
  }

  // 2. Expense invoices (revenue from pass-through expenses), paid
  const expenseInvoiceRows = await db.select({
    periodStart: expenseInvoices.periodStart,
    totalAmount: expenseInvoices.totalAmount,
  }).from(expenseInvoices).where(and(
    eq(expenseInvoices.projectId, projectId),
    eq(expenseInvoices.status, 'paid'),
    between(expenseInvoices.periodStart, from, to),
  ));

  const expenseRevenueMap = new Map<string, number>();
  for (const row of expenseInvoiceRows) {
    const key = keyFromDateString(row.periodStart);
    expenseRevenueMap.set(key, (expenseRevenueMap.get(key) ?? 0) + Number(row.totalAmount));
  }

  // 3. Consultant payments (cost), paid
  const consultantRows = await db.select({
    userId: consultantPayments.userId,
    userName: users.name,
    year: consultantPayments.year,
    month: consultantPayments.month,
    appliedHours: consultantPaymentLines.appliedHours,
    subtotal: consultantPaymentLines.subtotal,
  }).from(consultantPaymentLines)
    .innerJoin(consultantPayments, eq(consultantPaymentLines.paymentId, consultantPayments.id))
    .innerJoin(users, eq(consultantPayments.userId, users.id))
    .where(and(
      eq(consultantPaymentLines.projectId, projectId),
      eq(consultantPayments.status, 'paid'),
      monthsRangeCondition(consultantPayments.year, consultantPayments.month, yearStart, monthStart, yearEnd, monthEnd),
    ));

  const consultantCostMap = new Map<string, Map<string, ConsultantCost>>();
  const consultantDirectory = new Map<string, string>();
  for (const row of consultantRows) {
    consultantDirectory.set(row.userId, row.userName);
    const key = monthKey(row.year, row.month);
    const monthMap = addToMap(consultantCostMap, key, () => new Map<string, ConsultantCost>());
    const entry = addToMap(monthMap, row.userId, () => ({ userId: row.userId, userName: row.userName, hours: 0, amount: 0 }));
    entry.hours += Number(row.appliedHours);
    entry.amount += Number(row.subtotal);
  }

  // 4. Expense reimbursements (cost), paid
  const reimbursementRows = await db.select({
    periodStart: expensePayments.periodStart,
    amount: expensePaymentItems.amount,
  }).from(expensePaymentItems)
    .innerJoin(expenses, eq(expensePaymentItems.expenseId, expenses.id))
    .innerJoin(expensePayments, eq(expensePaymentItems.expensePaymentId, expensePayments.id))
    .where(and(
      eq(expenses.projectId, projectId),
      eq(expensePayments.status, 'paid'),
      between(expensePayments.periodStart, from, to),
    ));

  const reimbursementMap = new Map<string, number>();
  for (const row of reimbursementRows) {
    const key = keyFromDateString(row.periodStart);
    reimbursementMap.set(key, (reimbursementMap.get(key) ?? 0) + Number(row.amount));
  }

  // 5. Operational costs (materializes recurring templates on-demand)
  const operationalCosts = await projectCostService.listCosts(projectId, range);
  const operationalMap = new Map<string, OperationalCost[]>();
  for (const row of operationalCosts) {
    const key = monthKey(row.year, row.month);
    addToMap(operationalMap, key, () => []).push({
      id: row.id,
      description: row.description,
      amount: Number(row.amount),
      category: row.category,
      notes: row.notes,
      isRecurring: row.isRecurring,
      recurringId: row.recurringId,
    });
  }

  // 6. Withdrawals
  const withdrawalRows = await projectWithdrawalService.listWithdrawals(projectId, range);
  const withdrawalMap = new Map<string, WithdrawalEntry[]>();
  for (const row of withdrawalRows) {
    const key = monthKey(row.year, row.month);
    addToMap(withdrawalMap, key, () => []).push({
      id: row.id,
      description: row.description,
      amount: Number(row.amount),
    });
  }

  // 7. Hours (time entries), independent of payment/invoice status
  const timeRows = await db.select({
    userId: timeEntries.userId,
    userName: users.name,
    year: sql<number>`EXTRACT(YEAR FROM ${timeEntries.date})::integer`,
    month: sql<number>`EXTRACT(MONTH FROM ${timeEntries.date})::integer`,
    hours: sum(timeEntries.adjustedHours),
  }).from(timeEntries)
    .innerJoin(users, eq(timeEntries.userId, users.id))
    .where(and(
      eq(timeEntries.projectId, projectId),
      between(timeEntries.date, from, to),
    ))
    .groupBy(timeEntries.userId, users.name, sql`EXTRACT(YEAR FROM ${timeEntries.date})`, sql`EXTRACT(MONTH FROM ${timeEntries.date})`);

  const hoursMap = new Map<string, Map<string, ConsultantHours>>();
  for (const row of timeRows) {
    consultantDirectory.set(row.userId, row.userName);
    const key = monthKey(row.year, row.month);
    const monthMap = addToMap(hoursMap, key, () => new Map<string, ConsultantHours>());
    monthMap.set(row.userId, { userId: row.userId, userName: row.userName, hours: Number(row.hours), hasNoTimesheet: false });
  }

  // Allocated consultants are always part of the directory, even with zero activity in the range
  const allocationRows = await db.select({
    userId: projectAllocations.userId,
    userName: users.name,
  }).from(projectAllocations)
    .innerJoin(users, eq(projectAllocations.userId, users.id))
    .where(eq(projectAllocations.projectId, projectId));

  for (const row of allocationRows) {
    consultantDirectory.set(row.userId, row.userName);
  }

  // Pending fixed-price installments, bucketed by due month
  const pendingByMonth = new Set<string>();
  if (project.billingType === 'fixed_price') {
    const pendingInstallmentRows = await db.select({ dueDate: projectInstallments.dueDate })
      .from(projectInstallments)
      .where(and(
        eq(projectInstallments.projectId, projectId),
        eq(projectInstallments.status, 'pending'),
        sql`${projectInstallments.dueDate} IS NOT NULL`,
        between(projectInstallments.dueDate, from, to),
      ));
    for (const row of pendingInstallmentRows) {
      if (row.dueDate) pendingByMonth.add(keyFromDateString(row.dueDate));
    }
  }

  const consultantIds = [...consultantDirectory.keys()];

  const months: MonthEntry[] = [];
  let runningBalance = 0;
  let cumulativeHours = 0;

  let y = yearStart;
  let m = monthStart;
  while (y < yearEnd || (y === yearEnd && m <= monthEnd)) {
    const key = monthKey(y, m);

    const revenueEntry = revenueMap.get(key) ?? { installments: 0, hourly: 0 };
    const expensesRevenue = expenseRevenueMap.get(key) ?? 0;
    const revenueTotal = revenueEntry.installments + revenueEntry.hourly + expensesRevenue;

    const consultantCostsForMonth = consultantCostMap.get(key);
    const costsConsultants: ConsultantCost[] = consultantIds.map((userId) => {
      const entry = consultantCostsForMonth?.get(userId);
      return entry ?? { userId, userName: consultantDirectory.get(userId)!, hours: 0, amount: 0 };
    });
    const consultantsTotal = costsConsultants.reduce((acc, c) => acc + c.amount, 0);

    const expenseReimbursements = reimbursementMap.get(key) ?? 0;
    const operational = operationalMap.get(key) ?? [];
    const operationalTotal = operational.reduce((acc, c) => acc + c.amount, 0);
    const costsTotal = consultantsTotal + expenseReimbursements + operationalTotal;

    const hoursForMonth = hoursMap.get(key);
    const hoursConsultants: ConsultantHours[] = consultantIds.map((userId) => {
      const entry = hoursForMonth?.get(userId);
      if (entry) return entry;
      return { userId, userName: consultantDirectory.get(userId)!, hours: 0, hasNoTimesheet: true };
    });
    const totalHours = hoursConsultants.reduce((acc, c) => acc + c.hours, 0);
    cumulativeHours += totalHours;

    const utilizationPercent = budgetHours
      ? budgetType === 'total'
        ? (cumulativeHours / budgetHours) * 100
        : (totalHours / budgetHours) * 100
      : 0;

    const withdrawals = withdrawalMap.get(key) ?? [];
    const withdrawalsTotal = withdrawals.reduce((acc, w) => acc + w.amount, 0);

    const margin = revenueTotal - costsTotal;
    const marginPercent = revenueTotal > 0 ? (margin / revenueTotal) * 100 : 0;
    runningBalance += margin - withdrawalsTotal;

    months.push({
      year: y,
      month: m,
      revenue: { installments: revenueEntry.installments, hourly: revenueEntry.hourly, expenses: expensesRevenue, total: revenueTotal },
      costs: { consultants: costsConsultants, consultantsTotal, expenseReimbursements, operational, operationalTotal, total: costsTotal },
      hours: { consultants: hoursConsultants, totalHours, budgetHours, utilizationPercent },
      withdrawals,
      withdrawalsTotal,
      margin,
      marginPercent,
      cumulativeBalance: runningBalance,
      pendingInstallments: pendingByMonth.has(key),
    });

    m++;
    if (m > 12) { m = 1; y++; }
  }

  const totalRevenue = months.reduce((acc, mo) => acc + mo.revenue.total, 0);
  const totalCost = months.reduce((acc, mo) => acc + mo.costs.total, 0);
  const grossMargin = totalRevenue - totalCost;
  const marginPercent = totalRevenue > 0 ? (grossMargin / totalRevenue) * 100 : 0;
  const totalWithdrawals = months.reduce((acc, mo) => acc + mo.withdrawalsTotal, 0);

  return {
    project: {
      id: project.id,
      name: project.name,
      billingType: project.billingType,
      fixedPriceTotal: project.fixedPriceTotal != null ? Number(project.fixedPriceTotal) : null,
      budgetHours,
      budgetType,
    },
    summary: {
      totalRevenue,
      totalCost,
      grossMargin,
      marginPercent,
      totalWithdrawals,
      balance: grossMargin - totalWithdrawals,
    },
    months,
  };
}
