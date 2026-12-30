/**
 * Lets a phone open a model in AR. The browser on this computer exports the open product and
 * sends the file here; a second, very small server then hands it to phones on the same Wi-Fi.
 *
 * Only that second server is reachable from the network, it starts the first time AR is used,
 * and it serves nothing but the exported models, each under a random name. The app and its
 * source stay on localhost.
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';

const PORT = 5180;
const KEEP = 24; // models held in memory
const LIMIT = 250 * 1024 * 1024;
const TYPES = { glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip', json: 'application/json' };
// The same phone page and floor placement as on the deployed site
const PAGES = {
  '/ar.html': [new URL('./public/ar.html', import.meta.url), 'text/html; charset=utf-8'],
  '/arfloor.js': [new URL('./public/arfloor.js', import.meta.url), 'text/javascript; charset=utf-8'],
};

const models = new Map(); // id -> { glb, usdz, json }
let sharing = null;

/** This computer's address on the local network, skipping virtual adapters. */
function address() {
  const found = Object.entries(networkInterfaces())
    .filter(([name]) => !/virtual|vethernet|vmware|wsl|loopback|bluetooth/i.test(name))
    .flatMap(([, list]) => list)
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'));
  return (found.find((a) => a.address.startsWith('192.168.')) || found[0])?.address;
}

function share() {
  sharing ||= new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
      const path = req.url.split('?')[0];
      const [, id, ext] = /^\/([a-f0-9]{16})\.(glb|usdz|json)$/.exec(path) || [];
      const body = PAGES[path] ? await readFile(PAGES[path][0]) : models.get(id)?.[ext];
      if (!body) return res.writeHead(404).end('Not found. Show the QR code again on the computer.');
      res.writeHead(200, {
        'Content-Type': ext ? TYPES[ext] : PAGES[path][1],
        'Content-Length': Buffer.byteLength(body),
        'Access-Control-Allow-Origin': '*',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    });
    let port = PORT;
    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE' && port < PORT + 10) server.listen(++port, '0.0.0.0');
      else reject(err);
    });
    server.on('listening', () => resolve(port));
    server.listen(port, '0.0.0.0');
    server.unref();
  }).catch((err) => {
    sharing = null;
    throw err;
  });
  return sharing;
}

const read = (req) =>
  new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > LIMIT) req.destroy(new Error('The model is too large to share.'));
      else parts.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });

/** POST /__ar/<id>.glb, .usdz or .json stores a file and answers with the link for the QR code. */
async function receive(req, res, next) {
  const [, id, ext] = /^\/__ar\/([a-f0-9]{16})\.(glb|usdz|json)/.exec(req.url) || [];
  // The header keeps other web pages from posting here: a browser would ask first, and be refused
  if (!id || req.method !== 'POST' || req.headers['x-ar'] !== '1') return next();
  try {
    const host = address();
    if (!host) throw new Error('Connect this computer to Wi-Fi or a network first.');
    const data = await read(req);
    const model = models.get(id) || {};
    model[ext] = data;
    models.set(id, model);
    for (const old of [...models.keys()].slice(0, -KEEP)) models.delete(old);
    const port = await share();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ url: `http://${host}:${port}/ar.html?i=/${id}.json` }));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: err.message }));
  }
}

export default function arServer() {
  return {
    name: 'ar-share',
    configureServer: (server) => void server.middlewares.use(receive),
    configurePreviewServer: (server) => void server.middlewares.use(receive),
  };
}
