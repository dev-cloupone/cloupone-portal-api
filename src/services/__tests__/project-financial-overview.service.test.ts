import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AppError } from '../../utils/app-error'

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((_col: unknown, val: unknown) => ({ type: 'eq', val })),
  and: vi.fn((...args: unknown[]) => args),
  between: vi.fn((_col: unknown, from: unknown, to: unknown) => ({ type: 'between', from, to })),
  sql: vi.fn(() => ({ type: 'sql' })),
  sum: vi.fn(() => 'sum'),
}))

vi.mock('../../db/schema', () => ({
  projects: { id: 'id', name: 'name', billingType: 'billingType', fixedPriceTotal: 'fixedPriceTotal', budgetHours: 'budgetHours', budgetType: 'budgetType' },
  invoices: { id: 'id', projectId: 'projectId', year: 'year', month: 'month', invoiceType: 'invoiceType', totalAmount: 'totalAmount', status: 'status' },
  expenseInvoices: { id: 'id', projectId: 'projectId', periodStart: 'periodStart', totalAmount: 'totalAmount', status: 'status' },
  consultantPayments: { id: 'id', userId: 'userId', year: 'year', month: 'month', status: 'status' },
  consultantPaymentLines: { id: 'id', paymentId: 'paymentId', projectId: 'projectId', appliedHours: 'appliedHours', subtotal: 'subtotal' },
  expensePayments: { id: 'id', periodStart: 'periodStart', status: 'status' },
  expensePaymentItems: { id: 'id', expensePaymentId: 'expensePaymentId', expenseId: 'expenseId', amount: 'amount' },
  expenses: { id: 'id', projectId: 'projectId' },
  projectInstallments: { id: 'id', projectId: 'projectId', status: 'status', dueDate: 'dueDate' },
  projectAllocations: { id: 'id', projectId: 'projectId', userId: 'userId' },
  timeEntries: { id: 'id', userId: 'userId', projectId: 'projectId', date: 'date', adjustedHours: 'adjustedHours' },
  users: { id: 'id', name: 'name' },
}))

import { createChain } from '../../__test-utils__/drizzle-chain'

vi.mock('../../db', () => ({
  db: { select: vi.fn() },
}))

const mocks = vi.hoisted(() => ({
  listCosts: vi.fn(),
  listWithdrawals: vi.fn(),
}))

vi.mock('../project-cost.service', () => ({
  listCosts: mocks.listCosts,
}))

vi.mock('../project-withdrawal.service', () => ({
  listWithdrawals: mocks.listWithdrawals,
}))

import { getFinancialOverview } from '../project-financial-overview.service'
import { db } from '../../db'

const hourlyProject = { id: 'p1', name: 'Projeto Teste', billingType: 'hourly', fixedPriceTotal: null, budgetHours: 160, budgetType: 'monthly' }

function mockSequentialSelects(results: unknown[][]) {
  const mockFn = vi.mocked(db.select)
  for (const result of results) {
    mockFn.mockReturnValueOnce(createChain(result) as never)
  }
}

