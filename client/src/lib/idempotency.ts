import type { CreateBookingInput } from '@/types';

/**
 * Idempotency keys for "Create booking".
 *
 * One key per booking attempt, reused for every retry of that attempt, so the API returns the booking
 * it already created instead of making a duplicate (e.g. when the response was lost and the dispatcher
 * clicks Create again, or refreshes the page and submits again).
 *
 * sessionStorage keeps only { key, bodyHash, createdAt }: a SHA-256 fingerprint of the booking, never
 * the patient's details. The key is reused only for the exact same booking (same fingerprint) and for at
 * most 10 minutes, so a leftover key can never be attached to a different booking. sessionStorage is per
 * tab and is cleared when the tab closes.
 */

const STORAGE_KEY = 'rapiddispatch.pendingBooking';
const MAX_AGE_MS = 10 * 60 * 1000;

type PendingBooking = { key: string; bodyHash: string; createdAt: number };

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function readPending(): PendingBooking | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === 'object' &&
      value !== null &&
      'key' in value &&
      typeof value.key === 'string' &&
      'bodyHash' in value &&
      typeof value.bodyHash === 'string' &&
      'createdAt' in value &&
      typeof value.createdAt === 'number'
    ) {
      return { key: value.key, bodyHash: value.bodyHash, createdAt: value.createdAt };
    }
  } catch {
    // Storage unavailable (e.g. blocked by the browser) or corrupted: behave as if nothing is pending.
  }
  return null;
}

/** The key to send with this booking: the pending one if it is the same booking and recent, otherwise a new one. */
export async function idempotencyKeyFor(booking: CreateBookingInput): Promise<string> {
  const bodyHash = await sha256Hex(JSON.stringify(booking));
  const pending = readPending();
  if (pending && pending.bodyHash === bodyHash && Date.now() - pending.createdAt < MAX_AGE_MS) {
    return pending.key;
  }

  const fresh: PendingBooking = { key: crypto.randomUUID(), bodyHash, createdAt: Date.now() };
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
  } catch {
    // Without storage the key still protects retries within this page; it just won't survive a refresh.
  }
  return fresh.key;
}

/** Called once the booking is created (or replayed): the next booking must get a new key. */
export function clearPendingBooking(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}
