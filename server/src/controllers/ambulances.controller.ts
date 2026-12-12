import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

import type { AmbulanceWithBooking } from '@/queries/ambulances.db';
import * as ambulancesService from '@/services/ambulances.service';
import { listAmbulancesQuerySchema } from '@/validation/ambulances.schema';
import { validate } from '@/validation/validate';

function toAmbulanceResponse(ambulance: AmbulanceWithBooking) {
  return {
    id: ambulance.id,
    vehicleNumber: ambulance.vehicleNumber,
    type: ambulance.type,
    location: { lat: ambulance.lat, lng: ambulance.lng },
    status: ambulance.status,
    activeBookingId: ambulance.activeBookingId,
    updatedAt: ambulance.updatedAt,
  };
}

export async function listAmbulances(req: Request, res: Response): Promise<void> {
  const query = validate(listAmbulancesQuerySchema, req.query);
  const ambulances = await ambulancesService.getAmbulances(query);
  res.status(StatusCodes.OK).json({ data: ambulances.map(toAmbulanceResponse) });
}
