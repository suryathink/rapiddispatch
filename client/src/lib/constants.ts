import type { BookingStatus, LatLng, Priority } from '../types';

export const BOOKINGS_POLL_MS = 3000;
export const AMBULANCES_POLL_MS = 5000;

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
  at_pickup: 'Reached pickup',
  to_hospital: 'Patient on board',
  completed: 'Complete trip',
  cancelled: 'Cancel',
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

/** Central Hyderabad, comfortably inside the API's accepted bounding box. */
const RANDOM_AREA = { minLat: 17.33, maxLat: 17.5, minLng: 78.34, maxLng: 78.56 };

export function randomHyderabadLocation(): LatLng {
  const between = (min: number, max: number) => Number((min + Math.random() * (max - min)).toFixed(4));
  return {
    lat: between(RANDOM_AREA.minLat, RANDOM_AREA.maxLat),
    lng: between(RANDOM_AREA.minLng, RANDOM_AREA.maxLng),
  };
}