describe('getFinancialOverview', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.listCosts.mockResolvedValue([])
    mocks.listWithdrawals.mockResolvedValue([])
  })

  it('throws when project does not exist', async () => {
    mockSequentialSelects([[]])

    await expect(getFinancialOverview('missing', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 1 }))
      .rejects.toBeInstanceOf(AppError)
  })

  it('sums revenue by invoice type plus expense invoices into the monthly total', async () => {
    mockSequentialSelects([
      [hourlyProject], // project
      [{ year: 2026, month: 1, invoiceType: 'hourly', totalAmount: '5000.00' }], // invoices
      [{ periodStart: '2026-01-15', totalAmount: '500.00' }], // expense invoices
      [], // consultant payment lines
      [], // expense reimbursements
      [], // time entries
      [], // allocations
    ])

    const result = await getFinancialOverview('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 1 })

    expect(result.months).toHaveLength(1)
    expect(result.months[0].revenue).toEqual({ installments: 0, hourly: 5000, expenses: 500, total: 5500 })
    expect(result.summary.totalRevenue).toBe(5500)
  })

  it('uses project_allocations as the consultant universe, flagging months with no timesheet', async () => {
    mockSequentialSelects([
      [hourlyProject],
      [], // invoices
      [], // expense invoices
      [{ userId: 'u1', userName: 'Joao Silva', year: 2026, month: 1, appliedHours: '10.00', subtotal: '1000.00' }], // consultant payment lines (paid)
      [], // reimbursements
      [], // time entries: no hours logged this month
      [{ userId: 'u1', userName: 'Joao Silva' }], // allocations
    ])

    const result = await getFinancialOverview('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 1 })

    const month = result.months[0]
    expect(month.costs.consultants).toEqual([{ userId: 'u1', userName: 'Joao Silva', hours: 10, amount: 1000 }])
    expect(month.costs.consultantsTotal).toBe(1000)
    expect(month.hours.consultants).toEqual([{ userId: 'u1', userName: 'Joao Silva', hours: 0, hasNoTimesheet: true }])
  })

  it('sums expense reimbursements bucketed by the parent payment period', async () => {
    mockSequentialSelects([
      [hourlyProject],
      [],
      [],
      [],
      [
        { periodStart: '2026-01-10', amount: '200.00' },
        { periodStart: '2026-01-20', amount: '300.00' },
      ],
      [],
      [],
    ])

    const result = await getFinancialOverview('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 1 })

    expect(result.months[0].costs.expenseReimbursements).toBe(500)
  })

  it('computes margin, withdrawals and a running cumulative balance across months', async () => {
    mockSequentialSelects([
      [hourlyProject],
      [
        { year: 2026, month: 1, invoiceType: 'hourly', totalAmount: '1000.00' },
        { year: 2026, month: 2, invoiceType: 'hourly', totalAmount: '1000.00' },
      ],
      [],
      [],
      [],
      [],
      [],
    ])
    mocks.listWithdrawals.mockResolvedValue([
      { id: 'w1', projectId: 'p1', description: 'Saque', amount: '200.00', year: 2026, month: 1 },
    ])

    const result = await getFinancialOverview('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 2 })

    expect(result.months[0]).toMatchObject({ margin: 1000, withdrawalsTotal: 200, cumulativeBalance: 800 })
    expect(result.months[1]).toMatchObject({ margin: 1000, withdrawalsTotal: 0, cumulativeBalance: 1800 })
  })

  it('computes utilizationPercent per month when budgetType is monthly', async () => {
    mockSequentialSelects([
      [{ ...hourlyProject, budgetHours: 100, budgetType: 'monthly' }],
      [],
      [],
      [],
      [],
      [{ userId: 'u1', userName: 'Joao', year: 2026, month: 1, hours: '50' }],
      [],
    ])

    const result = await getFinancialOverview('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 1 })

    expect(result.months[0].hours.utilizationPercent).toBe(50)
  })

  it('computes utilizationPercent as a cumulative share of the budget when budgetType is total', async () => {
    mockSequentialSelects([
      [{ ...hourlyProject, budgetHours: 100, budgetType: 'total' }],
      [],
      [],
      [],
      [],
      [
        { userId: 'u1', userName: 'Joao', year: 2026, month: 1, hours: '30' },
        { userId: 'u1', userName: 'Joao', year: 2026, month: 2, hours: '40' },
      ],
      [],
    ])

    const result = await getFinancialOverview('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 2 })

    expect(result.months[0].hours.utilizationPercent).toBe(30)
    expect(result.months[1].hours.utilizationPercent).toBe(70)
  })

  it('flags months with a pending fixed-price installment', async () => {
    const fixedPriceProject = { ...hourlyProject, billingType: 'fixed_price' }
    mockSequentialSelects([
      [fixedPriceProject],
      [],
      [],
      [],
      [],
      [],
      [],
      [{ dueDate: '2026-01-20' }], // pending installments (only queried for fixed_price)
    ])

    const result = await getFinancialOverview('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 2 })

    expect(result.months[0].pendingInstallments).toBe(true)
    expect(result.months[1].pendingInstallments).toBe(false)
  })
})
