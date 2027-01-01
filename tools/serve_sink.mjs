// Frame-sink server entrypoint used by tools/capture_video.mjs.
//
// Runs as its own process so the CDP round-trips in the parent don't compete for
// the event loop with the reverse tunnel. Prints `SINK_READY` once listening so
// the parent knows it can start driving the browser.
//
//   node tools/serve_sink.mjs --port 18923 --root <dir> --frames <dir>
import { startServer } from './serve.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (flag, def) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : def;
};

const port = Number(arg('--port', '18923'));
const root = resolve(arg('--root', ROOT));
const frames = resolve(arg('--frames', resolve(ROOT, '.tmp_frames', 'frames')));

const { port: actual } = await startServer({ port, host: '127.0.0.1', root, frameDir: frames });
process.stdout.write(`SINK_READY ${actual}\n`);
