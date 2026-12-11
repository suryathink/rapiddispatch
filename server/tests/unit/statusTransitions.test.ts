import {
  allowedTransitions,
  canTransition,
  isTerminal,
  TRANSITIONS,
} from '../../src/domain/statusTransitions';
import { BOOKING_STATUSES, type BookingStatus } from '../../src/domain/types';

// The happy path, written out independently of TRANSITIONS so a typo there is caught.
const FORWARD_PATH: [BookingStatus, BookingStatus][] = [
  ['requested', 'assigned'],
  ['assigned', 'en_route'],
  ['en_route', 'at_pickup'],
  ['at_pickup', 'to_hospital'],
  ['to_hospital', 'completed'],
];

const CANCELLABLE: BookingStatus[] = ['requested', 'assigned', 'en_route', 'at_pickup'];
const NOT_CANCELLABLE: BookingStatus[] = ['to_hospital', 'completed', 'cancelled'];

describe('canTransition', () => {
  it.each(FORWARD_PATH)('allows %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each(CANCELLABLE)('allows cancelling from %s', (from) => {
    expect(canTransition(from, 'cancelled')).toBe(true);
  });

  it.each(NOT_CANCELLABLE)('rejects cancelling from %s', (from) => {
    expect(canTransition(from, 'cancelled')).toBe(false);
  });

  // Exhaustive check: every (from, to) pair not in the forward path or a valid cancel is rejected.
  // This covers skipping ahead, going backwards, staying in place and leaving a final status.
  const allowed = new Set([
    ...FORWARD_PATH.map(([f, t]) => `${f}->${t}`),
    ...CANCELLABLE.map((f) => `${f}->cancelled`),
  ]);
  const invalidPairs = BOOKING_STATUSES.flatMap((from) =>
    BOOKING_STATUSES.map((to) => [from, to] as [BookingStatus, BookingStatus]),
  ).filter(([from, to]) => !allowed.has(`${from}->${to}`));

  it.each(invalidPairs)('rejects %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('checks exactly 9 valid moves out of 49 pairs', () => {
    expect(allowed.size).toBe(9);
    expect(invalidPairs).toHaveLength(49 - 9);
  });
});

describe('allowedTransitions', () => {
  it('never offers assigned (only reachable through the assign endpoint)', () => {
    for (const status of BOOKING_STATUSES) {
      expect(allowedTransitions(status)).not.toContain('assigned');
    }
  });

  it('offers only cancel for a requested booking', () => {
    expect(allowedTransitions('requested')).toEqual(['cancelled']);
  });

  it('offers the next step and cancel while cancelling is still allowed', () => {
    expect(allowedTransitions('assigned')).toEqual(['en_route', 'cancelled']);
    expect(allowedTransitions('en_route')).toEqual(['at_pickup', 'cancelled']);
    expect(allowedTransitions('at_pickup')).toEqual(['to_hospital', 'cancelled']);
  });

  it('offers only completed once the patient is on the way to hospital', () => {
    expect(allowedTransitions('to_hospital')).toEqual(['completed']);
  });

  it.each(['completed', 'cancelled'] as BookingStatus[])('offers nothing from final status %s', (status) => {
    expect(allowedTransitions(status)).toEqual([]);
  });
});

describe('isTerminal', () => {
  it('treats only completed and cancelled as final', () => {
    const terminal = BOOKING_STATUSES.filter(isTerminal);
    expect(terminal).toEqual(['completed', 'cancelled']);
  });

  it('agrees with TRANSITIONS: final statuses have no outgoing moves', () => {
    for (const status of BOOKING_STATUSES) {
      expect(isTerminal(status)).toBe(TRANSITIONS[status].length === 0);
    }
  });
});
