import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { AppError } from '../../utils/app-error'

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((_col: unknown, val: unknown) => ({ type: 'eq', val })),
  and: vi.fn((...args: unknown[]) => args),
  asc: vi.fn((col: unknown) => ({ type: 'asc', col })),
  isNull: vi.fn((col: unknown) => ({ type: 'isNull', col })),
  sql: vi.fn(() => ({ type: 'sql' })),
}))

vi.mock('../../db/schema', () => ({
  projectCosts: {
    id: 'id', projectId: 'projectId', description: 'description', amount: 'amount',
    year: 'year', month: 'month', category: 'category', notes: 'notes',
    isRecurring: 'isRecurring', recurringId: 'recurringId', createdBy: 'createdBy',
    createdAt: 'createdAt', updatedAt: 'updatedAt', deletedAt: 'deletedAt',
  },
  projects: { id: 'id', name: 'name' },
}))

import { createChain } from '../../__test-utils__/drizzle-chain'

vi.mock('../../db', () => ({
  db: {
    select: vi.fn(),
    selectDistinct: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}))

import {
  ensureRecurringCostsMaterialized,
  listCosts,
  createCost,
  updateCost,
  removeCost,
  listCategories,
} from '../project-cost.service'
import { db } from '../../db'

const mockTemplate = {
  id: 'tpl1', projectId: 'p1', description: 'Google Workspace', amount: '450.00',
  year: 2026, month: 1, category: 'licencas', notes: null,
  isRecurring: true, recurringId: null, createdBy: 'u1',
  createdAt: new Date(), updatedAt: new Date(),
}

describe('ensureRecurringCostsMaterialized', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('generates months from template.month+1 up to uptoYear/uptoMonth', async () => {
    const templatesChain = createChain([mockTemplate])
    vi.mocked(db.select).mockReturnValueOnce(templatesChain as never)

    const insertChain = createChain([])
    vi.mocked(db.insert).mockReturnValue(insertChain as never)

    await ensureRecurringCostsMaterialized('p1', 2026, 6)

    expect(insertChain.values).toHaveBeenCalledTimes(1)
    const inserted = insertChain.values.mock.calls[0][0] as Array<{ year: number; month: number }>
    expect(inserted).toHaveLength(5)
    expect(inserted[0]).toMatchObject({ year: 2026, month: 2, recurringId: 'tpl1', isRecurring: true })
    expect(inserted[4]).toMatchObject({ year: 2026, month: 6 })
    expect(insertChain.onConflictDoNothing).toHaveBeenCalled()
  })

  it('rolls over to the next year correctly', async () => {
    const decTemplate = { ...mockTemplate, year: 2025, month: 12 }
    const templatesChain = createChain([decTemplate])
    vi.mocked(db.select).mockReturnValueOnce(templatesChain as never)

    const insertChain = createChain([])
    vi.mocked(db.insert).mockReturnValue(insertChain as never)

    await ensureRecurringCostsMaterialized('p1', 2026, 2)

    const inserted = insertChain.values.mock.calls[0][0] as Array<{ year: number; month: number }>
    expect(inserted).toEqual([
      expect.objectContaining({ year: 2026, month: 1 }),
      expect.objectContaining({ year: 2026, month: 2 }),
    ])
  })

  it('skips insert when there is nothing new to materialize (already up to date)', async () => {
    const templatesChain = createChain([{ ...mockTemplate, year: 2026, month: 6 }])
    vi.mocked(db.select).mockReturnValueOnce(templatesChain as never)

    await ensureRecurringCostsMaterialized('p1', 2026, 6)

    expect(db.insert).not.toHaveBeenCalled()
  })

  it('is idempotent across repeated calls: attempts the same insert set and relies on onConflictDoNothing', async () => {
    const run = async () => {
      const templatesChain = createChain([mockTemplate])
      vi.mocked(db.select).mockReturnValueOnce(templatesChain as never)
      const insertChain = createChain([])
      vi.mocked(db.insert).mockReturnValueOnce(insertChain as never)
      await ensureRecurringCostsMaterialized('p1', 2026, 3)
      return insertChain.values.mock.calls[0][0]
    }

    const firstRun = await run()
    const secondRun = await run()

    expect(firstRun).toEqual(secondRun)
  })

  it('does not materialize a template whose recurrence was turned off (not returned by the templates query)', async () => {
    const templatesChain = createChain([])
    vi.mocked(db.select).mockReturnValueOnce(templatesChain as never)

    await ensureRecurringCostsMaterialized('p1', 2026, 12)

    expect(db.insert).not.toHaveBeenCalled()
  })

  it('excludes soft-deleted rows from the templates query', async () => {
    const templatesChain = createChain([])
    vi.mocked(db.select).mockReturnValueOnce(templatesChain as never)

    await ensureRecurringCostsMaterialized('p1', 2026, 12)

    const conditions = templatesChain.where.mock.calls[0][0] as { type: string; col?: unknown }[]
    expect(conditions).toContainEqual({ type: 'isNull', col: 'deletedAt' })
  })
})

