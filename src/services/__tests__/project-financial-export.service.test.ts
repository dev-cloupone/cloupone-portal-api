import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { buildFinancialOverviewWorkbook, buildFinancialOverviewExportFilename } from '../project-financial-export.service'

function makeOverview() {
  return {
    project: { id: 'p1', name: 'Projeto Teste', billingType: 'hourly' as const, fixedPriceTotal: null, budgetHours: 100, budgetType: 'monthly' as const },
    summary: { totalRevenue: 5000, totalCost: 2000, grossMargin: 3000, marginPercent: 60, totalWithdrawals: 500, balance: 2500 },
    months: [
      {
        year: 2026, month: 1,
        revenue: { installments: 0, hourly: 5000, expenses: 0, total: 5000 },
        costs: {
          consultants: [{ userId: 'u1', userName: 'Joao Silva', hours: 40, amount: 1500 }],
          consultantsTotal: 1500,
          expenseReimbursements: 0,
          operational: [{ id: 'c1', description: 'Google Workspace', amount: 500, category: 'licencas', notes: null, isRecurring: true, recurringId: null }],
          operationalTotal: 500,
          total: 2000,
        },
        hours: {
          consultants: [{ userId: 'u1', userName: 'Joao Silva', hours: 40, hasNoTimesheet: false }],
          totalHours: 40,
          budgetHours: 100,
          utilizationPercent: 40,
        },
        withdrawals: [{ id: 'w1', description: 'Saque', amount: 500 }],
        withdrawalsTotal: 500,
        margin: 3000,
        marginPercent: 60,
        cumulativeBalance: 2500,
        pendingInstallments: false,
      },
    ],
  }
}

describe('buildFinancialOverviewWorkbook', () => {
  it('builds a workbook with the 5 expected sheets', () => {
    const buffer = buildFinancialOverviewWorkbook(makeOverview())
    const workbook = XLSX.read(buffer, { type: 'buffer' })

    expect(workbook.SheetNames).toEqual(['Receitas', 'Custos', 'Horas', 'Resultado', 'Resumo'])
  })

  it('pivots revenue rows by month with a trailing Total column', () => {
    const buffer = buildFinancialOverviewWorkbook(makeOverview())
    const workbook = XLSX.read(buffer, { type: 'buffer' })
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets['Receitas'], { header: 1 }) as unknown[][]

    expect(rows[0]).toEqual(['Receita', 'Jan/2026', 'Total'])
    expect(rows.find((r) => r[0] === 'Faturamento por hora')).toEqual(['Faturamento por hora', 5000, 5000])
  })

  it('groups recurring operational costs into a single labeled row', () => {
    const buffer = buildFinancialOverviewWorkbook(makeOverview())
    const workbook = XLSX.read(buffer, { type: 'buffer' })
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets['Custos'], { header: 1 }) as unknown[][]

    expect(rows.find((r) => r[0] === 'Google Workspace')).toEqual(['Google Workspace', 500, 500])
    expect(rows.find((r) => r[0] === 'Subtotal Custos')).toEqual(['Subtotal Custos', 2000, 2000])
  })

  it('includes summary indicators in the Resumo sheet', () => {
    const buffer = buildFinancialOverviewWorkbook(makeOverview())
    const workbook = XLSX.read(buffer, { type: 'buffer' })
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets['Resumo'], { header: 1 }) as unknown[][]

    expect(rows).toContainEqual(['Saldo', 2500])
  })
})

describe('buildFinancialOverviewExportFilename', () => {
  it('slugifies the project name and appends a date', () => {
    const filename = buildFinancialOverviewExportFilename('Projeto ABC & Cia', new Date('2026-03-15T12:00:00Z'))

    expect(filename).toBe('visao-financeira-projeto-abc-cia-2026-03-15.xlsx')
  })
})
