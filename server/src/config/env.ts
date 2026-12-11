import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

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
    CORS_ORIGIN: z.string().default('http://localhost:5174'),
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
