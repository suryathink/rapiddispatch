import type { Db } from '@/db/pool';
import type { BookingStatus, BookingWithAmbulance, Priority } from '@/domain/types';

// Only SQL lives in this file. Every function takes the db/client as its first argument,
// so a service can run several of them inside one transaction.

type BookingRow = {
  id: number;
  patient_name: string;
  phone: string;
  pickup_lat: number;
  pickup_lng: number;
  destination_hospital: string;
  priority: Priority;
  status: BookingStatus;
  ambulance_id: number | null;
  eta_minutes: number | null;
  created_at: Date;
  updated_at: Date;
  ambulance_vehicle_number: string | null;
  ambulance_type: 'ALS' | 'BLS' | null;
};

// Booking columns plus the assigned ambulance's display fields (NULL until assigned).
const SELECT_BOOKING_WITH_AMBULANCE = `
  SELECT b.*,
         a.vehicle_number AS ambulance_vehicle_number,
         a.type           AS ambulance_type
  FROM bookings b
  LEFT JOIN ambulances a ON a.id = b.ambulance_id
`;

function toBooking(row: BookingRow): BookingWithAmbulance {
  return {
    id: row.id,
    patientName: row.patient_name,
    phone: row.phone,
    pickupLat: row.pickup_lat,
    pickupLng: row.pickup_lng,
    destinationHospital: row.destination_hospital,
    priority: row.priority,
    status: row.status,
    ambulanceId: row.ambulance_id,
    etaMinutes: row.eta_minutes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ambulance:
      row.ambulance_id && row.ambulance_vehicle_number && row.ambulance_type
        ? { id: row.ambulance_id, vehicleNumber: row.ambulance_vehicle_number, type: row.ambulance_type }
        : null,
  };
}

export type NewBooking = {
  patientName: string;
  phone: string;
  pickupLat: number;
  pickupLng: number;
  destinationHospital: string;
  priority: Priority;
  /** Both null when the request had no Idempotency-Key header. */
  idempotencyKey: string | null;
  requestHash: string | null;
};

/** Name of the UNIQUE constraint on idempotency_key, to recognise its violation (pg error 23505). */
export const IDEMPOTENCY_KEY_CONSTRAINT = 'bookings_idempotency_key_unique';

/** Inserts a booking in status 'requested'. A new booking never has an ambulance. */
export async function insertBooking(db: Db, input: NewBooking): Promise<BookingWithAmbulance> {
  const { rows } = await db.query<BookingRow>(
    `INSERT INTO bookings
       (patient_name, phone, pickup_lat, pickup_lng, destination_hospital, priority, idempotency_key, request_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *, NULL AS ambulance_vehicle_number, NULL AS ambulance_type`,
    [
      input.patientName,
      input.phone,
      input.pickupLat,
      input.pickupLng,
      input.destinationHospital,
      input.priority,
      input.idempotencyKey,
      input.requestHash,
    ],
  );
  return toBooking(rows[0]!);
}

/** The booking created earlier with this Idempotency-Key, with the hash of the body it was created from. */
export async function findBookingByIdempotencyKey(
  db: Db,
  idempotencyKey: string,
): Promise<{ booking: BookingWithAmbulance; requestHash: string } | null> {
  const { rows } = await db.query<BookingRow & { request_hash: string }>(
    `${SELECT_BOOKING_WITH_AMBULANCE} WHERE b.idempotency_key = $1`,
    [idempotencyKey],
  );
  return rows[0] ? { booking: toBooking(rows[0]), requestHash: rows[0].request_hash } : null;
}

export async function findBookingById(db: Db, id: number): Promise<BookingWithAmbulance | null> {
  const { rows } = await db.query<BookingRow>(`${SELECT_BOOKING_WITH_AMBULANCE} WHERE b.id = $1`, [id]);
  return rows[0] ? toBooking(rows[0]) : null;
}

export type BookingFilter = {
  statuses?: BookingStatus[]; // undefined = any status
  priorities?: Priority[]; // undefined = any priority
  limit: number;
  offset: number;
};

// A NULL array parameter means "no filter", so one static SQL statement covers every combination.
const FILTER_WHERE = `
  WHERE ($1::booking_status[]   IS NULL OR b.status   = ANY($1::booking_status[]))
    AND ($2::booking_priority[] IS NULL OR b.priority = ANY($2::booking_priority[]))
`;

/**
 * Lists bookings, most urgent first.
 * Postgres sorts enum values in declaration order (critical, urgent, normal), so ORDER BY priority
 * puts critical bookings at the top; within a priority, the oldest request comes first.
 * id is a final tie-breaker so pagination is stable.
 */
export async function listBookings(db: Db, filter: BookingFilter): Promise<BookingWithAmbulance[]> {
  const { rows } = await db.query<BookingRow>(
    `${SELECT_BOOKING_WITH_AMBULANCE}
     ${FILTER_WHERE}
     ORDER BY b.priority, b.created_at, b.id
     LIMIT $3 OFFSET $4`,
    [filter.statuses ?? null, filter.priorities ?? null, filter.limit, filter.offset],
  );
  return rows.map(toBooking);
}

export async function countBookings(db: Db, filter: Omit<BookingFilter, 'limit' | 'offset'>): Promise<number> {
  const { rows } = await db.query<{ total: number }>(`SELECT count(*)::int AS total FROM bookings b ${FILTER_WHERE}`, [
    filter.statuses ?? null,
    filter.priorities ?? null,
  ]);
  return rows[0]!.total;
}

/**
 * Reads a booking and LOCKS its row until the transaction ends. Must run inside a transaction.
 * A second transaction locking the same booking waits here, then sees the first one's changes.
 * FOR UPDATE OF b locks only the booking row, not the joined ambulance.
 */
export async function findBookingByIdForUpdate(db: Db, id: number): Promise<BookingWithAmbulance | null> {
  const { rows } = await db.query<BookingRow>(`${SELECT_BOOKING_WITH_AMBULANCE} WHERE b.id = $1 FOR UPDATE OF b`, [id]);
  return rows[0] ? toBooking(rows[0]) : null;
}

export async function setBookingAssigned(db: Db, id: number, ambulanceId: number, etaMinutes: number): Promise<void> {
  await db.query(
    `UPDATE bookings
     SET status = 'assigned', ambulance_id = $2, eta_minutes = $3, updated_at = now()
     WHERE id = $1`,
    [id, ambulanceId, etaMinutes],
  );
}

export async function setBookingStatus(db: Db, id: number, status: BookingStatus): Promise<void> {
  await db.query(`UPDATE bookings SET status = $2, updated_at = now() WHERE id = $1`, [id, status]);
}
