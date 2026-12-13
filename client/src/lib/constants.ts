import type { BookingStatus, LatLng, Priority, SmsEventType, SmsState } from '@/types';

export const BOOKINGS_POLL_MS = 3000;
export const AMBULANCES_POLL_MS = 5000;
/** Same pace as the board, so an SMS appears within seconds of the worker sending it. */
export const NOTIFICATIONS_POLL_MS = 3000;
/** The daily summary changes slowly; it is also refreshed right after every booking change. */
export const SUMMARY_POLL_MS = 30000;

/** Reports use India time, matching the API. */
export const REPORT_TIMEZONE = 'Asia/Kolkata';

/** Board columns, in trip order. completed and cancelled leave the board. */
export const BOARD_COLUMNS: BookingStatus[] = ['requested', 'assigned', 'en_route', 'at_pickup', 'to_hospital'];

export const STATUS_LABELS: Record<BookingStatus, string> = {
  requested: 'Requested',
  assigned: 'Assigned',
  en_route: 'En route',
  at_pickup: 'At pickup',
  to_hospital: 'To hospital',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/** Button text for moving a booking INTO each status. */
export const ACTION_LABELS: Record<BookingStatus, string> = {
  requested: 'Requested',
  assigned: 'Assign ambulance',
  en_route: 'Mark en route',
  at_pickup: 'Mark at pickup',
  to_hospital: 'Start trip to hospital',
  completed: 'Complete trip',
  cancelled: 'Cancel booking',
};

export const SMS_STATE_LABELS: Record<SmsState, string> = {
  in_outbox: 'In outbox',
  on_queue: 'On SQS',
  sent: 'Sent',
  failed: 'Failed',
};

export const SMS_TYPE_LABELS: Record<SmsEventType, string> = {
  'booking.assigned': 'Ambulance assigned',
  'booking.completed': 'Trip completed',
};

export const PRIORITIES: Priority[] = ['critical', 'urgent', 'normal'];

export const PRIORITY_LABELS: Record<Priority, string> = {
  critical: 'Critical',
  urgent: 'Urgent',
  normal: 'Normal',
};

/** Lower is more urgent. Used to keep critical bookings at the top of every column. */
export const PRIORITY_RANK: Record<Priority, number> = { critical: 0, urgent: 1, normal: 2 };

/** Suggestions for the hospital field. Free text is still allowed. */
export const HOSPITALS = [
  'Osmania General Hospital, Afzalgunj',
  'Gandhi Hospital, Secunderabad',
  'NIMS, Punjagutta',
  'Apollo Hospitals, Jubilee Hills',
  'Yashoda Hospitals, Somajiguda',
  'Care Hospitals, Banjara Hills',
  'KIMS Hospitals, Secunderabad',
  'AIG Hospitals, Gachibowli',
];

/**
 * Well-known Hyderabad areas with approximate centre coordinates. Bookings store only a pickup
 * lat/lng, so cards show the nearest of these as the "From" place name.
 */
export const AREAS: { name: string; lat: number; lng: number }[] = [
  { name: 'Gachibowli', lat: 17.4401, lng: 78.3489 },
  { name: 'Hitech City', lat: 17.4435, lng: 78.3772 },
  { name: 'Madhapur', lat: 17.4483, lng: 78.3915 },
  { name: 'Kondapur', lat: 17.46, lng: 78.364 },
  { name: 'Kukatpally', lat: 17.4849, lng: 78.4138 },
  { name: 'Jubilee Hills', lat: 17.4325, lng: 78.4071 },
  { name: 'Banjara Hills', lat: 17.4156, lng: 78.4347 },
  { name: 'Ameerpet', lat: 17.4375, lng: 78.4482 },
  { name: 'Begumpet', lat: 17.4447, lng: 78.4664 },
  { name: 'Somajiguda', lat: 17.4239, lng: 78.4573 },
  { name: 'Secunderabad', lat: 17.4399, lng: 78.4983 },
  { name: 'Tolichowki', lat: 17.399, lng: 78.415 },
  { name: 'Mehdipatnam', lat: 17.395, lng: 78.44 },
  { name: 'Charminar', lat: 17.3616, lng: 78.4747 },
  { name: 'Malakpet', lat: 17.373, lng: 78.5 },
  { name: 'Dilsukhnagar', lat: 17.3688, lng: 78.5247 },
  { name: 'LB Nagar', lat: 17.3457, lng: 78.5522 },
  { name: 'Uppal', lat: 17.4058, lng: 78.5591 },
];

/** A spot close to a random known area (within about 500 m), so the card shows a real place name. */
export function randomHyderabadLocation(): LatLng {
  const area = AREAS[Math.floor(Math.random() * AREAS.length)]!;
  const jitter = () => (Math.random() - 0.5) * 0.009;
  return { lat: Number((area.lat + jitter()).toFixed(4)), lng: Number((area.lng + jitter()).toFixed(4)) };
}
