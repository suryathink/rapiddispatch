import type { AmbulanceType, BookingWithAmbulance } from './types';

export const EVENT_TYPES = ['booking.assigned', 'booking.completed'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Everything the notification consumer needs to write the SMS, so it never has to query the API. */
export type BookingEventPayload = {
  bookingId: string;
  patientName: string;
  phone: string;
  destinationHospital: string;
  vehicleNumber: string | null;
  ambulanceType: AmbulanceType | null;
  etaMinutes: number | null;
};

/** The message body that goes on the queue. eventId is the outbox row id. */
export type QueueMessage = {
  eventId: string;
  type: EventType;
  occurredAt: string; // ISO timestamp
  payload: BookingEventPayload;
};

export function buildBookingEventPayload(booking: BookingWithAmbulance): BookingEventPayload {
  return {
    bookingId: booking.id,
    patientName: booking.patientName,
    phone: booking.phone,
    destinationHospital: booking.destinationHospital,
    vehicleNumber: booking.ambulance?.vehicleNumber ?? null,
    ambulanceType: booking.ambulance?.type ?? null,
    etaMinutes: booking.etaMinutes,
  };
}
