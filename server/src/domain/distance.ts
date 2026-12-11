/** Assumed average ambulance speed in city traffic. Deliberately simple; a routing API would replace this. */
export const AVERAGE_CITY_SPEED_KMH = 30;

/**
 * Rough ETA for a straight-line distance at the average city speed, rounded up to whole minutes.
 * Never returns 0: even an ambulance parked next to the pickup needs a minute to get moving.
 */
export function etaMinutes(distanceKm: number): number {
  return Math.max(1, Math.ceil((distanceKm / AVERAGE_CITY_SPEED_KMH) * 60));
}
