import { z } from 'zod';

/** A real calendar date in YYYY-MM-DD form (rejects e.g. 2026-02-30). */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date in YYYY-MM-DD format')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
  }, 'must be a real calendar date');

/** GET /reports/daily-summary query. Without a date, the report is for today in IST. */
export const dailySummaryQuerySchema = z.object({
  date: isoDate.optional(),
});
export type DailySummaryQuery = z.output<typeof dailySummaryQuerySchema>;
