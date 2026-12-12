import { eq, and, asc } from 'drizzle-orm';
import { db } from '../db';
import { projectWithdrawals, projects } from '../db/schema';
import { appError } from '../utils/app-error';
import { monthsRangeCondition as sharedMonthsRangeCondition } from '../utils/month-range';

const MSG = {
  NOT_FOUND: { message: 'Saque não encontrado.', code: 'PROJECT_WITHDRAWAL_NOT_FOUND' },
  PROJECT_NOT_FOUND: { message: 'Projeto não encontrado.', code: 'PROJECT_WITHDRAWAL_PROJECT_NOT_FOUND' },
} as const;

export type MonthRange = { yearStart: number; monthStart: number; yearEnd: number; monthEnd: number };

function monthsRangeCondition(yearStart: number, monthStart: number, yearEnd: number, monthEnd: number) {
  return sharedMonthsRangeCondition(projectWithdrawals.year, projectWithdrawals.month, yearStart, monthStart, yearEnd, monthEnd);
}

async function assertProjectExists(projectId: string) {
  const [project] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) throw appError(MSG.PROJECT_NOT_FOUND, 404);
}

export async function listWithdrawals(projectId: string, range: MonthRange) {
  await assertProjectExists(projectId);

  return db.select().from(projectWithdrawals)
    .where(and(
      eq(projectWithdrawals.projectId, projectId),
      monthsRangeCondition(range.yearStart, range.monthStart, range.yearEnd, range.monthEnd),
    ))
    .orderBy(asc(projectWithdrawals.year), asc(projectWithdrawals.month), asc(projectWithdrawals.createdAt));
}

export async function createWithdrawal(projectId: string, data: {
  description: string;
  amount: string;
  year: number;
  month: number;
  notes?: string;
}, userId: string) {
  await assertProjectExists(projectId);

  const [created] = await db.insert(projectWithdrawals).values({
    projectId,
    description: data.description,
    amount: data.amount,
    year: data.year,
    month: data.month,
    notes: data.notes,
    createdBy: userId,
  }).returning();

  return created;
}

export async function updateWithdrawal(projectId: string, withdrawalId: string, data: Partial<{
  description: string;
  amount: string;
  notes: string | null;
}>) {
  const [withdrawal] = await db.select().from(projectWithdrawals).where(eq(projectWithdrawals.id, withdrawalId)).limit(1);
  if (!withdrawal || withdrawal.projectId !== projectId) throw appError(MSG.NOT_FOUND, 404);

  const updateData: Record<string, unknown> = { updatedAt: new Date() };
  if (data.description !== undefined) updateData.description = data.description;
  if (data.amount !== undefined) updateData.amount = data.amount;
  if (data.notes !== undefined) updateData.notes = data.notes;

  const [updated] = await db.update(projectWithdrawals)
    .set(updateData)
    .where(eq(projectWithdrawals.id, withdrawalId))
    .returning();

  return updated;
}

export async function removeWithdrawal(projectId: string, withdrawalId: string) {
  const [withdrawal] = await db.select().from(projectWithdrawals).where(eq(projectWithdrawals.id, withdrawalId)).limit(1);
  if (!withdrawal || withdrawal.projectId !== projectId) throw appError(MSG.NOT_FOUND, 404);

  await db.delete(projectWithdrawals).where(eq(projectWithdrawals.id, withdrawalId));
}
