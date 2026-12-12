-- One row per event the notification consumer has handled. The UNIQUE event_id is what makes
-- the consumer idempotent: a redelivered event conflicts here and is skipped, so no duplicate SMS.

CREATE TABLE notifications (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id   bigint NOT NULL UNIQUE,
  -- No foreign key on purpose: the consumer acts only on the event payload and could run as a
  -- separate service (e.g. a Lambda) with its own database.
  booking_id bigint NOT NULL,
  message    text NOT NULL,
  sent_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notifications_booking_id_idx ON notifications (booking_id);
