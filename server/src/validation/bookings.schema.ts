import { z } from 'zod';

import { BOOKING_STATUSES, PRIORITIES } from '@/domain/types';

// RapidDispatch serves one city. Pickups outside this box are almost certainly typos
// (e.g. swapped lat/lng), so they are rejected instead of dispatching across the country.
export const HYDERABAD_BOUNDS = {
  minLat: 17.2,
  maxLat: 17.65,
  minLng: 78.2,
  maxLng: 78.7,
} as const;

const latitude = z
  .number({ error: 'must be a number' })
  .min(HYDERABAD_BOUNDS.minLat, `must be within Hyderabad (${HYDERABAD_BOUNDS.minLat} to ${HYDERABAD_BOUNDS.maxLat})`)
  .max(HYDERABAD_BOUNDS.maxLat, `must be within Hyderabad (${HYDERABAD_BOUNDS.minLat} to ${HYDERABAD_BOUNDS.maxLat})`);

const longitude = z
  .number({ error: 'must be a number' })
  .min(HYDERABAD_BOUNDS.minLng, `must be within Hyderabad (${HYDERABAD_BOUNDS.minLng} to ${HYDERABAD_BOUNDS.maxLng})`)
  .max(HYDERABAD_BOUNDS.maxLng, `must be within Hyderabad (${HYDERABAD_BOUNDS.minLng} to ${HYDERABAD_BOUNDS.maxLng})`);

/**
 * POST /bookings body. strictObject rejects unknown keys, so a client cannot sneak in
 * fields like status or ambulanceId (mass assignment).
 */
export const createBookingSchema = z.strictObject({
  patientName: z
    .string({ error: 'is required' })
    .trim()
    .min(2, 'must be at least 2 characters')
    .max(100, 'must be at most 100 characters'),
  phone: z
    .string({ error: 'is required' })
    .trim()
    .regex(/^[6-9]\d{9}$/, 'must be a 10 digit Indian mobile number'),
  pickup: z.strictObject(
    {
      lat: latitude,
      lng: longitude,
    },
    { error: 'is required as { lat, lng }' },
  ),
  destinationHospital: z
    .string({ error: 'is required' })
    .trim()
    .min(1, 'is required')
    .max(200, 'must be at most 200 characters'),
  priority: z.enum(PRIORITIES, { error: `must be one of ${PRIORITIES.join(', ')}` }),
});
export type CreateBookingInput = z.output<typeof createBookingSchema>;

/**
 * Required Idempotency-Key header on POST /bookings. The client picks one per booking attempt (a UUID)
 * and sends the same one on every retry of that attempt, so no booking can be created twice by a retry.
 */
export const idempotencyKeyHeaderSchema = z.object({
  'Idempotency-Key': z
    .string({ error: 'is required (one per booking attempt, e.g. a UUID)' })
    .regex(/^[A-Za-z0-9_-]{8,100}$/, 'must be 8 to 100 letters, digits, - or _ (a UUID works)'),
});

/** "requested,assigned" → ['requested', 'assigned'], each checked against the enum. */
function commaSeparated<T extends readonly [string, ...string[]]>(values: T) {
  return z
    .string()
    .transform((raw) =>
      raw
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    )
    .pipe(z.array(z.enum(values, { error: `must be one of ${values.join(', ')}` })).min(1, 'must not be empty'));
}

/**
 * GET /bookings query. Query values always arrive as strings, so numbers are coerced.
 * Unknown query params are ignored (e.g. cache-busting params from proxies).
 */
export const listBookingsQuerySchema = z
  .object({
    status: commaSeparated(BOOKING_STATUSES).optional(),
    priority: commaSeparated(PRIORITIES).optional(),
    active: z
      .enum(['true', 'false'], { error: 'must be true or false' })
      .transform((v) => v === 'true')
      .optional(),
    page: z.coerce.number().int('must be a whole number').min(1, 'must be at least 1').default(1),
    limit: z.coerce
      .number()
      .int('must be a whole number')
      .min(1, 'must be at least 1')
      .max(100, 'must be at most 100')
      .default(20),
  })
  .refine((q) => !(q.active !== undefined && q.status !== undefined), {
    message: 'use either status or active, not both',
    path: ['active'],
  });
export type ListBookingsQuery = z.output<typeof listBookingsQuerySchema>;

/**
 * :id route param, e.g. "42". Checked before querying so a malformed id is a 400, not a Postgres error.
 * Digits only, no leading zero, at most 15 digits: always a safe JavaScript integer and within bigint.
 */
export const bookingIdParamsSchema = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/, 'must be a valid booking id (a positive whole number)')
    .transform(Number),
});

/** PATCH /bookings/:id/status body. Whether the move is allowed is checked later, against the current status. */
export const updateStatusSchema = z.strictObject({
  status: z.enum(BOOKING_STATUSES, { error: `must be one of ${BOOKING_STATUSES.join(', ')}` }),
});
export type UpdateStatusInput = z.output<typeof updateStatusSchema>;
