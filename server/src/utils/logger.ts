import log4js from 'log4js';

import { env } from '@/config/env';

// Logging with log4js. Calls follow the log4js style: message first, then an optional context object:
//
//   logger.info('Outbox event published', { eventId, type });
//   logger.error('Unhandled error', { err, requestId });
//
// Each line is printed as one JSON object (time, level, message and the context fields), so Docker
// and log tools can filter on fields like eventId or requestId instead of grepping free text.

/** Errors do not survive JSON.stringify (their fields are not enumerable), so copy the useful parts. */
function serializeError(err: Error): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  // pg and AWS errors carry a code (e.g. '23505'); keep it.
  if ('code' in err) extra.code = (err as { code: unknown }).code;
  return { name: err.name, message: err.message, ...extra, stack: err.stack };
}

function toLoggable(value: unknown): unknown {
  return value instanceof Error ? serializeError(value) : value;
}

// log4js passes the call's arguments as logEvent.data: [message, context?].
log4js.addLayout('json', () => (logEvent) => {
  const [message, context] = logEvent.data as [unknown, unknown];

  const fields: Record<string, unknown> = {};
  if (context && typeof context === 'object' && !(context instanceof Error)) {
    for (const [key, value] of Object.entries(context)) {
      fields[key] = toLoggable(value);
    }
  } else if (context !== undefined) {
    fields.data = toLoggable(context);
  }

  return JSON.stringify({
    time: logEvent.startTime.toISOString(),
    level: logEvent.level.levelStr.toLowerCase(),
    service: 'rapiddispatch',
    msg: message instanceof Error ? message.message : message,
    ...fields,
  });
});

// LOG_LEVEL=silent (used by tests) maps to log4js's 'off'.
const level = env.LOG_LEVEL === 'silent' ? 'off' : env.LOG_LEVEL;

log4js.configure({
  appenders: { stdout: { type: 'stdout', layout: { type: 'json' } } },
  categories: { default: { appenders: ['stdout'], level } },
});

export const logger = log4js.getLogger();
