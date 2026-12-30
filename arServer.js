/**
 * Lets a phone open a model in AR. The browser on this computer exports the open product and
 * sends the file here; a second, very small server then hands it to phones on the same Wi-Fi.
 *
 * Only that second server is reachable from the network, it starts the first time AR is used,
 * and it serves nothing but the exported models, each under a random name. The app and its
 * source stay on localhost.
 */
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';

const PORT = 5180;
const KEEP = 12; // models held in memory
const LIMIT = 250 * 1024 * 1024;
const TYPES = { glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip' };

const models = new Map(); // id -> { name, glb, usdz }
let sharing = null;

/** This computer's address on the local network, skipping virtual adapters. */
function address() {
  const found = Object.entries(networkInterfaces())
    .filter(([name]) => !/virtual|vethernet|vmware|wsl|loopback|bluetooth/i.test(name))
    .flatMap(([, list]) => list)
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'));
  return (found.find((a) => a.address.startsWith('192.168.')) || found[0])?.address;
}

const clean = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The page a phone sees after scanning the code. */
const page = (id, { name, usdz }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${clean(name)} in AR</title>
<script type="module" src="https://ajax.googleapis.com/ajax/libs/model-viewer/4.0.0/model-viewer.min.js"></script>
<style>body{margin:0;font:16px system-ui,sans-serif;background:#efeeea;color:#151210}
model-viewer{width:100vw;height:100dvh;--poster-color:transparent}
h1{position:fixed;top:12px;left:16px;margin:0;font-size:20px}
button,p{position:fixed;left:50%;transform:translateX(-50%);bottom:24px}
button{padding:14px 24px;border:0;border-radius:30px;background:#151210;color:#fff;font:600 16px system-ui}
p{bottom:84px;width:min(90vw,420px);margin:0;text-align:center;font-size:14px;color:#6b6560}</style></head>
<body><h1>${clean(name)}</h1>
<model-viewer src="/${id}.glb"${usdz ? ` ios-src="/${id}.usdz"` : ''} ar ar-modes="webxr scene-viewer quick-look"
 camera-controls auto-rotate shadow-intensity="1" alt="${clean(name)}">
<button slot="ar-button">View in your room</button></model-viewer>
<p id="note" hidden>This phone can't start AR over a plain Wi-Fi link (Android needs https), but you can turn the model here.</p>
<script type="module">
const v = document.querySelector('model-viewer');
v.addEventListener('load', () => setTimeout(() => { note.hidden = v.canActivateAR; }, 500));
</script></body></html>`;

function share() {
  sharing ||= new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const [, id, ext] = /^\/([a-f0-9]{16})(?:\.(glb|usdz))?$/.exec(req.url.split('?')[0]) || [];
      const model = models.get(id);
      const body = model && (ext ? model[ext] : page(id, model));
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
      if (!body) return res.writeHead(404).end('Not found. Show the QR code again on the computer.');
      res.writeHead(200, {
        'Content-Type': ext ? TYPES[ext] : 'text/html; charset=utf-8',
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

/** POST /__ar/<id>.glb (or .usdz) stores a model and answers with the link for the QR code. */
async function receive(req, res, next) {
  const [, id, ext] = /^\/__ar\/([a-f0-9]{16})\.(glb|usdz)/.exec(req.url) || [];
  // The header keeps other web pages from posting here: a browser would ask first, and be refused
  if (!id || req.method !== 'POST' || req.headers['x-ar'] !== '1') return next();
  try {
    const host = address();
    if (!host) throw new Error('Connect this computer to Wi-Fi or a network first.');
    const data = await read(req);
    const model = models.get(id) || { name: decodeURIComponent(req.headers['x-name'] || 'Model') };
    model[ext] = data;
    models.set(id, model);
    for (const old of [...models.keys()].slice(0, -KEEP)) models.delete(old);
    const port = await share();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ url: `http://${host}:${port}/${id}` }));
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
