import { eq, and, asc, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import { projectCosts, projects } from '../db/schema';
import { appError } from '../utils/app-error';
import { monthsRangeCondition as sharedMonthsRangeCondition } from '../utils/month-range';

const MSG = {
  NOT_FOUND: { message: 'Custo operacional não encontrado.', code: 'PROJECT_COST_NOT_FOUND' },
  PROJECT_NOT_FOUND: { message: 'Projeto não encontrado.', code: 'PROJECT_COST_PROJECT_NOT_FOUND' },
} as const;

export type MonthRange = { yearStart: number; monthStart: number; yearEnd: number; monthEnd: number };

function monthsRangeCondition(yearStart: number, monthStart: number, yearEnd: number, monthEnd: number) {
  return sharedMonthsRangeCondition(projectCosts.year, projectCosts.month, yearStart, monthStart, yearEnd, monthEnd);
}

async function assertProjectExists(projectId: string) {
  const [project] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) throw appError(MSG.PROJECT_NOT_FOUND, 404);
}

export async function ensureRecurringCostsMaterialized(projectId: string, uptoYear: number, uptoMonth: number) {
  const templates = await db.select().from(projectCosts)
    .where(and(
      eq(projectCosts.projectId, projectId),
      eq(projectCosts.isRecurring, true),
      isNull(projectCosts.recurringId),
      isNull(projectCosts.deletedAt),
    ));

  for (const tpl of templates) {
    const months: Array<{ year: number; month: number }> = [];
    let y = tpl.year;
    let m = tpl.month + 1;
    if (m > 12) { m = 1; y++; }
    while (y < uptoYear || (y === uptoYear && m <= uptoMonth)) {
      months.push({ year: y, month: m });
      m++;
      if (m > 12) { m = 1; y++; }
    }
    if (months.length === 0) continue;

    await db.insert(projectCosts).values(
      months.map(({ year, month }) => ({
        projectId,
        description: tpl.description,
        amount: tpl.amount,
        year,
        month,
        category: tpl.category,
        isRecurring: true,
        recurringId: tpl.id,
        createdBy: tpl.createdBy,
      })),
    ).onConflictDoNothing();
  }
}

export async function listCosts(projectId: string, range: MonthRange) {
  await assertProjectExists(projectId);

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const isCurrentBeforeEnd = currentYear < range.yearEnd || (currentYear === range.yearEnd && currentMonth < range.monthEnd);
  const materializeUpto = isCurrentBeforeEnd
    ? { year: currentYear, month: currentMonth }
    : { year: range.yearEnd, month: range.monthEnd };

  await ensureRecurringCostsMaterialized(projectId, materializeUpto.year, materializeUpto.month);

  return db.select().from(projectCosts)
    .where(and(
      eq(projectCosts.projectId, projectId),
      isNull(projectCosts.deletedAt),
      monthsRangeCondition(range.yearStart, range.monthStart, range.yearEnd, range.monthEnd),
    ))
    .orderBy(asc(projectCosts.year), asc(projectCosts.month), asc(projectCosts.description));
}

export async function createCost(projectId: string, data: {
  description: string;
  amount: string;
  year: number;
  month: number;
  category?: string;
  notes?: string;
  isRecurring?: boolean;
}, userId: string) {
  await assertProjectExists(projectId);

  const [created] = await db.insert(projectCosts).values({
    projectId,
    description: data.description,
    amount: data.amount,
    year: data.year,
    month: data.month,
    category: data.category,
    notes: data.notes,
    isRecurring: data.isRecurring ?? false,
    createdBy: userId,
  }).returning();

  return created;
}

export async function updateCost(projectId: string, costId: string, data: Partial<{
  description: string;
  amount: string;
  category: string | null;
  notes: string | null;
  isRecurring: boolean;
}>) {
  const [cost] = await db.select().from(projectCosts).where(eq(projectCosts.id, costId)).limit(1);
  if (!cost || cost.projectId !== projectId || cost.deletedAt) throw appError(MSG.NOT_FOUND, 404);

  const updateData: Record<string, unknown> = { updatedAt: new Date() };
  if (data.description !== undefined) updateData.description = data.description;
  if (data.amount !== undefined) updateData.amount = data.amount;
  if (data.category !== undefined) updateData.category = data.category;
  if (data.notes !== undefined) updateData.notes = data.notes;
  if (data.isRecurring !== undefined) updateData.isRecurring = data.isRecurring;

  const [updated] = await db.update(projectCosts)
    .set(updateData)
    .where(eq(projectCosts.id, costId))
    .returning();

  return updated;
}

export async function removeCost(projectId: string, costId: string) {
  const [cost] = await db.select().from(projectCosts).where(eq(projectCosts.id, costId)).limit(1);
  if (!cost || cost.projectId !== projectId || cost.deletedAt) throw appError(MSG.NOT_FOUND, 404);

  await db.update(projectCosts).set({ deletedAt: new Date() }).where(eq(projectCosts.id, costId));
}

export async function listCategories(projectId: string) {
  const rows = await db.selectDistinct({ category: projectCosts.category })
    .from(projectCosts)
    .where(and(
      eq(projectCosts.projectId, projectId),
      isNull(projectCosts.deletedAt),
      sql`${projectCosts.category} IS NOT NULL`,
    ));

  return rows
    .map((r) => r.category)
    .filter((c): c is string => !!c)
    .sort((a, b) => a.localeCompare(b));
}
