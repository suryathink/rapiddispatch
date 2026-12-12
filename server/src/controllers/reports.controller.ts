import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

import * as reportsService from '@/services/reports.service';
import { dailySummaryQuerySchema } from '@/validation/reports.schema';
import { validate } from '@/validation/validate';

export async function getDailySummary(req: Request, res: Response): Promise<void> {
  const { date } = validate(dailySummaryQuerySchema, req.query);
  res.status(StatusCodes.OK).json(await reportsService.getDailySummary(date));
}
