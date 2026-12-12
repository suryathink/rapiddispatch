import { ValidationError } from '@/domain/errors';
import {
  bookingIdParamsSchema,
  createBookingSchema,
  listBookingsQuerySchema,
  updateStatusSchema,
} from '@/validation/bookings.schema';
import { validate } from '@/validation/validate';

const validBooking = {
  patientName: 'Ravi Kumar',
  phone: '9876543210',
  pickup: { lat: 17.4435, lng: 78.3772 },
  destinationHospital: 'Care Hospital, Banjara Hills',
  priority: 'critical',
};

/** Runs validate() and returns the field → issue list it throws, or fails the test if it does not throw. */
function issuesFor(schema: Parameters<typeof validate>[0], input: unknown) {
  try {
    validate(schema, input);
  } catch (err) {
    expect(err).toBeInstanceOf(ValidationError);
    return (err as ValidationError).details;
  }
  throw new Error('expected validation to fail');
}

describe('createBookingSchema', () => {
  it('accepts a valid booking and trims text fields', () => {
    const parsed = validate(createBookingSchema, { ...validBooking, patientName: '  Ravi Kumar  ' });
    expect(parsed.patientName).toBe('Ravi Kumar');
    expect(parsed.priority).toBe('critical');
  });

  it('reports every missing field at once', () => {
    const fields = issuesFor(createBookingSchema, {}).map((d) => d.field);
    expect(fields).toEqual(
      expect.arrayContaining(['patientName', 'phone', 'pickup', 'destinationHospital', 'priority']),
    );
  });

  it.each(['12345', '5876543210', '98765432101', '98765abcde'])('rejects phone %s', (phone) => {
    expect(issuesFor(createBookingSchema, { ...validBooking, phone })).toEqual([
      { field: 'phone', issue: 'must be a 10 digit Indian mobile number' },
    ]);
  });

  it('rejects a pickup outside Hyderabad, naming the nested field', () => {
    const details = issuesFor(createBookingSchema, { ...validBooking, pickup: { lat: 28.61, lng: 77.2 } });
    expect(details.map((d) => d.field)).toEqual(['pickup.lat', 'pickup.lng']);
  });

  it('rejects coordinates sent as strings', () => {
    const details = issuesFor(createBookingSchema, { ...validBooking, pickup: { lat: '17.44', lng: 78.37 } });
    expect(details).toEqual([{ field: 'pickup.lat', issue: 'must be a number' }]);
  });

  it('rejects an unknown priority', () => {
    const details = issuesFor(createBookingSchema, { ...validBooking, priority: 'high' });
    expect(details).toEqual([{ field: 'priority', issue: 'must be one of critical, urgent, normal' }]);
  });

  it('rejects a whitespace-only name', () => {
    const details = issuesFor(createBookingSchema, { ...validBooking, patientName: '   ' });
    expect(details[0]?.field).toBe('patientName');
  });

  it('rejects extra fields such as status (no mass assignment)', () => {
    const details = issuesFor(createBookingSchema, { ...validBooking, status: 'completed' });
    expect(details[0]?.field).toBe('(root)');
    expect(details[0]?.issue).toMatch(/status/);
  });
});

describe('listBookingsQuerySchema', () => {
  it('applies defaults when nothing is given', () => {
    expect(validate(listBookingsQuerySchema, {})).toEqual({ page: 1, limit: 20 });
  });

  it('parses comma-separated status and priority lists and coerces numbers', () => {
    expect(
      validate(listBookingsQuerySchema, {
        status: 'requested, assigned',
        priority: 'critical',
        page: '2',
        limit: '50',
      }),
    ).toEqual({ status: ['requested', 'assigned'], priority: ['critical'], page: 2, limit: 50 });
  });

  it('parses active=true', () => {
    expect(validate(listBookingsQuerySchema, { active: 'true' }).active).toBe(true);
  });

  it('rejects an unknown status in the list', () => {
    const details = issuesFor(listBookingsQuerySchema, { status: 'requested,flying' });
    expect(details[0]?.field).toBe('status.1');
  });

  it.each([
    ['limit', '101'],
    ['limit', '0'],
    ['page', '0'],
    ['page', 'abc'],
    ['page', '1.5'],
  ])('rejects %s=%s', (field, value) => {
    expect(issuesFor(listBookingsQuerySchema, { [field]: value })[0]?.field).toBe(field);
  });

  it('rejects status and active together', () => {
    expect(issuesFor(listBookingsQuerySchema, { status: 'requested', active: 'true' })).toEqual([
      { field: 'active', issue: 'use either status or active, not both' },
    ]);
  });
});

describe('bookingIdParamsSchema', () => {
  it('accepts a positive whole number and converts it to a number', () => {
    expect(validate(bookingIdParamsSchema, { id: '42' })).toEqual({ id: 42 });
  });

  it.each([
    ['not a number', 'abc'],
    ['zero', '0'],
    ['negative', '-1'],
    ['decimal', '1.5'],
    ['leading zero', '042'],
    ['exponent', '1e3'],
    ['too long (16 digits)', '1234567890123456'],
  ])('rejects %s', (_label, id) => {
    expect(issuesFor(bookingIdParamsSchema, { id })).toEqual([
      { field: 'id', issue: 'must be a valid booking id (a positive whole number)' },
    ]);
  });
});

describe('updateStatusSchema', () => {
  it('accepts any known status (whether the move is allowed is checked later)', () => {
    expect(validate(updateStatusSchema, { status: 'en_route' })).toEqual({ status: 'en_route' });
  });

  it('rejects an unknown status', () => {
    expect(issuesFor(updateStatusSchema, { status: 'done' })[0]?.field).toBe('status');
  });
});
