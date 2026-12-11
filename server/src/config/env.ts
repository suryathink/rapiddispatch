import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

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

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    QUEUE_DRIVER: z.enum(['sqs', 'memory']).default('memory'),
    AWS_REGION: z.string().default('ap-south-1'),
    // Only set locally (LocalStack). In production the SDK talks to real SQS.
    AWS_ENDPOINT_URL: z.url().optional(),
    SQS_QUEUE_URL: z.url().optional(),
    CORS_ORIGIN: corsOriginsSchema.default(['http://localhost:5173']),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  })
  .refine((env) => env.QUEUE_DRIVER !== 'sqs' || env.SQS_QUEUE_URL, {
    message: 'SQS_QUEUE_URL is required when QUEUE_DRIVER=sqs',
    path: ['SQS_QUEUE_URL'],
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // Fail fast at startup with a readable list of what is wrong.
  console.error('Invalid environment variables:', z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
