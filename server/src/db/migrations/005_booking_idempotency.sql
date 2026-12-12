-- Idempotency key for POST /bookings: a retried request (same Idempotency-Key header) returns the
-- booking it already created instead of creating a duplicate.
--   idempotency_key: chosen by the client, one per booking attempt. UNIQUE, so even two copies of the
--                    same request arriving at the same moment can only insert one row.
--   request_hash:    SHA-256 of the request body, to detect a key reused for a different booking.
-- Both are NULL for bookings created without the header.

ALTER TABLE bookings ADD COLUMN idempotency_key text;
ALTER TABLE bookings ADD COLUMN request_hash text;

ALTER TABLE bookings ADD CONSTRAINT bookings_idempotency_key_unique UNIQUE (idempotency_key);
ALTER TABLE bookings ADD CONSTRAINT bookings_idempotency_key_has_hash
  CHECK ((idempotency_key IS NULL) = (request_hash IS NULL));
