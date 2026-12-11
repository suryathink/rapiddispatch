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
