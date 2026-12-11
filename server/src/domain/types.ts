// Domain types shared across services, controllers and queries.
// The string values match the Postgres enums in 001_init.sql exactly.

export const BOOKING_STATUSES = [
  'requested',
  'assigned',
  'en_route',
  'at_pickup',
  'to_hospital',
  'completed',
  'cancelled',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PRIORITIES = ['critical', 'urgent', 'normal'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const AMBULANCE_TYPES = ['BLS', 'ALS'] as const;
export type AmbulanceType = (typeof AMBULANCE_TYPES)[number];

export const AMBULANCE_STATUSES = ['available', 'busy'] as const;
export type AmbulanceStatus = (typeof AMBULANCE_STATUSES)[number];

export type Ambulance = {
  id: string;
  vehicleNumber: string;
  type: AmbulanceType;
  lat: number;
  lng: number;
  status: AmbulanceStatus;
  createdAt: Date;
  updatedAt: Date;
};

export type Booking = {
  id: string;
  patientName: string;
  phone: string;
  pickupLat: number;
  pickupLng: number;
  destinationHospital: string;
  priority: Priority;
  status: BookingStatus;
  ambulanceId: string | null;
  etaMinutes: number | null;
  createdAt: Date;
  updatedAt: Date;
};

/** The ambulance fields shown on a booking. */
export type AmbulanceSummary = Pick<Ambulance, 'id' | 'vehicleNumber' | 'type'>;

/** A booking joined with its assigned ambulance (null until assigned). */
export type BookingWithAmbulance = Booking & {
  ambulance: AmbulanceSummary | null;
};

export type StatusHistoryEntry = {
  fromStatus: BookingStatus | null; // null for the initial 'requested' entry
  toStatus: BookingStatus;
  changedAt: Date;
};
