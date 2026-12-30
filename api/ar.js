/**
 * Vercel function that lets the computer upload a model for a phone straight into Vercel Blob.
 * It only signs a short-lived upload link; the file itself does not pass through here,
 * so the 4.5 MB limit of a function does not apply.
 *
 * Needs a public Blob store connected to the project. Connecting one sets BLOB_STORE_ID and
 * BLOB_WEBHOOK_PUBLIC_KEY, and Vercel supplies the function's own sign-in (OIDC).
 */
import { issueSignedToken } from '@vercel/blob';
import { handleUploadPresigned } from '@vercel/blob/client';

export default async function handler(req, res) {
  const ready = !!(process.env.BLOB_STORE_ID && process.env.BLOB_WEBHOOK_PUBLIC_KEY);
  if (req.method === 'GET') return res.status(200).json({ ready });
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
        if (!/^ar\/[\w-]+\.(glb|usdz|json)$/.test(pathname)) throw new Error('Unexpected file name.');
        const limits = {
          allowedContentTypes: ['model/gltf-binary', 'model/vnd.usdz+zip', 'application/json'],
          maximumSizeInBytes: 100 * 1024 * 1024,
          validUntil: Date.now() + 15 * 60 * 1000,
        };
        const token = await issueSignedToken({ pathname, operations: ['put'], ...limits });
        // Shared models are removed after a month
        return { token, urlOptions: { ...limits, addRandomSuffix: true, ttlDays: 30 } };
      },
    });
    return res.status(200).json(answer);
  } catch (err) {
    console.error('AR upload refused:', err);
    return res.status(400).json({ error: err.message || 'Upload refused.' });
  }
}
