/**
 * Test entry point: bring up a static server on a free port, run the smoke
 * suite against it, then tear the server down whatever the outcome.
 */

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Ask the OS for an unused port so parallel runs don't collide. */
const freePort = () => new Promise((resolve, reject) => {
  const s = createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

const port = await freePort();

const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], {
  cwd: ROOT,
  stdio: 'ignore',
});

const shutdown = () => { if (!server.killed) server.kill(); };
process.on('exit', shutdown);
process.on('SIGINT', () => { shutdown(); process.exit(130); });

// Wait for the server to answer before handing over to the suite.
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 50; i += 1) {
  try {
    const res = await fetch(`${base}/index.html`);
    if (res.ok) break;
  } catch { /* not up yet */ }
  await new Promise((r) => setTimeout(r, 100));
}

const suite = spawn(process.execPath, [join(ROOT, 'test/smoke.mjs')], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, PP_URL: `${base}/index.html` },
});

suite.on('exit', (code) => {
  shutdown();
  process.exit(code ?? 1);
});
