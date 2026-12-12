import { StatusCodes } from 'http-status-codes';

// Every expected failure is thrown as an AppError. The error handler turns it into
//   { "error": { "code", "message", "details" } }
// with the matching HTTP status. Anything that is not an AppError becomes a 500.

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'INVALID_TRANSITION'
  | 'BOOKING_NOT_ASSIGNABLE'
  | 'NO_AMBULANCE_AVAILABLE'
  | 'CONFLICT'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'PAYLOAD_TOO_LARGE'
  | 'SERVICE_BUSY'
  | 'INTERNAL_ERROR';

export type FieldIssue = {
  field: string;
  issue: string;
};

export class AppError extends Error {
  constructor(
    public readonly statusCode: StatusCodes,
    public readonly code: ErrorCode,
    message: string,
    public readonly details: FieldIssue[] = [],
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** 400: the request body, query or params failed validation. */
export class ValidationError extends AppError {
  constructor(details: FieldIssue[], message = 'Request validation failed') {
    super(StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', message, details);
  }
}

/**
 * 422: an Idempotency-Key that was already used for a different request body. Returning the earlier
 * booking would be wrong (it is not what was asked for), and creating a new one would break the key's promise.
 */
export class IdempotencyKeyReusedError extends AppError {
  constructor() {
    super(
      StatusCodes.UNPROCESSABLE_ENTITY,
      'IDEMPOTENCY_KEY_REUSED',
      'This Idempotency-Key was already used for a different booking. Use a new key for a new booking.',
    );
  }
}

/** 404: the requested resource does not exist. */
export class NotFoundError extends AppError {
  constructor(message: string) {
    super(StatusCodes.NOT_FOUND, 'NOT_FOUND', message);
  }
}

/** 409: the request is valid but conflicts with the current state (e.g. an invalid status move). */
export class ConflictError extends AppError {
  constructor(
    message: string,
    code: Extract<
      ErrorCode,
      'CONFLICT' | 'INVALID_TRANSITION' | 'BOOKING_NOT_ASSIGNABLE' | 'NO_AMBULANCE_AVAILABLE'
    > = 'CONFLICT',
  ) {
    super(StatusCodes.CONFLICT, code, message);
  }
}
