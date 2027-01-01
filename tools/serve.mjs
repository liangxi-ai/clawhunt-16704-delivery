// Minimal static file server for local play. Zero dependencies.
//
//   node tools/serve.mjs            # http://127.0.0.1:8080
//   node tools/serve.mjs --port 9000
//
// Serves the project root so index.html, src/ and data/ resolve. Correct
// content-types for ES modules, JSON, SVG and WebP/PNG. Directory requests fall
// back to index.html. Path traversal is refused.
import { createServer } from 'node:http';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, normalize, extname } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number((() => {
  const i = process.argv.indexOf('--port');
  return i >= 0 ? process.argv[i + 1] : process.env.PORT || 8080;
})());
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.gif': 'image/gif',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

export function startServer({ port = PORT, host = HOST, root = ROOT, frameDir = null } = {}) {
  // Always work with an absolute root so the traversal guard below is exact.
  root = resolve(root);
  const sinkDir = frameDir ? resolve(frameDir) : null;
  const server = createServer(async (req, res) => {
    try {
      // Optional frame sink (used only by the capture pipeline): the browser
      // POSTs raw PNG frames here; nothing else writes to disk.
      if (sinkDir && req.method === 'POST' && req.url.startsWith('/_frames/')) {
        // Sanitise each path segment; keep subdirectories (one per session).
        const raw = decodeURIComponent(req.url.slice('/_frames/'.length));
        const segs = raw.split('/').filter(Boolean).map((s) => s.replace(/[^A-Za-z0-9_.-]/g, '_'));
        const name = segs.join('/');
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = Buffer.concat(chunks);
        if (!name.endsWith('.png') || body.length < 8 || segs.length > 3) {
          res.writeHead(400);
          res.end('bad frame');
          return;
        }
        const full = join(sinkDir, name);
        if (!resolve(full).startsWith(sinkDir + '/')) {
          res.writeHead(403);
          res.end('forbidden');
          return;
        }
        await mkdir(dirname(full), { recursive: true });
        await writeFile(full, body);
        res.writeHead(204, { 'access-control-allow-origin': '*' });
        res.end();
        return;
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
        });
        res.end();
        return;
      }
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      let rel = decodeURIComponent(url.pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      const safe = normalize(rel).replace(/^(\.\.[/\\])+/, '');
      let filePath = join(root, safe);
      if (!filePath.startsWith(root)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      let info;
      try {
        info = await stat(filePath);
      } catch {
        info = null;
      }
      if (info && info.isDirectory()) filePath = join(filePath, 'index.html');
      const data = await readFile(filePath);
      res.writeHead(200, {
        'content-type': MIME[extname(filePath)] || 'application/octet-stream',
        'cache-control': 'no-cache',
        'access-control-allow-origin': '*',
      });
      res.end(data);
    } catch (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`Not found: ${req.url}`);
    }
  });
  return new Promise((ok) => {
    server.listen(port, host, () => ok({ server, port: server.address().port, host }));
  });
}

// CLI entrypoint.
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { port, host } = await startServer();
  console.log(`Tidewisp dev server → http://${host}:${port}/  (Ctrl-C to stop)`);
}
