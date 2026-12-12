import express from 'express';
import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { ConflictError, NotFoundError, ValidationError } from '@/domain/errors';
import { errorHandler, notFoundHandler } from '@/middleware/errorHandler';
import { requestLogger } from '@/middleware/requestLogger';

/** Builds a pg-style error: pg sets a SQLSTATE `code` on the Error object. */
function pgError(code: string, message: string) {
  return Object.assign(new Error(message), { code });
}

// A tiny app whose routes throw each kind of error, behind the real middleware.
const app = express();
app.use(express.json({ limit: '1kb' }));
app.use(requestLogger);
app.post('/echo', (req, res) => {
  res.json(req.body);
});
app.get('/validation', () => {
  throw new ValidationError([{ field: 'phone', issue: 'must be a 10 digit Indian mobile number' }]);
});
app.get('/not-found', () => {
  throw new NotFoundError('Booking abc not found');
});
app.get('/transition', () => {
  throw new ConflictError('Cannot move booking from en_route to completed', 'INVALID_TRANSITION');
});
app.get('/unique', async () => {
  throw pgError('23505', 'duplicate key value violates unique constraint "bookings_one_active_per_ambulance"');
});
app.get('/lock-timeout', async () => {
  throw pgError('55P03', 'canceling statement due to lock timeout');
});
app.get('/crash', async () => {
  throw new Error('SELECT * FROM secret_table failed');
});
app.use(notFoundHandler);
app.use(errorHandler);

describe('errorHandler', () => {
  it('returns 400 with field details for a ValidationError', async () => {
    const res = await request(app).get('/validation');
    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
    expect(res.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: [{ field: 'phone', issue: 'must be a 10 digit Indian mobile number' }],
      },
    });
  });

  it('returns 404 for a NotFoundError', async () => {
    const res = await request(app).get('/not-found');
    expect(res.status).toBe(StatusCodes.NOT_FOUND);
    expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Booking abc not found', details: [] });
  });

  it('returns 409 with the specific code for a ConflictError', async () => {
    const res = await request(app).get('/transition');
    expect(res.status).toBe(StatusCodes.CONFLICT);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('maps a Postgres unique violation to 409 without leaking the constraint name', async () => {
    const res = await request(app).get('/unique');
    expect(res.status).toBe(StatusCodes.CONFLICT);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(JSON.stringify(res.body)).not.toContain('bookings_one_active_per_ambulance');
  });

  it('maps a Postgres lock timeout to 503 so the client can retry', async () => {
    const res = await request(app).get('/lock-timeout');
    expect(res.status).toBe(StatusCodes.SERVICE_UNAVAILABLE);
    expect(res.body.error.code).toBe('SERVICE_BUSY');
  });

  it('returns a generic 500 for unexpected errors without leaking internals', async () => {
    const res = await request(app).get('/crash');
    expect(res.status).toBe(StatusCodes.INTERNAL_SERVER_ERROR);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('secret_table');
  });

  it('returns 400 for a malformed JSON body', async () => {
    const res = await request(app).post('/echo').set('Content-Type', 'application/json').send('{"name": ');
    expect(res.status).toBe(StatusCodes.BAD_REQUEST);
    expect(res.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Request body is not valid JSON',
      details: [],
    });
  });

  it('returns 413 for an oversized body', async () => {
    const res = await request(app)
      .post('/echo')
      .send({ text: 'x'.repeat(2000) });
    expect(res.status).toBe(StatusCodes.REQUEST_TOO_LONG);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns 404 in the standard format for unknown routes', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(StatusCodes.NOT_FOUND);
    expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Route GET /nope not found', details: [] });
  });

  it('sets an X-Request-Id header on every response', async () => {
    const res = await request(app).get('/not-found');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});
