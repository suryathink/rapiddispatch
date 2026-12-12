import { StatusCodes } from 'http-status-codes';
import request from 'supertest';

import { createApp } from '@/app';
import { corsOriginsSchema } from '@/config/env';

describe('corsOriginsSchema (CORS_ORIGIN parsing)', () => {
  it('splits a comma-separated list, trimming spaces and trailing slashes', () => {
    expect(corsOriginsSchema.parse(' http://localhost:5173/ , http://localhost:5174,')).toEqual([
      'http://localhost:5173',
      'http://localhost:5174',
    ]);
  });

  it('accepts a single origin', () => {
    expect(corsOriginsSchema.parse('https://dispatch.example.com')).toEqual(['https://dispatch.example.com']);
  });

  it.each(['', ' , ', 'localhost:5173,not a url'])('rejects %p', (value) => {
    expect(corsOriginsSchema.safeParse(value).success).toBe(false);
  });
});

describe('CORS headers', () => {
  const app = createApp();

  // A preflight request is answered by the cors middleware itself, so no database is needed.
  function preflight(origin: string) {
    return request(app).options('/api/bookings').set('Origin', origin).set('Access-Control-Request-Method', 'POST');
  }

  it.each(['http://localhost:5173', 'http://localhost:5174'])('allows the listed origin %s', async (origin) => {
    const res = await preflight(origin);
    expect(res.status).toBe(StatusCodes.NO_CONTENT);
    expect(res.headers['access-control-allow-origin']).toBe(origin);
  });

  it('does not allow an origin that is not listed', async () => {
    const res = await preflight('http://evil.example.com');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
