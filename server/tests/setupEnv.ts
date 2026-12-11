// Runs before each test file, before any app module is imported.
// dotenv never overrides variables that are already set, so these win over server/.env.
process.env.LOG_LEVEL ??= 'silent';
process.env.QUEUE_DRIVER = 'memory';
