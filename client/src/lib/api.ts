import type {
  Ambulance,
  Booking,
  BookingPage,
  BookingStatus,
  CreateBookingInput,
  DailySummary,
  FieldIssue,
  SmsNotification,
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

type RequestOptions = {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
};

/** Sends a request and returns the parsed body with the HTTP status; throws ApiError for 4xx/5xx and network failures. */
async function send<T>(path: string, options: RequestOptions = {}): Promise<{ data: T; status: number }> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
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
  return { data: body as T, status: response.status };
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return (await send<T>(path, options)).data;
}

export const api = {
  /** Everything on the board: all non-final bookings. */
  listActiveBookings: (signal?: AbortSignal) => request<BookingPage>('/bookings?active=true&limit=100', { signal }),

  listAmbulances: (signal?: AbortSignal) => request<{ data: Ambulance[] }>('/ambulances', { signal }),

  /**
   * idempotencyKey: the same key on every retry of one booking attempt. The API then returns the booking
   * it already created (200, replayed) instead of a duplicate (201 means newly created).
   */
  createBooking: async (input: CreateBookingInput, idempotencyKey: string) => {
    const { data, status } = await send<Booking>('/bookings', {
      method: 'POST',
      body: input,
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return { booking: data, replayed: status === 200 };
  },

  assignAmbulance: (bookingId: number) => request<Booking>(`/bookings/${bookingId}/assign`, { method: 'POST' }),

  updateStatus: (bookingId: number, status: BookingStatus) =>
    request<Booking>(`/bookings/${bookingId}/status`, { method: 'PATCH', body: { status } }),

  /** date is YYYY-MM-DD in IST. */
  getDailySummary: (date: string, signal?: AbortSignal) =>
    request<DailySummary>(`/reports/daily-summary?date=${encodeURIComponent(date)}`, { signal }),

  /** The newest patient SMS, newest first: sent ones and those still on their way. */
  listNotifications: (signal?: AbortSignal) =>
    request<{ data: SmsNotification[] }>('/notifications?limit=100', { signal }),
};
