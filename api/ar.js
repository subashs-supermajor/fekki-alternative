/**
 * Vercel function that lets the computer upload a model for a phone straight into Vercel Blob.
 * It only signs a short-lived upload link; the file itself does not pass through here,
 * so the 4.5 MB limit of a function does not apply.
 *
 * Needs a public Blob store connected to the project. Connecting one sets BLOB_STORE_ID and
 * BLOB_WEBHOOK_PUBLIC_KEY, and Vercel supplies the function's own sign-in (OIDC).
 */
import { issueSignedToken, list } from '@vercel/blob';
import { handleUploadPresigned } from '@vercel/blob/client';

// ar/<model name>/<model name>.glb, which a phone opens as <site>/<model name>
const FILE = /^ar\/[\w-]+\/[\w-]+\.(glb|usdz|json)$/;
const PART = /^[\w-]+$/;

/** The files are named after their folder, with the colour after it where one was chosen. */
const stemOf = (folder, variant) => (variant ? `${folder}-${variant}` : folder);

/** The model's folder, or a numbered one if these files are already in it. Nothing is overwritten. */
async function freeFolder(folder, variant) {
  for (let n = 1; n <= 50; n++) {
    const next = n === 1 ? folder : `${folder}-${n}`;
    const { blobs } = await list({ prefix: `ar/${next}/${stemOf(next, variant)}.`, limit: 1 });
    if (!blobs.length) return next;
  }
  return `${folder}-${Date.now().toString(36)}`;
}

export default async function handler(req, res) {
  const ready = !!(process.env.BLOB_STORE_ID && process.env.BLOB_WEBHOOK_PUBLIC_KEY);
  if (req.method === 'GET') {
    // ?folder= asks where to upload a model, ?find= where the model of a link is
    const { folder, find, variant, v } = req.query || {};
    const name = find || folder;
    if (!ready || !name) return res.status(200).json({ ready });
    const colour = (find ? v : variant) || '';
    if (!PART.test(name) || (colour && !PART.test(colour))) return res.status(400).json({ error: 'Unexpected file name.' });
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (folder) return res.status(200).json({ ready, folder: await freeFolder(folder, colour) });
      const { blobs } = await list({ prefix: `ar/${find}/${stemOf(find, colour)}.json`, limit: 1 });
      return blobs.length ? res.status(200).json({ url: blobs[0].url }) : res.status(404).json({ error: 'Not shared.' });
    } catch (err) {
      console.error('Blob lookup failed:', err);
      return res.status(500).json({ error: 'Could not reach Vercel Blob.' });
    }
  }
  if (req.method !== 'POST') return res.status(405).end();
  if (!ready) return res.status(503).json({ error: 'Vercel Blob is not connected to this project.' });
  // Other web sites must not use this store
  const origin = req.headers.origin || '';
  if (origin && new URL(origin).host !== req.headers.host) return res.status(403).end();
  try {
    const answer = await handleUploadPresigned({
      body: req.body,
      request: req,
      getSignedToken: async (pathname) => {
        if (!FILE.test(pathname)) throw new Error('Unexpected file name.');
        const limits = {
          allowedContentTypes: ['model/gltf-binary', 'model/vnd.usdz+zip', 'application/json'],
          maximumSizeInBytes: 100 * 1024 * 1024,
          validUntil: Date.now() + 15 * 60 * 1000,
        };
        const token = await issueSignedToken({ pathname, operations: ['put'], ...limits });
        // Kept until removed in the Vercel dashboard, so that a model's link goes on working
        return { token, urlOptions: { ...limits, addRandomSuffix: false, allowOverwrite: false } };
      },
    });
    return res.status(200).json(answer);
  } catch (err) {
    console.error('AR upload refused:', err);
    return res.status(400).json({ error: err.message || 'Upload refused.' });
  }
}
