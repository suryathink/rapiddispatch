// tsc only emits .js files, so copy the .sql migrations next to the compiled migrate.js.
const fs = require('node:fs');

fs.cpSync('src/db/migrations', 'dist/db/migrations', { recursive: true });
