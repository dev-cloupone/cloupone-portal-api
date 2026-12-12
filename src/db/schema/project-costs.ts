import { pgTable, uuid, varchar, decimal, integer, text, boolean, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { projects } from './projects';
import { users } from './users';

export const projectCosts = pgTable('project_costs', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  description: varchar('description', { length: 255 }).notNull(),
  amount: decimal('amount', { precision: 12, scale: 2 }).notNull(),
  year: integer('year').notNull(),
  month: integer('month').notNull(),
  category: varchar('category', { length: 100 }),
  notes: text('notes'),
  isRecurring: boolean('is_recurring').notNull().default(false),
  recurringId: uuid('recurring_id').references((): any => projectCosts.id, { onDelete: 'set null' }),
  createdBy: uuid('created_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  deletedAt: timestamp('deleted_at'),
}, (table) => [
  index('idx_project_costs_project_period').on(table.projectId, table.year, table.month),
  index('idx_project_costs_recurring').on(table.recurringId),
  uniqueIndex('idx_project_costs_recurring_period_unique')
    .on(table.recurringId, table.year, table.month)
    .where(sql`recurring_id IS NOT NULL`),
]);
