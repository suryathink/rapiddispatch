// Runs before each test file, before any app module is imported.
// dotenv never overrides variables that are already set, so these win over server/.env.
process.env.LOG_LEVEL ??= 'silent';
process.env.QUEUE_DRIVER = 'memory';
// Integration tests always use a separate database, never the dev one from .env.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5433/rapiddispatch_test';
// Two allowed frontends, so tests can check that every listed origin works.
process.env.CORS_ORIGIN = 'http://localhost:5173,http://localhost:5174';
