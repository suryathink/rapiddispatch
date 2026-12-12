import { randomUUID } from 'node:crypto';

import type { Express } from 'express';
import request from 'supertest';

/**
 * POST /api/bookings with the required Idempotency-Key header. Each call gets a fresh key (a new
 * booking attempt) unless a test passes one, e.g. to send the same request twice as a retry.
 */
export function postBooking(app: Express, body: object, idempotencyKey: string = randomUUID()) {
  return request(app).post('/api/bookings').set('Idempotency-Key', idempotencyKey).send(body);
}
