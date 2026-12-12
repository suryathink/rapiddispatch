// Runs before each test file, before any app module is imported.
process.env.LOG_LEVEL ??= 'silent';
// Integration tests always use a separate database, never the dev one.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5433/rapiddispatch_test';
// Two allowed frontends, so tests can check that every listed origin works.
process.env.CORS_ORIGIN = 'http://localhost:5173,http://localhost:5174';
