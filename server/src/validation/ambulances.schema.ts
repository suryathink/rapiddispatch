import { z } from 'zod';

import { AMBULANCE_STATUSES } from '@/domain/types';

/** GET /ambulances query. status is optional; without it every ambulance is returned. */
export const listAmbulancesQuerySchema = z.object({
  status: z.enum(AMBULANCE_STATUSES, { error: `must be one of ${AMBULANCE_STATUSES.join(', ')}` }).optional(),
});
export type ListAmbulancesQuery = z.output<typeof listAmbulancesQuerySchema>;
