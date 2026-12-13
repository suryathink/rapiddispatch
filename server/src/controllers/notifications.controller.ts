import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

import * as notificationsService from '@/services/notifications.service';
import { notificationsQuerySchema } from '@/validation/notifications.schema';
import { validate } from '@/validation/validate';

export async function listNotifications(req: Request, res: Response): Promise<void> {
  const { limit } = validate(notificationsQuerySchema, req.query);
  res.status(StatusCodes.OK).json({ data: await notificationsService.listSmsFeed(limit) });
}
