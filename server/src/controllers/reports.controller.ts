import type { Request, Response } from 'express';
import * as reportsService from '../services/reports.service';
import { dailySummaryQuerySchema } from '../validation/reports.schema';
import { validate } from '../validation/validate';

export async function getDailySummary(req: Request, res: Response): Promise<void> {
  const { date } = validate(dailySummaryQuerySchema, req.query);
  res.json(await reportsService.getDailySummary(date));
}
