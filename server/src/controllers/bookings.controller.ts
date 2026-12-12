import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

import { allowedTransitions } from '@/domain/statusTransitions';
import type { BookingWithAmbulance } from '@/domain/types';
import * as assignmentService from '@/services/assignment.service';
import * as bookingsService from '@/services/bookings.service';
import * as statusService from '@/services/status.service';
import {
  bookingIdParamsSchema,
  createBookingSchema,
  idempotencyKeyHeaderSchema,
  listBookingsQuerySchema,
  updateStatusSchema,
} from '@/validation/bookings.schema';
import { validate } from '@/validation/validate';

// Controllers only deal with HTTP: validate input, call a service, shape the response.

/**
 * The public JSON shape of a booking. allowedTransitions comes from the backend rules,
 * so the frontend renders its buttons from it and never re-implements the rules.
 */
export function toBookingResponse(booking: BookingWithAmbulance) {
  return {
    id: booking.id,
    patientName: booking.patientName,
    phone: booking.phone,
    pickup: { lat: booking.pickupLat, lng: booking.pickupLng },
    destinationHospital: booking.destinationHospital,
    priority: booking.priority,
    status: booking.status,
    ambulance: booking.ambulance,
    etaMinutes: booking.etaMinutes,
    allowedTransitions: allowedTransitions(booking.status),
    createdAt: booking.createdAt,
    updatedAt: booking.updatedAt,
  };
}

/**
 * Requires an Idempotency-Key header (400 without one).
 * 201 for a new booking. For a retry with a key that already created one: 200, the same booking,
 * and the header Idempotent-Replayed: true, so the client can tell the dispatcher.
 */
export async function createBooking(req: Request, res: Response): Promise<void> {
  const headers = validate(idempotencyKeyHeaderSchema, { 'Idempotency-Key': req.get('Idempotency-Key') });
  const input = validate(createBookingSchema, req.body);
  const { booking, replayed } = await bookingsService.createBooking(input, headers['Idempotency-Key']);

  if (replayed) res.set('Idempotent-Replayed', 'true');
  res
    .status(replayed ? StatusCodes.OK : StatusCodes.CREATED)
    .location(`/api/bookings/${booking.id}`)
    .json(toBookingResponse(booking));
}

export async function listBookings(req: Request, res: Response): Promise<void> {
  const query = validate(listBookingsQuerySchema, req.query);
  const page = await bookingsService.getBookings(query);
  res.status(StatusCodes.OK).json({ ...page, data: page.data.map(toBookingResponse) });
}

export async function getBooking(req: Request, res: Response): Promise<void> {
  const { id } = validate(bookingIdParamsSchema, req.params);
  const { booking, history } = await bookingsService.getBookingWithHistory(id);
  res.status(StatusCodes.OK).json({ ...toBookingResponse(booking), history });
}

export async function assignAmbulance(req: Request, res: Response): Promise<void> {
  const { id } = validate(bookingIdParamsSchema, req.params);
  const booking = await assignmentService.assignAmbulance(id);
  res.status(StatusCodes.OK).json(toBookingResponse(booking));
}

export async function updateStatus(req: Request, res: Response): Promise<void> {
  const { id } = validate(bookingIdParamsSchema, req.params);
  const { status } = validate(updateStatusSchema, req.body);
  const booking = await statusService.updateStatus(id, status);
  res.status(StatusCodes.OK).json(toBookingResponse(booking));
}
