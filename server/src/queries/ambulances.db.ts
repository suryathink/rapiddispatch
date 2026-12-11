import type { Db } from '../db/pool';
import type { Ambulance, AmbulanceStatus, AmbulanceType, Priority } from '../domain/types';

type AmbulanceRow = {
  id: string;
  vehicle_number: string;
  type: AmbulanceType;
  lat: number;
  lng: number;
  status: AmbulanceStatus;
  created_at: Date;
  updated_at: Date;
};

function toAmbulance(row: AmbulanceRow): Ambulance {
  return {
    id: row.id,
    vehicleNumber: row.vehicle_number,
    type: row.type,
    lat: row.lat,
    lng: row.lng,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export type AmbulanceWithBooking = Ambulance & { activeBookingId: string | null };

/**
 * Lists ambulances, optionally filtered by status. For a busy ambulance, activeBookingId is the
 * booking it is serving; the partial unique index guarantees there is at most one.
 */
export async function listAmbulances(db: Db, status?: AmbulanceStatus): Promise<AmbulanceWithBooking[]> {
  const { rows } = await db.query<AmbulanceRow & { active_booking_id: string | null }>(
    `SELECT a.*, b.id AS active_booking_id
     FROM ambulances a
     LEFT JOIN bookings b
       ON b.ambulance_id = a.id
      AND b.status IN ('assigned', 'en_route', 'at_pickup', 'to_hospital')
     WHERE ($1::ambulance_status IS NULL OR a.status = $1::ambulance_status)
     ORDER BY a.vehicle_number`,
    [status ?? null],
  );
  return rows.map((row) => ({ ...toAmbulance(row), activeBookingId: row.active_booking_id }));
}

// Straight-line (great-circle) distance in km between the ambulance row and the pickup ($2, $3).
// Haversine formula; 6371 km is the Earth's mean radius. PostGIS would be the upgrade at scale.
const DISTANCE_KM_SQL = `
  6371 * 2 * asin(sqrt(
    power(sin(radians(a.lat - $2) / 2), 2)
    + cos(radians($2)) * cos(radians(a.lat)) * power(sin(radians(a.lng - $3) / 2), 2)
  ))
`;

/**
 * Finds and LOCKS the best free ambulance for a pickup. Must run inside a transaction.
 *
 * Preference (first ORDER BY key):
 *   - critical: ALS first (advanced life support), falling back to BLS if no ALS is free.
 *   - urgent/normal: BLS first, to keep ALS units free for critical calls; falls back to ALS.
 * Within the preferred type, the nearest wins.
 *
 * FOR UPDATE SKIP LOCKED: if another transaction is assigning an ambulance right now, its row is
 * locked and this query skips it and takes the next best one, instead of waiting or double-booking.
 */
export async function findBestAvailableAmbulanceForUpdate(
  db: Db,
  pickup: { priority: Priority; lat: number; lng: number },
): Promise<{ ambulance: Ambulance; distanceKm: number } | null> {
  const { rows } = await db.query<AmbulanceRow & { distance_km: number }>(
    `SELECT a.*, ${DISTANCE_KM_SQL} AS distance_km
     FROM ambulances a
     WHERE a.status = 'available'
     ORDER BY
       CASE
         WHEN $1 = 'critical'  AND a.type = 'ALS' THEN 0
         WHEN $1 <> 'critical' AND a.type = 'BLS' THEN 0
         ELSE 1
       END,
       distance_km
     LIMIT 1
     FOR UPDATE SKIP LOCKED`,
    [pickup.priority, pickup.lat, pickup.lng],
  );
  const row = rows[0];
  return row ? { ambulance: toAmbulance(row), distanceKm: row.distance_km } : null;
}

/**
 * Marks a locked ambulance busy. The status condition is a second guard: if it was somehow
 * not available, nothing is updated and the caller gets false.
 */
export async function markAmbulanceBusy(db: Db, ambulanceId: string): Promise<boolean> {
  const result = await db.query(
    `UPDATE ambulances SET status = 'busy', updated_at = now()
     WHERE id = $1 AND status = 'available'`,
    [ambulanceId],
  );
  return result.rowCount === 1;
}

/** Frees an ambulance when its booking is completed or cancelled. */
export async function markAmbulanceAvailable(db: Db, ambulanceId: string): Promise<void> {
  await db.query(`UPDATE ambulances SET status = 'available', updated_at = now() WHERE id = $1`, [ambulanceId]);
}
