-- Transactional outbox: events are written in the same transaction as the booking change,
-- then a separate relay publishes them to the queue. See src/workers/outboxRelay.ts.

CREATE TABLE outbox_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,  -- doubles as the eventId consumers dedupe on
  event_type   text NOT NULL CHECK (event_type IN ('booking.assigned', 'booking.completed')),
  payload      jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'failed')),
  attempts     integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

-- The relay only ever scans pending rows, oldest first. A partial index stays small
-- because published rows (the vast majority over time) are not in it.
CREATE INDEX outbox_events_pending_idx ON outbox_events (created_at) WHERE status = 'pending';
