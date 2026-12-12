import type { Pool } from 'pg';

import { env } from '@/config/env';
import { logger } from '@/utils/logger';

import { pool } from './pool';

type SeedAmbulance = {
  vehicleNumber: string;
  type: 'ALS' | 'BLS';
  lat: number;
  lng: number;
  area: string; // for readability only, not stored
};

// 12 made-up ambulances (6 ALS, 6 BLS) spread across Hyderabad.
// Types are mixed so each part of the city has both kinds nearby.
const AMBULANCES: SeedAmbulance[] = [
  { vehicleNumber: 'TS09EA1001', type: 'ALS', lat: 17.4401, lng: 78.3489, area: 'Gachibowli' },
  { vehicleNumber: 'TS09EA1002', type: 'BLS', lat: 17.4435, lng: 78.3772, area: 'Hitech City' },
  { vehicleNumber: 'TS09EA1003', type: 'ALS', lat: 17.4156, lng: 78.4347, area: 'Banjara Hills' },
  { vehicleNumber: 'TS09EA1004', type: 'BLS', lat: 17.4399, lng: 78.4983, area: 'Secunderabad' },
  { vehicleNumber: 'TS09EA1005', type: 'ALS', lat: 17.4948, lng: 78.3996, area: 'Kukatpally' },
  { vehicleNumber: 'TS09EA1006', type: 'BLS', lat: 17.3457, lng: 78.5522, area: 'LB Nagar' },
  { vehicleNumber: 'TS09EA1007', type: 'ALS', lat: 17.3616, lng: 78.4747, area: 'Charminar' },
  { vehicleNumber: 'TS09EA1008', type: 'BLS', lat: 17.4058, lng: 78.5591, area: 'Uppal' },
  { vehicleNumber: 'TS09EA1009', type: 'BLS', lat: 17.4483, lng: 78.3915, area: 'Madhapur' },
  { vehicleNumber: 'TS09EA1010', type: 'ALS', lat: 17.4447, lng: 78.4664, area: 'Begumpet' },
  { vehicleNumber: 'TS09EA1011', type: 'BLS', lat: 17.395, lng: 78.44, area: 'Mehdipatnam' },
  { vehicleNumber: 'TS09EA1012', type: 'ALS', lat: 17.46, lng: 78.36, area: 'Kondapur' },
];

/**
 * Inserts the seed ambulances in one statement. Idempotent: existing vehicle numbers
 * are skipped, so re-running never duplicates rows or resets a busy ambulance.
 * Returns how many rows were actually inserted.
 */
export async function seedAmbulances(db: Pool = pool): Promise<number> {
  const values: unknown[] = [];
  const placeholders = AMBULANCES.map((a, i) => {
    const base = i * 4;
    values.push(a.vehicleNumber, a.type, a.lat, a.lng);
    return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`;
  });

  const result = await db.query(
    `INSERT INTO ambulances (vehicle_number, type, lat, lng)
     VALUES ${placeholders.join(', ')}
     ON CONFLICT (vehicle_number) DO NOTHING`,
    values,
  );
  return result.rowCount ?? 0;
}

// Allows `node dist/db/seed.js` / `npm run seed` as a standalone command.
if (require.main === module) {
  // Seed data is made up; it must never be written into the production database.
  if (env.NODE_ENV === 'production') {
    logger.error('Refusing to seed: NODE_ENV is production');
    process.exit(1);
  }
  seedAmbulances()
    .then((inserted) => {
      logger.info('Seed complete', { inserted, total: AMBULANCES.length });
      return pool.end();
    })
    .catch((err: unknown) => {
      logger.error('Seed failed', { err });
      process.exit(1);
    });
}
