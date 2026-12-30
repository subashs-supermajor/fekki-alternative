/**
 * Puts an exported product where a phone can reach it and returns the link for the QR code.
 * On your own computer the dev server shares it over Wi-Fi; on Vercel it goes into Vercel Blob.
 */
import { linkName as fileName } from './names.js';

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

const TYPES = { glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip', json: 'application/json' };

/** The chosen colours, which get their own files and link. */
const variantOf = (product) =>
  [[product.colour, product.colours], [product.frame, product.frames]]
    .filter(([chosen, all]) => chosen && chosen !== Object.keys(all || {})[0]) // the first one is the model as it is
    .map(([chosen]) => fileName(chosen))
    .join('-');

/** Returns null when there is no local share server, which is the case on a deployed site. */
async function overWifi(product, files, info) {
  const id = newId();
  const playId = newId();
  const link = { 'x-ar': '1', 'x-name': fileName(product.name), 'x-variant': variantOf(product) };
  const send = async (ext, body, name = id) => {
    const res = await fetch(`/__ar/${name}.${ext}`, { method: 'POST', headers: link, body });
    const answer = await res.json().catch(() => null);
    if (answer?.url) return answer.url;
    if (answer?.error) throw new Error(answer.error);
    return null;
  };
  if (!(await send('glb', files.glb))) return null;
  if (files.usdz) await send('usdz', files.usdz);
  if (files.usdzSteps) await send('usdz', files.usdzSteps, playId);
  return send('json', JSON.stringify({ ...info, glb: `/${id}.glb`, usdz: files.usdz ? `/${id}.usdz` : '', usdzSteps: files.usdzSteps ? `/${playId}.usdz` : '' }));
}

async function overBlob(product, files, info) {
  const state = await fetch('/api/ar').then((r) => r.json()).catch(() => null);
  if (!state?.ready) return null;
  const variant = variantOf(product);
  const spot = await fetch(`/api/ar?${new URLSearchParams({ folder: fileName(product.name), variant })}`).then((r) => r.json());
  if (!spot.folder) throw new Error(spot.error || 'Could not reach Vercel Blob.');
  const stem = variant ? `${spot.folder}-${variant}` : spot.folder;
  const { uploadPresigned } = await import('@vercel/blob/client');
  const put = async (ext, data, name = stem) => {
    const body = new Blob([data], { type: TYPES[ext] });
    const result = await uploadPresigned(`ar/${spot.folder}/${name}.${ext}`, body, {
      access: 'public',
      handleUploadUrl: '/api/ar',
      contentType: TYPES[ext],
      multipart: body.size > 8 * 1024 * 1024,
    });
    return result.url;
  };
  const glb = await put('glb', files.glb);
  const usdz = files.usdz ? await put('usdz', files.usdz) : '';
  const usdzSteps = files.usdzSteps ? await put('usdz', files.usdzSteps, `${stem}-assembly`) : '';
  await put('json', JSON.stringify({ ...info, glb, usdz, usdzSteps }));
  // The short link: <site>/<model name>, which opens ar.html (see vercel.json)
  return `${location.origin}/${spot.folder}${variant ? `?v=${variant}` : ''}`;
}

export async function shareForPhone(product, files) {
  const info = { name: product.name, steps: files.steps, intro: files.intro, seconds: files.seconds };
  const url = (await overWifi(product, files, info)) || (await overBlob(product, files, info));
  if (url) return url;
  // The built-in products can still be rebuilt on the phone itself
  if (!product.imported) {
    const query = new URLSearchParams({ ar: product.id });
    if (product.colour) query.set('colour', product.colour);
    if (product.frame) query.set('frame', product.frame);
    return `${location.origin}${location.pathname}?${query}`;
  }
  throw new Error('To open imported models on a phone, connect a Vercel Blob store to this project.');
}
