import * as XLSX from 'xlsx';
import type { getFinancialOverview } from './project-financial-overview.service';

type FinancialOverview = Awaited<ReturnType<typeof getFinancialOverview>>;
type MonthEntry = FinancialOverview['months'][number];

const MONTH_LABELS = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
];

function monthLabel(month: MonthEntry): string {
  return `${MONTH_LABELS[month.month - 1]}/${month.year}`;
}

function monthHeaderRow(months: MonthEntry[], firstColumnLabel: string): (string | number)[] {
  return [firstColumnLabel, ...months.map(monthLabel), 'Total'];
}

function pivotRow(label: string, values: number[]): (string | number)[] {
  const total = values.reduce((acc, v) => acc + v, 0);
  return [label, ...values, total];
}

function normalizeDescription(description: string): string {
  return description.trim().toLowerCase();
}

function operationalSeriesKey(cost: { id: string; description: string; isRecurring: boolean; recurringId: string | null }): string {
  if (cost.recurringId) return cost.recurringId;
  if (cost.isRecurring) return cost.id;
  return normalizeDescription(cost.description);
}

function buildRevenueSheet(months: MonthEntry[]): XLSX.WorkSheet {
  const aoa = [
    monthHeaderRow(months, 'Receita'),
    pivotRow('Parcelas pagas', months.map((m) => m.revenue.installments)),
    pivotRow('Faturamento por hora', months.map((m) => m.revenue.hourly)),
    pivotRow('Faturamento de despesas', months.map((m) => m.revenue.expenses)),
    pivotRow('Subtotal Receitas', months.map((m) => m.revenue.total)),
  ];
  return XLSX.utils.aoa_to_sheet(aoa);
}

function buildCostsSheet(months: MonthEntry[]): XLSX.WorkSheet {
  const consultantNames = months[0]?.costs.consultants.map((c) => c.userName) ?? [];

  const aoa: (string | number)[][] = [monthHeaderRow(months, 'Custo')];

  consultantNames.forEach((name, idx) => {
    aoa.push(pivotRow(name, months.map((m) => m.costs.consultants[idx]?.amount ?? 0)));
  });
  aoa.push(pivotRow('Subtotal Consultores', months.map((m) => m.costs.consultantsTotal)));
  aoa.push(pivotRow('Reembolso de despesas', months.map((m) => m.costs.expenseReimbursements)));

  const seriesLabels = new Map<string, string>();
  for (const m of months) {
    for (const cost of m.costs.operational) {
      const key = operationalSeriesKey(cost);
      if (!seriesLabels.has(key)) seriesLabels.set(key, cost.description);
    }
  }
  for (const [key, label] of seriesLabels) {
    const values = months.map((m) => {
      const match = m.costs.operational.find((c) => operationalSeriesKey(c) === key);
      return match?.amount ?? 0;
    });
    aoa.push(pivotRow(label, values));
  }
  aoa.push(pivotRow('Subtotal Custos Operacionais', months.map((m) => m.costs.operationalTotal)));
  aoa.push(pivotRow('Subtotal Custos', months.map((m) => m.costs.total)));

  return XLSX.utils.aoa_to_sheet(aoa);
}

function buildHoursSheet(months: MonthEntry[]): XLSX.WorkSheet {
  const consultantNames = months[0]?.hours.consultants.map((c) => c.userName) ?? [];

  const aoa: (string | number)[][] = [monthHeaderRow(months, 'Horas')];
  consultantNames.forEach((name, idx) => {
    aoa.push(pivotRow(name, months.map((m) => m.hours.consultants[idx]?.hours ?? 0)));
  });
  aoa.push(pivotRow('Total Horas', months.map((m) => m.hours.totalHours)));
  aoa.push(pivotRow('Orçamento', months.map((m) => m.hours.budgetHours ?? 0)));
  aoa.push(pivotRow('% Utilização', months.map((m) => Math.round(m.hours.utilizationPercent * 100) / 100)));

  return XLSX.utils.aoa_to_sheet(aoa);
}

function buildResultSheet(months: MonthEntry[]): XLSX.WorkSheet {
  const aoa = [
    monthHeaderRow(months, 'Resultado'),
    pivotRow('Margem Bruta', months.map((m) => m.margin)),
    pivotRow('Margem %', months.map((m) => Math.round(m.marginPercent * 100) / 100)),
    pivotRow('Saques', months.map((m) => m.withdrawalsTotal)),
    pivotRow('Saldo Acumulado', months.map((m) => m.cumulativeBalance)),
  ];
  return XLSX.utils.aoa_to_sheet(aoa);
}

function buildSummarySheet(overview: FinancialOverview): XLSX.WorkSheet {
  const aoa = [
    ['Indicador', 'Valor'],
    ['Receita Total', overview.summary.totalRevenue],
    ['Custo Total', overview.summary.totalCost],
    ['Margem Bruta', overview.summary.grossMargin],
    ['Margem %', Math.round(overview.summary.marginPercent * 100) / 100],
    ['Saques', overview.summary.totalWithdrawals],
    ['Saldo', overview.summary.balance],
  ];
  return XLSX.utils.aoa_to_sheet(aoa);
}

export function buildFinancialOverviewWorkbook(overview: FinancialOverview): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, buildRevenueSheet(overview.months), 'Receitas');
  XLSX.utils.book_append_sheet(workbook, buildCostsSheet(overview.months), 'Custos');
  XLSX.utils.book_append_sheet(workbook, buildHoursSheet(overview.months), 'Horas');
  XLSX.utils.book_append_sheet(workbook, buildResultSheet(overview.months), 'Resultado');
  XLSX.utils.book_append_sheet(workbook, buildSummarySheet(overview), 'Resumo');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function buildFinancialOverviewExportFilename(projectName: string, now: Date = new Date()): string {
  const slug = projectName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  const timestamp = now.toISOString().slice(0, 10);
  return `visao-financeira-${slug}-${timestamp}.xlsx`;
}
