// Mirrors the API's JSON shapes. Dates arrive as ISO strings.

export type BookingStatus =
  | 'requested'
  | 'assigned'
  | 'en_route'
  | 'at_pickup'
  | 'to_hospital'
  | 'completed'
  | 'cancelled';

export type Priority = 'critical' | 'urgent' | 'normal';
export type AmbulanceType = 'ALS' | 'BLS';
export type AmbulanceStatus = 'available' | 'busy';

export type LatLng = { lat: number; lng: number };

export type Booking = {
  id: string;
  patientName: string;
  phone: string;
  pickup: LatLng;
  destinationHospital: string;
  priority: Priority;
  status: BookingStatus;
  ambulance: { id: string; vehicleNumber: string; type: AmbulanceType } | null;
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
  id: string;
  vehicleNumber: string;
  type: AmbulanceType;
  location: LatLng;
  status: AmbulanceStatus;
  activeBookingId: string | null;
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