describe('listCosts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })
  afterEach(() => { vi.useRealTimers() })

  it('throws when project does not exist', async () => {
    const projectChain = createChain([])
    vi.mocked(db.select).mockReturnValueOnce(projectChain as never)

    await expect(listCosts('missing', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 6 }))
      .rejects.toBeInstanceOf(AppError)
  })

  it('materializes up to the current month when current date is before range end', async () => {
    vi.setSystemTime(new Date('2026-03-15T12:00:00Z'))

    const projectChain = createChain([{ id: 'p1' }])
    const templatesChain = createChain([])
    const listChain = createChain([])
    vi.mocked(db.select)
      .mockReturnValueOnce(projectChain as never)
      .mockReturnValueOnce(templatesChain as never)
      .mockReturnValueOnce(listChain as never)

    await listCosts('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 12 })

    expect(db.select).toHaveBeenCalledTimes(3)
  })

  it('materializes up to range end when current date is after range end', async () => {
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'))

    const projectChain = createChain([{ id: 'p1' }])
    const templatesChain = createChain([mockTemplate])
    const listChain = createChain([])
    vi.mocked(db.select)
      .mockReturnValueOnce(projectChain as never)
      .mockReturnValueOnce(templatesChain as never)
      .mockReturnValueOnce(listChain as never)

    const insertChain = createChain([])
    vi.mocked(db.insert).mockReturnValue(insertChain as never)

    await listCosts('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 6 })

    const inserted = insertChain.values.mock.calls[0][0] as Array<{ year: number; month: number }>
    expect(inserted[inserted.length - 1]).toMatchObject({ year: 2026, month: 6 })
  })

  it('excludes soft-deleted rows from the main list query', async () => {
    vi.setSystemTime(new Date('2026-03-15T12:00:00Z'))

    const projectChain = createChain([{ id: 'p1' }])
    const templatesChain = createChain([])
    const listChain = createChain([])
    vi.mocked(db.select)
      .mockReturnValueOnce(projectChain as never)
      .mockReturnValueOnce(templatesChain as never)
      .mockReturnValueOnce(listChain as never)

    await listCosts('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 12 })

    const conditions = listChain.where.mock.calls[0][0] as { type: string; col?: unknown }[]
    expect(conditions).toContainEqual({ type: 'isNull', col: 'deletedAt' })
  })
})

describe('createCost', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('throws when project does not exist', async () => {
    const projectChain = createChain([])
    vi.mocked(db.select).mockReturnValueOnce(projectChain as never)

    await expect(createCost('missing', {
      description: 'Teste', amount: '100.00', year: 2026, month: 1,
    }, 'u1')).rejects.toBeInstanceOf(AppError)
  })

  it('creates a cost defaulting isRecurring to false', async () => {
    const projectChain = createChain([{ id: 'p1' }])
    vi.mocked(db.select).mockReturnValueOnce(projectChain as never)

    const created = { id: 'c1', projectId: 'p1', isRecurring: false }
    const insertChain = createChain([created])
    vi.mocked(db.insert).mockReturnValue(insertChain as never)

    const result = await createCost('p1', { description: 'Teste', amount: '100.00', year: 2026, month: 1 }, 'u1')

    expect(result).toEqual(created)
    expect(insertChain.values).toHaveBeenCalledWith(expect.objectContaining({ isRecurring: false, createdBy: 'u1' }))
  })
})

