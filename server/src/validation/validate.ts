import type { z } from 'zod';

import { type FieldIssue, ValidationError } from '@/domain/errors';

/**
 * Parses untrusted input (req.body, req.query or req.params) with a zod schema.
 * Returns the typed, cleaned value, or throws a ValidationError (400) that lists every
 * problem by field, so the client can show all of them at once.
 *
 * Called at the top of each controller:
 *   const body = validate(createBookingSchema, req.body);
 */
export function validate<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) {
    return result.data;
  }

  const details: FieldIssue[] = result.error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : '(root)',
    issue: issue.message,
  }));
  throw new ValidationError(details);
}
