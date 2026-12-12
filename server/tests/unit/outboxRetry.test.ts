import {
  DIRECT_SEND_AFTER_SECONDS,
  GIVE_UP_AFTER_SECONDS,
  decideAfterFailure,
  retryDelaySeconds,
} from '@/workers/outboxRelay';

describe('retryDelaySeconds', () => {
  it('doubles the wait after each failure: 1s, 2s, 4s, 8s …', () => {
    expect([1, 2, 3, 4, 5].map(retryDelaySeconds)).toEqual([1, 2, 4, 8, 16]);
  });

  it('never waits more than 5 minutes', () => {
    expect(retryDelaySeconds(9)).toBe(256);
    expect(retryDelaySeconds(10)).toBe(300);
    expect(retryDelaySeconds(50)).toBe(300);
  });
});

describe('decideAfterFailure', () => {
  it('retries a young event', () => {
    expect(decideAfterFailure(0)).toBe('retry');
    expect(decideAfterFailure(DIRECT_SEND_AFTER_SECONDS - 1)).toBe('retry');
  });

  it('sends directly once the event is 30 seconds old', () => {
    expect(decideAfterFailure(DIRECT_SEND_AFTER_SECONDS)).toBe('send_directly');
    expect(decideAfterFailure(GIVE_UP_AFTER_SECONDS - 1)).toBe('send_directly');
  });

  it('gives up after 24 hours', () => {
    expect(decideAfterFailure(GIVE_UP_AFTER_SECONDS)).toBe('give_up');
  });
});
