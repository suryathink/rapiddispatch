import type {
  Ambulance,
  Booking,
  BookingPage,
  BookingStatus,
  CreateBookingInput,
  DailySummary,
  FieldIssue,
} from '@/types';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api';

/** An error response from the API ({ error: { code, message, details } }), or a network failure (status 0). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: FieldIssue[];

  constructor(status: number, code: string, message: string, details: FieldIssue[] = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type ErrorBody = { error: { code: string; message: string; details?: FieldIssue[] } };

function isErrorBody(value: unknown): value is ErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const error = (value as { error: unknown }).error;
  return typeof error === 'object' && error !== null && 'message' in error && 'code' in error;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    // An abort is intentional (a newer request replaced this one); let callers recognise it.
    if (options.signal?.aborted) throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check that the API is running.');
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    if (isErrorBody(body)) {
      throw new ApiError(response.status, body.error.code, body.error.message, body.error.details ?? []);
    }
    throw new ApiError(response.status, 'HTTP_ERROR', `Request failed with status ${response.status}`);
  }
  return body as T;
}

export const api = {
  /** Everything on the board: all non-final bookings. */
  listActiveBookings: (signal?: AbortSignal) => request<BookingPage>('/bookings?active=true&limit=100', { signal }),

  listAmbulances: (signal?: AbortSignal) => request<{ data: Ambulance[] }>('/ambulances', { signal }),

  createBooking: (input: CreateBookingInput) => request<Booking>('/bookings', { method: 'POST', body: input }),

  assignAmbulance: (bookingId: number) => request<Booking>(`/bookings/${bookingId}/assign`, { method: 'POST' }),

  updateStatus: (bookingId: number, status: BookingStatus) =>
    request<Booking>(`/bookings/${bookingId}/status`, { method: 'PATCH', body: { status } }),

  /** date is YYYY-MM-DD in IST. */
  getDailySummary: (date: string, signal?: AbortSignal) =>
    request<DailySummary>(`/reports/daily-summary?date=${encodeURIComponent(date)}`, { signal }),
};
