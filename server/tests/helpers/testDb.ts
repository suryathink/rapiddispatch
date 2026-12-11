import { Client } from 'pg';

import { runMigrations } from '@/db/migrate';
import { pool } from '@/db/pool';
import type { AmbulanceType, BookingStatus, Priority } from '@/domain/types';

/** Guard: helpers below wipe tables, so they only ever run against a *_test database. */
function testDatabaseName(): string {
  const name = new URL(process.env.DATABASE_URL!).pathname.slice(1);
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`Refusing to run integration tests against "${name}": database name must end with _test`);
  }
  return name;
}

/**
 * Creates the test database if it does not exist yet, then applies migrations.
 * Call once per test file in beforeAll.
 */
export async function prepareTestDb(): Promise<void> {
  const dbName = testDatabaseName();

  const adminUrl = new URL(process.env.DATABASE_URL!);
  adminUrl.pathname = '/postgres';
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (rowCount === 0) {
      // Identifiers cannot be bound as parameters; dbName is checked by the regex above.
      await admin.query(`CREATE DATABASE ${dbName}`);
    }
  } finally {
    await admin.end();
  }

  await runMigrations(pool);
}

/** Empties every table so each test starts from a known state. */
export async function resetDb(): Promise<void> {
  testDatabaseName();
  await pool.query(
    'TRUNCATE notifications, outbox_events, booking_status_history, bookings, ambulances RESTART IDENTITY CASCADE',
  );
}

export async function closeDb(): Promise<void> {
  await pool.end();
}

let vehicleCounter = 0;

export async function createAmbulance(
  overrides: Partial<{
    vehicleNumber: string;
    type: AmbulanceType;
    lat: number;
    lng: number;
    status: 'available' | 'busy';
  }> = {},
): Promise<{ id: string; vehicleNumber: string }> {
  vehicleCounter += 1;
  const vehicleNumber = overrides.vehicleNumber ?? `TS09TT${String(vehicleCounter).padStart(4, '0')}`;
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO ambulances (vehicle_number, type, lat, lng, status) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      vehicleNumber,
      overrides.type ?? 'BLS',
      overrides.lat ?? 17.44,
      overrides.lng ?? 78.38,
      overrides.status ?? 'available',
    ],
  );
  return { id: rows[0]!.id, vehicleNumber };
}

/**
 * Inserts a booking directly (bypassing the API) to set up a specific state.
 * created_at can be set to control ordering.
 */
export async function createBookingRow(
  overrides: Partial<{
    patientName: string;
    priority: Priority;
    status: BookingStatus;
    ambulanceId: string | null;
    createdAt: Date;
    pickupLat: number;
    pickupLng: number;
  }> = {},
): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO bookings (patient_name, phone, pickup_lat, pickup_lng, destination_hospital, priority, status, ambulance_id, created_at)
     VALUES ($1, '9876543210', $6, $7, 'Test Hospital', $2, $3, $4, $5)
     RETURNING id`,
    [
      overrides.patientName ?? 'Test Patient',
      overrides.priority ?? 'normal',
      overrides.status ?? 'requested',
      overrides.ambulanceId ?? null,
      overrides.createdAt ?? new Date(),
      overrides.pickupLat ?? 17.44,
      overrides.pickupLng ?? 78.38,
    ],
  );
  return rows[0]!.id;
}
