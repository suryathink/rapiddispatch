// Mirrors the API's JSON shapes. Dates arrive as ISO strings.

export type BookingStatus =
  'requested' | 'assigned' | 'en_route' | 'at_pickup' | 'to_hospital' | 'completed' | 'cancelled';

export type Priority = 'critical' | 'urgent' | 'normal';
export type AmbulanceType = 'ALS' | 'BLS';
export type AmbulanceStatus = 'available' | 'busy';

export type LatLng = { lat: number; lng: number };

export type Booking = {
  id: number;
  patientName: string;
  phone: string;
  pickup: LatLng;
  destinationHospital: string;
  priority: Priority;
  status: BookingStatus;
  ambulance: { id: number; vehicleNumber: string; type: AmbulanceType } | null;
  etaMinutes: number | null;
  /** Moves the API allows from the current status. Buttons are rendered from this list. */
  allowedTransitions: BookingStatus[];
  createdAt: string;
  updatedAt: string;
};

export type BookingPage = {
  data: Booking[];
  page: number;
  limit: number;
  total: number;
};

export type Ambulance = {
  id: number;
  vehicleNumber: string;
  type: AmbulanceType;
  location: LatLng;
  status: AmbulanceStatus;
  activeBookingId: number | null;
  updatedAt: string;
};

/** Coordinates are optional so an empty input is sent as missing and the API reports it. */
export type CreateBookingInput = {
  patientName: string;
  phone: string;
  pickup: { lat?: number; lng?: number };
  destinationHospital: string;
  priority: Priority;
};

export type FieldIssue = { field: string; issue: string };

/** GET /api/reports/daily-summary: bookings created on one day (IST). */
export type DailySummary = {
  date: string; // YYYY-MM-DD
  timezone: string;
  totalBookings: number;
  /** Every status is present, 0 when there were none. */
  byStatus: Record<BookingStatus, number>;
  /** null when no booking created that day has reached the pickup yet. */
  averageMinutesRequestedToPickup: number | null;
  /** How many bookings the average is based on. */
  pickupsMeasured: number;
};

/**
 * Where a patient SMS is on its way (GET /api/notifications):
 *   in_outbox  saved with the booking change, not yet published (attempts > 0: SQS is being retried)
 *   on_queue   published to SQS, waiting for the worker
 *   sent       sent by the worker
 *   failed     the worker gave up after 24h
 */
export type SmsState = 'in_outbox' | 'on_queue' | 'sent' | 'failed';
export type SmsEventType = 'booking.assigned' | 'booking.completed';

export type SmsNotification = {
  eventId: number;
  bookingId: number;
  type: SmsEventType;
  patientName: string;
  /** The patient's phone, in full (a real production system would mask it). */
  to: string;
  message: string;
  state: SmsState;
  /** How it was sent: through SQS, or directly by the worker while SQS was down. */
  via: 'sqs' | 'direct' | null;
  attempts: number;
  createdAt: string;
  sentAt: string | null;
  /** Seconds from the booking change to the SMS being sent. */
  deliverySeconds: number | null;
};
