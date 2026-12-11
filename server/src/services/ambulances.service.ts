import { pool } from '../db/pool';
import { listAmbulances, type AmbulanceWithBooking } from '../queries/ambulances.db';
import type { ListAmbulancesQuery } from '../validation/ambulances.schema';

export async function getAmbulances(query: ListAmbulancesQuery): Promise<AmbulanceWithBooking[]> {
  return listAmbulances(pool, query.status);
}
