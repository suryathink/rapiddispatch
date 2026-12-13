import { Router } from 'express';

import * as notifications from '@/controllers/notifications.controller';

export const notificationsRouter = Router();

notificationsRouter.get('/notifications', notifications.listNotifications);
