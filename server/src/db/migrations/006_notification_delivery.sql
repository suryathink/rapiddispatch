-- How each SMS reached the patient, for the Messages page:
--   'sqs'    the normal path: outbox relay → SQS → notification consumer
--   'direct' the fallback: SQS was unreachable for 30s, so the outbox relay sent it itself
--
-- The default stays on purpose: during a deploy the old worker (which does not know this column)
-- may still be running, and its inserts must keep working. The new code always sets it explicitly.

ALTER TABLE notifications ADD COLUMN delivered_via text NOT NULL DEFAULT 'sqs'
  CHECK (delivered_via IN ('sqs', 'direct'));

-- Rows sent before this column existed: the outbox records which ones the relay sent directly.
UPDATE notifications n
SET delivered_via = 'direct'
FROM outbox_events o
WHERE o.id = n.event_id AND o.status = 'sent_directly';
