// shots.mjs — takes the entry screenshots: serves game/ locally, renders
// each ?shot= preset in headless Chromium at 1280x720, and writes JPEGs to
// screenshots/. Real renders of the game's own code, nothing composited.
// Usage: node tools/shots.mjs [chromium-path]

import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';

const repo = fileURLToPath(new URL('..', import.meta.url));
const gameRoot = join(repo, 'game');
const shots = JSON.parse(await readFile(join(repo, 'shots.json'), 'utf8'));

function findChromium() {
  if (process.argv[2]) return process.argv[2];
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache).sort().reverse()) {
      for (const rel of [
        'chrome-headless-shell-linux64/chrome-headless-shell',
        'chrome-linux64/chrome',
        'chrome-linux/chrome',
      ]) {
        const candidate = join(cache, dir, rel);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) {
    try {
      return execFileSync('which', [name], { encoding: 'utf8' }).trim();
    } catch { /* keep looking */ }
  }
  throw new Error('no Chromium found; pass its path as an argument');
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const rel = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(gameRoot, rel));
    res.writeHead(200, { 'content-type': types[extname(rel)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const chromium = findChromium();
await mkdir(join(repo, 'screenshots'), { recursive: true });

// Async spawn: the static server above lives in this process, so a blocking
// exec would starve it and Chromium would wait forever.
function runChromium(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(chromium, args, { stdio: 'pipe' });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('chromium timeout')); }, 120000);
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`chromium exited ${code}`));
    });
  });
}

for (const shot of shots) {
  const png = join(tmpdir(), `aurora-${shot.name}.png`);
  const url = `http://127.0.0.1:${port}/index.html${shot.query}`;
  await runChromium([
    '--headless', '--no-sandbox', '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader', '--hide-scrollbars',
    '--window-size=1280,720', '--virtual-time-budget=2500',
    `--screenshot=${png}`, url,
  ]);
  const jpg = join(repo, 'screenshots', shot.name);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-q:v', '4', jpg]);
  console.log(`${shot.name}: ${statSync(jpg).size} bytes`);
}
server.close();
