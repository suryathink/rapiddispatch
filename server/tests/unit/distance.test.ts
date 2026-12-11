import { etaMinutes } from '../../src/domain/distance';

describe('etaMinutes (30 km/h average city speed)', () => {
  it.each([
    [15, 30], // 15 km at 30 km/h = 30 min
    [5, 10],
    [0.6, 2], // 1.2 min rounds up to 2
    [10.01, 21], // 20.02 min rounds up
  ])('%s km → %s min', (km, minutes) => {
    expect(etaMinutes(km)).toBe(minutes);
  });

  it('never returns 0, even for an ambulance at the pickup', () => {
    expect(etaMinutes(0)).toBe(1);
  });
});