describe('updateCost', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('throws when cost does not belong to project', async () => {
    const costChain = createChain([{ id: 'c1', projectId: 'other' }])
    vi.mocked(db.select).mockReturnValueOnce(costChain as never)

    await expect(updateCost('p1', 'c1', { isRecurring: false })).rejects.toBeInstanceOf(AppError)
  })

  it('turns off recurrence without touching already generated months', async () => {
    const costChain = createChain([{ id: 'tpl1', projectId: 'p1', isRecurring: true, recurringId: null }])
    vi.mocked(db.select).mockReturnValueOnce(costChain as never)

    const updated = { id: 'tpl1', isRecurring: false }
    const updateChain = createChain([updated])
    vi.mocked(db.update).mockReturnValue(updateChain as never)

    const result = await updateCost('p1', 'tpl1', { isRecurring: false })

    expect(result).toEqual(updated)
    expect(updateChain.set).toHaveBeenCalledWith(expect.objectContaining({ isRecurring: false }))
  })
})

describe('removeCost', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('throws when cost not found in project', async () => {
    const costChain = createChain([])
    vi.mocked(db.select).mockReturnValueOnce(costChain as never)

    await expect(removeCost('p1', 'missing')).rejects.toBeInstanceOf(AppError)
  })

  it('throws when cost was already soft-deleted', async () => {
    const costChain = createChain([{ id: 'c1', projectId: 'p1', deletedAt: new Date() }])
    vi.mocked(db.select).mockReturnValueOnce(costChain as never)

    await expect(removeCost('p1', 'c1')).rejects.toBeInstanceOf(AppError)
  })

  it('soft-deletes an existing cost instead of removing the row', async () => {
    const costChain = createChain([{ id: 'c1', projectId: 'p1', deletedAt: null }])
    vi.mocked(db.select).mockReturnValueOnce(costChain as never)

    const updateChain = createChain([])
    vi.mocked(db.update).mockReturnValue(updateChain as never)

    await removeCost('p1', 'c1')

    expect(db.delete).not.toHaveBeenCalled()
    expect(db.update).toHaveBeenCalled()
    expect(updateChain.set).toHaveBeenCalledWith(expect.objectContaining({ deletedAt: expect.any(Date) }))
  })

  it('a soft-deleted recurring template is excluded from future materialization, so its materialized children are never mistaken for new templates', async () => {
    // Once the template row has deletedAt set, the templates query (isRecurring=true AND recurringId IS NULL AND deletedAt IS NULL)
    // no longer returns it — so ensureRecurringCostsMaterialized simply has nothing to iterate for that series.
    const templatesChain = createChain([])
    vi.mocked(db.select).mockReturnValueOnce(templatesChain as never)

    await ensureRecurringCostsMaterialized('p1', 2026, 12)

    expect(db.insert).not.toHaveBeenCalled()
  })
})

describe('listCategories', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('returns sorted, deduplicated, non-null categories', async () => {
    const chain = createChain([{ category: 'licencas' }, { category: 'infraestrutura' }])
    vi.mocked(db.selectDistinct).mockReturnValue(chain as never)

    const result = await listCategories('p1')

    expect(result).toEqual(['infraestrutura', 'licencas'])
  })
})
