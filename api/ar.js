/**
 * Vercel Serverless Function for sharing imported GLB models to mobile AR.
 * POST /api/ar?name=...  -> uploads GLB to temporary storage and returns { glbUrl }
 * GET  /api/ar?url=...   -> proxies the GLB with CORS headers for <model-viewer>
 */
export const config = {
  api: {
    bodyParser: false,
  },
};

async function readBody(req, limit = 4.4 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) throw new Error('Model is larger than 4.4 MB Vercel upload limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (req.method === 'GET') {
    const target = req.query?.url;
    if (!target || !/^https:\/\/tmpfiles\.org\/dl\//.test(target)) {
      return res.status(400).json({ error: 'Invalid AR model URL.' });
    }
    try {
      const upstream = await fetch(target);
      if (!upstream.ok) return res.status(404).json({ error: 'AR model expired or not found.' });
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', 'model/gltf-binary');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.status(200).send(buf);
    } catch (err) {
      return res.status(502).json({ error: err.message || 'Could not fetch AR model.' });
    }
  }

  if (req.method === 'POST') {
    try {
      const data = await readBody(req);
      const form = new FormData();
      form.append('file', new Blob([data], { type: 'model/gltf-binary' }), 'model.glb');

      const up = await fetch('https://tmpfiles.org/api/v1/upload', {
        method: 'POST',
        body: form,
      });
      const json = await up.json().catch(() => null);
      const rawUrl = json?.data?.url;
      if (!up.ok || !rawUrl) {
        throw new Error('Temporary AR upload service is unavailable.');
      }
      const glbUrl = rawUrl.replace(/^https?:\/\/tmpfiles\.org\//, 'https://tmpfiles.org/dl/');
      return res.status(200).json({ glbUrl });
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Could not upload AR model.' });
    }
  }

  return res.status(405).end();
}
