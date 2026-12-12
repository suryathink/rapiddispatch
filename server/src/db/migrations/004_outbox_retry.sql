-- Outbox retries with growing gaps instead of 10 rapid attempts, plus a direct-send fallback.
--   next_attempt_at: when the relay may try this event again (backoff after each failed publish).
--   'sent_directly': SQS stayed unreachable, so the worker sent the SMS itself (see outboxRelay.ts).

ALTER TABLE outbox_events ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE outbox_events DROP CONSTRAINT outbox_events_status_check;
ALTER TABLE outbox_events ADD CONSTRAINT outbox_events_status_check
  CHECK (status IN ('pending', 'published', 'sent_directly', 'failed'));

-- The relay now looks for pending events that are due, so index what it filters and sorts on.
DROP INDEX outbox_events_pending_idx;
CREATE INDEX outbox_events_due_idx ON outbox_events (next_attempt_at) WHERE status = 'pending';
