// Starts the API and the worker together, for one mode:
//
//   npm run dev    → node scripts/start.js development   (tsx watch, .env.development)
//   npm run prod   → node scripts/start.js production    (compiled dist/, .env.production)
//
// Each output line is prefixed with [api] or [worker]. Ctrl+C stops both.
// If either process exits on its own (e.g. a missing production setting), the other is stopped too,
// so the system never runs half-started.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const mode = process.argv[2] ?? 'development';
if (mode !== 'development' && mode !== 'production') {
  console.error(`Unknown mode "${mode}". Use "development" or "production".`);
  process.exit(1);
}

const serverDir = path.resolve(__dirname, '..');
const envFile = `.env.${mode}`;
if (!fs.existsSync(path.join(serverDir, envFile))) {
  console.error(`Missing server/${envFile}. Copy server/${envFile}.example to server/${envFile} and fill it in.`);
  process.exit(1);
}

// The command for each process. Both run with the same Node binary that runs this script.
function commandFor(entry) {
  if (mode === 'development') {
    const tsxCli = require.resolve('tsx/cli');
    return [tsxCli, 'watch', '--clear-screen=false', `--env-file=${envFile}`, `src/${entry}.ts`];
  }
  return [`--env-file=${envFile}`, `dist/${entry}.js`];
}

const processes = [
  { name: 'api', entry: 'index' },
  { name: 'worker', entry: 'worker' },
];

let stopping = false;
let exitCode = 0;
const running = new Set();

/**
 * Stops both processes. With forward=false (Ctrl+C) the terminal has already sent Ctrl+C to the
 * children, so we only wait for their clean shutdown; sending another signal would, on Windows,
 * kill them immediately and cut that shutdown short. Anything still running after 10s is killed.
 */
function stopAll(signal, forward = true) {
  if (stopping) return;
  stopping = true;
  if (forward) {
    for (const child of running) child.kill(signal);
  }
  setTimeout(() => {
    for (const child of running) child.kill('SIGKILL');
  }, 10_000).unref();
}

console.log(`Starting api + worker in ${mode} mode (server/${envFile})`);

for (const { name, entry } of processes) {
  const child = spawn(process.execPath, commandFor(entry), { cwd: serverDir, stdio: ['ignore', 'pipe', 'pipe'] });
  running.add(child);

  for (const stream of [child.stdout, child.stderr]) {
    readline.createInterface({ input: stream }).on('line', (line) => console.log(`[${name}] ${line}`));
  }

  child.on('exit', (code, signal) => {
    running.delete(child);
    if (!stopping) {
      console.error(`[${name}] exited (${signal ?? `code ${code}`}); stopping the other process`);
      exitCode = code || 1;
      stopAll('SIGTERM');
    }
    if (running.size === 0) process.exit(exitCode);
  });
}

// Ctrl+C in a terminal reaches the children directly, so just wait for them.
process.on('SIGINT', () => stopAll('SIGINT', false));
// `kill` / Docker-style stops only reach this process, so pass them on.
process.on('SIGTERM', () => stopAll('SIGTERM'));
