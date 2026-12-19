// Minimal static server for local testing. No dependencies.
// Binds to localhost only; from another computer, tunnel in over SSH:
//   ssh -L 8787:localhost:8787 <user>@<this-pc>   then open http://localhost:8787
//
//   node scripts/serve.js            port 8787 (8080 is taken by qBittorrent)
//   PORT=3000 node scripts/serve.js
//   node scripts/serve.js --lan      reachable from the home network (npm run serve:lan);
//                                    Windows Firewall rule "EDH Hub dev server" allows
//                                    port 8787 on Private networks only

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { ROOT as REPO } from './lib/store.js';

const PORT = Number(process.env.PORT) || 8787;
// --site serves the built copy in _site/ (npm run build:site) instead of the repo.
const SITE_DIR = join(REPO, '_site');
const ROOT = process.argv.includes('--site') ? SITE_DIR : REPO;
const HOST = process.env.HOST || (process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1');

const TYPES = {
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

// Fonts and images are kept for a year, data is revalidated each time, and
// pages, scripts and styles are never cached so edits show up on reload.
function cacheFor(file) {
  const ext = extname(file);
  if (/^\.(woff2?|ttf|png|jpe?g|webp|avif|svg|ico)$/.test(ext)) return 'public, max-age=31536000, immutable';
  if (ext === '.json') return 'no-cache';
  return 'no-store';
}

// Never serve the tooling, dependencies or raw scrape cache.
const BLOCKED = /^[\\/](?:\.git|\.cache|node_modules|scripts|\.github)(?:[\\/]|$)/;

const server = createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(req.url.split(/[?#]/)[0]).replace(/\/{2,}/g, '/'));
    if (path.includes('..') || BLOCKED.test(path)) {
      res.writeHead(404).end('Not found');
      return;
    }
    let file = join(ROOT, path);
    if (!file.startsWith(ROOT + sep) && file !== ROOT) throw Object.assign(new Error(), { code: 'ENOENT' });
    // Files that only the build makes (card pages, sitemap, robots.txt) come
    // from the last build in _site/ (npm run build:site).
    const built = join(SITE_DIR, path);
    if (ROOT === REPO && built.startsWith(SITE_DIR + sep) && !(await stat(file).catch(() => null)) && (await stat(built).catch(() => null))) file = built;
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': cacheFor(file) });
    res.end(body);
  } catch (err) {
    // Like GitHub Pages: the built site's own 404 page for missing addresses.
    const notFound = err.code === 'ENOENT' ? await readFile(join(SITE_DIR, '404.html')).catch(() => null) : null;
    if (notFound) {
      res.writeHead(404, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' }).end(notFound);
      return;
    }
    res.writeHead(err.code === 'ENOENT' ? 404 : 500).end(err.code === 'ENOENT' ? 'Not found' : 'Server error');
  } finally {
    console.log(`${new Date().toLocaleTimeString()} ${req.socket.remoteAddress} ${req.method} ${req.url} ${res.statusCode}`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`CommanderLog dev server on port ${PORT}`);
  console.log(`  this PC:  http://localhost:${PORT}/`);
  if (HOST === '127.0.0.1') {
    console.log(`  remote:   ssh -L ${PORT}:localhost:${PORT} <user>@<this-pc>, then http://localhost:${PORT}/`);
    return;
  }
  for (const addrs of Object.values(networkInterfaces()))
    for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) console.log(`  network:  http://${a.address}:${PORT}/`);
});
