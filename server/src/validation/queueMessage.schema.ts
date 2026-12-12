import { z } from 'zod';

import { EVENT_TYPES } from '@/domain/events';
import { AMBULANCE_TYPES } from '@/domain/types';

/**
 * Shape of a message read from the queue. The consumer validates every message: a queue can
 * deliver anything, and a malformed one must be rejected cleanly rather than crash the worker.
 */
export const queueMessageSchema = z.object({
  eventId: z.number().int().positive(),
  type: z.enum(EVENT_TYPES),
  occurredAt: z.string(),
  payload: z.object({
    bookingId: z.number().int().positive(),
    patientName: z.string().min(1),
    phone: z.string().min(1),
    destinationHospital: z.string().min(1),
    vehicleNumber: z.string().nullable(),
    ambulanceType: z.enum(AMBULANCE_TYPES).nullable(),
    etaMinutes: z.number().int().nullable(),
  }),
});
