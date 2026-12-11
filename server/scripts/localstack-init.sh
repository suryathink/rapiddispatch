#!/bin/sh
# Runs inside LocalStack once it is ready. Creates the events queue with a dead-letter queue:
# a message that fails 5 times moves to the DLQ instead of being retried forever.
set -e

DLQ_URL=$(awslocal sqs create-queue --queue-name rapiddispatch-events-dlq --query QueueUrl --output text)
DLQ_ARN=$(awslocal sqs get-queue-attributes --queue-url "$DLQ_URL" --attribute-names QueueArn --query Attributes.QueueArn --output text)

awslocal sqs create-queue \
  --queue-name rapiddispatch-events \
  --attributes "{\"RedrivePolicy\":\"{\\\"deadLetterTargetArn\\\":\\\"$DLQ_ARN\\\",\\\"maxReceiveCount\\\":\\\"5\\\"}\"}"

echo "SQS queues ready: rapiddispatch-events (+ DLQ)"
