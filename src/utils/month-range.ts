import { sql, type AnyColumn } from 'drizzle-orm';

export function monthsRangeCondition(
  yearCol: AnyColumn,
  monthCol: AnyColumn,
  yearStart: number,
  monthStart: number,
  yearEnd: number,
  monthEnd: number,
) {
  return sql`((${yearCol} > ${yearStart}) OR (${yearCol} = ${yearStart} AND ${monthCol} >= ${monthStart}))
          AND ((${yearCol} < ${yearEnd}) OR (${yearCol} = ${yearEnd} AND ${monthCol} <= ${monthEnd}))`;
}
