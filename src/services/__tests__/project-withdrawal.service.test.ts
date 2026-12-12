import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AppError } from '../../utils/app-error'

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((_col: unknown, val: unknown) => ({ type: 'eq', val })),
  and: vi.fn((...args: unknown[]) => args),
  asc: vi.fn((col: unknown) => ({ type: 'asc', col })),
  sql: vi.fn(() => ({ type: 'sql' })),
}))

vi.mock('../../db/schema', () => ({
  projectWithdrawals: {
    id: 'id', projectId: 'projectId', description: 'description', amount: 'amount',
    year: 'year', month: 'month', notes: 'notes', createdBy: 'createdBy',
    createdAt: 'createdAt', updatedAt: 'updatedAt',
  },
  projects: { id: 'id', name: 'name' },
}))

import { createChain } from '../../__test-utils__/drizzle-chain'

vi.mock('../../db', () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}))

import {
  listWithdrawals,
  createWithdrawal,
  updateWithdrawal,
  removeWithdrawal,
} from '../project-withdrawal.service'
import { db } from '../../db'

describe('listWithdrawals', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('throws when project does not exist', async () => {
    const projectChain = createChain([])
    vi.mocked(db.select).mockReturnValueOnce(projectChain as never)

    await expect(listWithdrawals('missing', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 6 }))
      .rejects.toBeInstanceOf(AppError)
  })

  it('returns withdrawals in range', async () => {
    const projectChain = createChain([{ id: 'p1' }])
    const listChain = createChain([{ id: 'w1', amount: '5000.00' }])
    vi.mocked(db.select)
      .mockReturnValueOnce(projectChain as never)
      .mockReturnValueOnce(listChain as never)

    const result = await listWithdrawals('p1', { yearStart: 2026, monthStart: 1, yearEnd: 2026, monthEnd: 6 })

    expect(result).toEqual([{ id: 'w1', amount: '5000.00' }])
  })
})

describe('createWithdrawal', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('throws when project does not exist', async () => {
    const projectChain = createChain([])
    vi.mocked(db.select).mockReturnValueOnce(projectChain as never)

    await expect(createWithdrawal('missing', {
      description: 'Distribuicao', amount: '5000.00', year: 2026, month: 6,
    }, 'u1')).rejects.toBeInstanceOf(AppError)
  })

  it('creates a withdrawal', async () => {
    const projectChain = createChain([{ id: 'p1' }])
    vi.mocked(db.select).mockReturnValueOnce(projectChain as never)

    const created = { id: 'w1', projectId: 'p1', amount: '5000.00' }
    const insertChain = createChain([created])
    vi.mocked(db.insert).mockReturnValue(insertChain as never)

    const result = await createWithdrawal('p1', {
      description: 'Distribuicao', amount: '5000.00', year: 2026, month: 6,
    }, 'u1')

    expect(result).toEqual(created)
    expect(insertChain.values).toHaveBeenCalledWith(expect.objectContaining({ createdBy: 'u1' }))
  })
})

describe('updateWithdrawal', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('throws when withdrawal does not belong to project', async () => {
    const chain = createChain([{ id: 'w1', projectId: 'other' }])
    vi.mocked(db.select).mockReturnValueOnce(chain as never)

    await expect(updateWithdrawal('p1', 'w1', { amount: '1.00' })).rejects.toBeInstanceOf(AppError)
  })

  it('updates an existing withdrawal', async () => {
    const chain = createChain([{ id: 'w1', projectId: 'p1' }])
    vi.mocked(db.select).mockReturnValueOnce(chain as never)

    const updated = { id: 'w1', amount: '6000.00' }
    const updateChain = createChain([updated])
    vi.mocked(db.update).mockReturnValue(updateChain as never)

    const result = await updateWithdrawal('p1', 'w1', { amount: '6000.00' })

    expect(result).toEqual(updated)
  })
})

describe('removeWithdrawal', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('throws when withdrawal not found in project', async () => {
    const chain = createChain([])
    vi.mocked(db.select).mockReturnValueOnce(chain as never)

    await expect(removeWithdrawal('p1', 'missing')).rejects.toBeInstanceOf(AppError)
  })

  it('deletes an existing withdrawal', async () => {
    const chain = createChain([{ id: 'w1', projectId: 'p1' }])
    vi.mocked(db.select).mockReturnValueOnce(chain as never)

    const deleteChain = createChain([])
    vi.mocked(db.delete).mockReturnValue(deleteChain as never)

    await removeWithdrawal('p1', 'w1')

    expect(db.delete).toHaveBeenCalled()
  })
})
