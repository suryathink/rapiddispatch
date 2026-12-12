import { AREAS } from '@/lib/constants';

/** '9876543210' → '98XXXXXX10'. The board is on a shared screen, so phone numbers are masked. */
export function maskPhone(phone: string): string {
  if (phone.length <= 4) return phone;
  return phone.slice(0, 2) + 'X'.repeat(phone.length - 4) + phone.slice(-2);
}

export const PHONE_LENGTH = 10;

/** Keeps digits only, at most 10. Used while typing, so an 11th digit is simply ignored. */
export function phoneDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, PHONE_LENGTH);
}

/**
 * For pasted text: also drops a +91 / 91 country code or a leading 0 trunk prefix, so pasting
 * '+91 98765 43210' gives '9876543210' rather than a wrong number cut to '9198765432'.
 */
export function phoneFromPaste(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length > PHONE_LENGTH && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length > PHONE_LENGTH && digits.startsWith('0')) digits = digits.slice(1);
  return digits.slice(0, PHONE_LENGTH);
}

/** Short relative time: 'just now', '4 min ago', '2 h 5 min ago'. */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h ago` : `${hours} h ${rest} min ago`;
}

/**
 * Name of the known area closest to a point. Plain degree differences are accurate enough to pick
 * the nearest neighbourhood inside one city.
 */
export function nearestArea(lat: number, lng: number): string {
  let best = AREAS[0]!;
  let bestDistance = Infinity;
  for (const area of AREAS) {
    const distance = (area.lat - lat) ** 2 + (area.lng - lng) ** 2;
    if (distance < bestDistance) {
      best = area;
      bestDistance = distance;
    }
  }
  return best.name;
}

/** "just now", "12s ago", "3 min ago": for the live indicator. */
export function secondsAgo(date: Date, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (seconds < 2) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  return `${Math.floor(seconds / 60)} min ago`;
}

/** Today's date in the given time zone as YYYY-MM-DD ('en-CA' formats dates that way). */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
}
