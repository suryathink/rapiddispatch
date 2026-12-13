import { z } from 'zod';

// Environment variables are loaded by the start command, not by this file:
//   development: tsx --env-file=.env.development   (npm run dev)
//   production:  node --env-file=.env.production   (npm run prod)
//   tests:       tests/setupEnv.ts
//   Docker:      the `environment:` block in docker-compose.yml
// This file only validates them, and refuses to start if anything is wrong.

/** Where LocalStack (the local SQS stand-in) listens in development. */
const LOCALSTACK_URL = 'http://localhost:4566';

/**
 * CORS_ORIGIN is a comma-separated list of origins allowed to call the API, e.g.
 * "http://localhost:5173,http://localhost:5174". Each entry must be a URL. A trailing "/" is removed
 * because browsers send the Origin header without one, so "http://localhost:5173/" would never match.
 */
export const corsOriginsSchema = z
  .string()
  .transform((raw) =>
    raw
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter((origin) => origin.length > 0),
  )
  .pipe(
    z.array(z.url('each origin must be a URL like http://localhost:5173')).min(1, 'at least one origin is required'),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'is required'),
  AWS_REGION: z.string().default('ap-south-1'),
  // Set only in development (LocalStack). In production the SDK talks to real AWS.
  AWS_ENDPOINT_URL: z.url().optional(),
  // Read directly by the AWS SDK. Left unset on EC2, where the SDK uses the instance's IAM role instead.
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  SQS_QUEUE_URL: z.url().default(`${LOCALSTACK_URL}/000000000000/rapiddispatch-events`),
  CORS_ORIGIN: corsOriginsSchema.default(['http://localhost:5173']),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Env = z.output<typeof envSchema>;

const REAL_SQS_URL = /^https:\/\/(sqs\.[a-z0-9-]+|[a-z0-9-]+\.queue)\.amazonaws\.com\/\d{12}\/[\w-]+$/;
const LOCAL_DATABASE = /@(localhost|127\.0\.0\.1)[:/]/;

/**
 * Extra rules for NODE_ENV=production. They check the raw values (before defaults), so a
 * development default can never quietly fill in a missing production setting.
 */
export function productionProblems(raw: Record<string, string | undefined>): string[] {
  const problems: string[] = [];
  const required = ['DATABASE_URL', 'SQS_QUEUE_URL', 'AWS_REGION', 'CORS_ORIGIN'];
  for (const name of required) {
    if (!raw[name]?.trim()) problems.push(`${name}: required in production`);
  }

  // AWS credentials: both keys (running outside AWS, e.g. a laptop) or neither (on EC2, the SDK uses
  // the instance's IAM role, so no keys are stored on the server). Only one of them is a mistake.
  const hasKeyId = Boolean(raw.AWS_ACCESS_KEY_ID?.trim());
  const hasSecret = Boolean(raw.AWS_SECRET_ACCESS_KEY?.trim());
  if (hasKeyId !== hasSecret) {
    const missing = hasKeyId ? 'AWS_SECRET_ACCESS_KEY' : 'AWS_ACCESS_KEY_ID';
    problems.push(`${missing}: set both AWS keys, or neither to use the server's IAM role (on EC2)`);
  }

  if (raw.AWS_ENDPOINT_URL) {
    problems.push('AWS_ENDPOINT_URL: must not be set in production (it sends queue traffic to LocalStack, not AWS)');
  }
  if (raw.SQS_QUEUE_URL && !REAL_SQS_URL.test(raw.SQS_QUEUE_URL)) {
    problems.push(
      'SQS_QUEUE_URL: must be a real AWS queue URL, like https://sqs.ap-southeast-2.amazonaws.com/123456789012/rapiddispatch-events',
    );
  }
  if (raw.AWS_ACCESS_KEY_ID === 'test' || raw.AWS_SECRET_ACCESS_KEY === 'test') {
    problems.push(
      'AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY: "test" is the LocalStack dummy key; use a real access key',
    );
  }
  if (raw.DATABASE_URL && LOCAL_DATABASE.test(raw.DATABASE_URL)) {
    problems.push('DATABASE_URL: points at a local database; production must use the hosted database (RDS or Neon)');
  }
  return problems;
}

/** Validates process.env. On any problem, prints every issue at once and exits instead of starting half-configured. */
function loadEnv(): Env {
  // A line like `SQS_QUEUE_URL=` in an env file means "not filled in yet": treat it as missing, not as "".
  const raw = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value?.trim()));
  const parsed = envSchema.safeParse(raw);

  // One message per setting: the production rules first (they are more specific), then the basic schema checks.
  const problems = new Map<string, string>();
  if (raw.NODE_ENV === 'production') {
    for (const problem of productionProblems(raw)) problems.set(problem.split(':')[0]!, problem);
  }
  for (const issue of parsed.error?.issues ?? []) {
    const name = issue.path.join('.');
    if (!problems.has(name)) problems.set(name, `${name}: ${issue.message}`);
  }

  if (!parsed.success || problems.size > 0) {
    const mode = process.env.NODE_ENV ?? 'development';
    console.error(
      `Cannot start in ${mode} mode. Fix these settings (server/.env.${mode}):\n` +
        [...problems.values()].map((problem) => `  - ${problem}`).join('\n'),
    );
    process.exit(1);
  }
  return parsed.data;
}

export const env = loadEnv();
