import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((_col: unknown, val: unknown) => ({ type: 'eq', val })),
  and: vi.fn((...args: unknown[]) => args),
  count: vi.fn(() => 'count'),
  desc: vi.fn((col: unknown) => ({ type: 'desc', col })),
  inArray: vi.fn((_col: unknown, vals: unknown[]) => ({ type: 'inArray', vals })),
  ne: vi.fn((_col: unknown, val: unknown) => ({ type: 'ne', val })),
}))

vi.mock('../../db/schema', () => ({
  consultantProfiles: {
    id: 'id', userId: 'userId', hourlyRate: 'hourlyRate', contractType: 'contractType',
    allowOverlappingEntries: 'allowOverlappingEntries', createdAt: 'createdAt', updatedAt: 'updatedAt',
  },
  users: { id: 'id', name: 'name', email: 'email', role: 'role', isActive: 'isActive' },
  projectAllocations: { id: 'id', projectId: 'projectId', userId: 'userId' },
  projects: { id: 'id', name: 'name', status: 'status', billingRate: 'billingRate', isActive: 'isActive' },
  clients: { id: 'id', companyName: 'companyName' },
}))

vi.mock('../../utils/pagination', () => ({
  buildMeta: vi.fn((total: number, params: { page: number; limit: number }) => ({
    page: params.page, limit: params.limit, total, totalPages: Math.ceil(total / params.limit),
  })),
}))

import { createChain } from '../../__test-utils__/drizzle-chain'

vi.mock('../../db', () => ({
  db: {
    select: vi.fn(),
    selectDistinct: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
  },
}))

import { listConsultants, listConsultantsByScope } from '../consultant.service'
import { db } from '../../db'

describe('listConsultants', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('includes isActive for both active and inactive users', async () => {
    const mockData = [
      {
        id: 'cp1', userId: 'u1', userName: 'Ana Silva', userEmail: 'ana@test.com',
        userRole: 'consultor', isActive: true, hourlyRate: '50', contractType: 'pj',
        allowOverlappingEntries: false, createdAt: new Date(), updatedAt: new Date(),
      },
      {
        id: 'cp2', userId: 'u2', userName: 'Carlos Pereira', userEmail: 'carlos@test.com',
        userRole: 'consultor', isActive: false, hourlyRate: '40', contractType: 'clt',
        allowOverlappingEntries: false, createdAt: new Date(), updatedAt: new Date(),
      },
    ]
    const dataChain = createChain(mockData)
    const countChain = createChain([{ total: 2 }])
    vi.mocked(db.select)
      .mockReturnValueOnce(dataChain as never)
      .mockReturnValueOnce(countChain as never)

    const result = await listConsultants({ page: 1, limit: 20 })

    expect(result.data[0].isActive).toBe(true)
    expect(result.data[1].isActive).toBe(false)
  })
})

describe('listConsultantsByScope', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('super_admin branch returns isActive for each consultant', async () => {
    const mockData = [
      { id: 'u1', name: 'Ana Silva', isActive: true },
      { id: 'u2', name: 'Carlos Pereira', isActive: false },
    ]
    const chain = createChain(mockData)
    vi.mocked(db.select).mockReturnValue(chain as never)

    const result = await listConsultantsByScope('u-admin', 'super_admin')

    expect(result).toEqual(mockData)
  })

  it('gestor/consultor branch returns isActive for each consultant', async () => {
    const userProjectsChain = createChain([{ projectId: 'p1' }])
    vi.mocked(db.select).mockReturnValueOnce(userProjectsChain as never)

    const mockData = [{ id: 'u1', name: 'Ana Silva', isActive: true }]
    const distinctChain = createChain(mockData)
    vi.mocked(db.selectDistinct).mockReturnValue(distinctChain as never)

    const result = await listConsultantsByScope('u-gestor', 'gestor')

    expect(result).toEqual(mockData)
  })

  it('gestor/consultor branch returns empty array when user has no project allocations', async () => {
    const userProjectsChain = createChain([])
    vi.mocked(db.select).mockReturnValueOnce(userProjectsChain as never)

    const result = await listConsultantsByScope('u-gestor', 'gestor')

    expect(result).toEqual([])
    expect(db.selectDistinct).not.toHaveBeenCalled()
  })
})
