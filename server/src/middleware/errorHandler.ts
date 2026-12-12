import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

import { AppError, type ErrorCode, type FieldIssue } from '@/domain/errors';
import { logger } from '@/utils/logger';

type ErrorBody = {
  error: { code: ErrorCode; message: string; details: FieldIssue[] };
};

function sendError(
  res: Response,
  status: StatusCodes,
  code: ErrorCode,
  message: string,
  details: FieldIssue[] = [],
): void {
  const body: ErrorBody = { error: { code, message, details } };
  res.status(status).json(body);
}

/** Postgres errors carry a 5-character SQLSTATE code, e.g. '23505'. */
function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return undefined;
}

/** body-parser marks its own errors with a `type` field, e.g. 'entity.parse.failed'. */
function getBodyParserType(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'type' in err && typeof err.type === 'string') {
    return err.type;
  }
  return undefined;
}

/** Any path that no router handled. Registered after all routes. */
export function notFoundHandler(req: Request, res: Response): void {
  sendError(res, StatusCodes.NOT_FOUND, 'NOT_FOUND', `Route ${req.method} ${req.path} not found`);
}

/**
 * Last middleware in the chain. Express 5 forwards errors from async handlers here automatically.
 * Expected errors map to clear 4xx responses; anything unexpected is logged in full
 * and returned as a generic 500 so internals (SQL, stack traces) never reach the client.
 */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const requestId: unknown = res.locals.requestId;

  if (err instanceof AppError) {
    sendError(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  const bodyParserType = getBodyParserType(err);
  if (bodyParserType === 'entity.parse.failed') {
    sendError(res, StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', 'Request body is not valid JSON');
    return;
  }
  if (bodyParserType === 'entity.too.large') {
    sendError(res, StatusCodes.REQUEST_TOO_LONG, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    return;
  }

  const pgCode = getPgErrorCode(err);
  if (pgCode === '23505') {
    // Unique violation. The main case is the safety-net index that stops one ambulance
    // from being on two active bookings, if the locking logic ever let that through.
    logger.warn('Unique constraint violation', { err, requestId });
    sendError(
      res,
      StatusCodes.CONFLICT,
      'CONFLICT',
      'The request conflicts with the current state. Please refresh and retry.',
    );
    return;
  }
  if (pgCode === '55P03') {
    // lock_timeout hit: another request held the row lock too long.
    logger.warn('Lock timeout', { err, requestId });
    sendError(res, StatusCodes.SERVICE_UNAVAILABLE, 'SERVICE_BUSY', 'The system is busy, please retry.');
    return;
  }

  logger.error('Unhandled error', { err, requestId });
  sendError(res, StatusCodes.INTERNAL_SERVER_ERROR, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
}
