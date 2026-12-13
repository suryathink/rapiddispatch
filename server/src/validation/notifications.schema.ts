import { z } from 'zod';

/** GET /notifications query: how many of the newest SMS events to return. */
export const notificationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type NotificationsQuery = z.output<typeof notificationsQuerySchema>;
