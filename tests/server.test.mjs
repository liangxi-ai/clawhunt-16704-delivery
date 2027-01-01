// Static server: serves the project, rejects traversal, honours the frame sink.
// Runs fully offline against a loopback port on 127.0.0.1.
import { test, run, assert } from './harness.mjs';
import { startServer } from '../tools/serve.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mkdtempSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function withServer(fn) {
  const { server, port } = await startServer({ port: 0, host: '127.0.0.1', root: ROOT });
  try {
    return await fn(port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('serves index.html at root', async () => {
  await withServer(async (port) => {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    assert(res.ok, 'root responds 200');
    const body = await res.text();
    assert(body.includes('Tidewisp'), 'serves the game page');
    assert(res.headers.get('content-type').includes('text/html'), 'html content-type');
  });
});

test('serves ES modules with a JS content-type', async () => {
  await withServer(async (port) => {
    const res = await fetch(`http://127.0.0.1:${port}/src/main.js`);
    assert(res.ok, 'module responds 200');
    assert(res.headers.get('content-type').includes('javascript'), 'js content-type');
  });
});

test('serves JSON level data', async () => {
  await withServer(async (port) => {
    const res = await fetch(`http://127.0.0.1:${port}/data/levels.json`);
    assert(res.ok);
    const doc = await res.json();
    assert(Array.isArray(doc.levels), 'parses as the level doc');
  });
});

test('serves SVG assets with the right type', async () => {
  await withServer(async (port) => {
    const res = await fetch(`http://127.0.0.1:${port}/assets/cover.svg`);
    assert(res.ok);
    assert(res.headers.get('content-type').includes('svg'), 'svg content-type');
  });
});

test('404s an unknown path without crashing', async () => {
  await withServer(async (port) => {
    const res = await fetch(`http://127.0.0.1:${port}/does/not/exist.js`);
    assert(res.status === 404, 'unknown path is 404');
  });
});

test('frame sink accepts a PNG POST and rejects non-png', async () => {
  const sink = mkdtempSync(join(tmpdir(), 'tw-sink-'));
  const { server, port } = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, frameDir: sink });
  try {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
    const ok = await fetch(`http://127.0.0.1:${port}/_frames/sess/0001.png`, { method: 'POST', body: png });
    assert(ok.status === 204, 'png accepted with 204');
    const files = readdirSync(join(sink, 'sess'));
    assert(files.includes('0001.png'), 'frame written into the session subdir');

    const bad = await fetch(`http://127.0.0.1:${port}/_frames/sess/evil.txt`, { method: 'POST', body: Buffer.from('x') });
    assert(bad.status === 400, 'non-png rejected');
  } finally {
    await new Promise((r) => server.close(r));
    rmSync(sink, { recursive: true, force: true });
  }
});

test('frame sink refuses path traversal in the segment', async () => {
  const sink = mkdtempSync(join(tmpdir(), 'tw-sink2-'));
  const { server, port } = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, frameDir: sink });
  try {
    // Over-long traversal is rejected (segment count > 3) or sanitised; either
    // way it must not escape the sink dir.
    const res = await fetch(`http://127.0.0.1:${port}/_frames/..%2F..%2F..%2Fetc%2Fx.png`, { method: 'POST', body: Buffer.alloc(16, 1) });
    assert(res.status === 403 || res.status === 400, `traversal blocked (got ${res.status})`);
  } finally {
    await new Promise((r) => server.close(r));
    rmSync(sink, { recursive: true, force: true });
  }
});

run();
