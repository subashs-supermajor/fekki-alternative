/**
 * Puts an exported product where a phone can reach it and returns the link for the QR code.
 * On your own computer the dev server shares it over Wi-Fi; on Vercel it goes into Vercel Blob.
 */
import { linkName as fileName } from './names.js';

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

const TYPES = { glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip', json: 'application/json' };

/** A built-in product's chosen colour gets its own files and link. Imported colours share one page. */
const variantOf = (product) => {
  const first = Object.keys(product.colours || {})[0]; // the first one is the model as it is
  return product.imported || !product.colour || product.colour === first ? '' : fileName(product.colour);
};

/** The files of each colour, sent with `put`, as the list the phone page offers. */
async function colourList(files, main, put) {
  const list = [];
  for (const [i, v] of (files.variants || []).entries()) {
    const sent = i ? await put(v.files, i) : main;
    list.push({ name: v.name, swatch: `#${v.swatch.toString(16).padStart(6, '0')}`, ...sent });
  }
  return list;
}

/** Returns null when there is no local share server, which is the case on a deployed site. */
async function overWifi(product, files, info) {
  const link = { 'x-ar': '1', 'x-name': fileName(product.name), 'x-variant': variantOf(product) };
  const send = async (ext, body, id) => {
    const res = await fetch(`/__ar/${id}.${ext}`, { method: 'POST', headers: link, body });
    const answer = await res.json().catch(() => null);
    if (answer?.url) return answer.url;
    if (answer?.error) throw new Error(answer.error);
    return null;
  };
  const sendSet = async (set) => {
    const id = newId();
    const playId = newId();
    if (!(await send('glb', set.glb, id))) return null;
    if (set.usdz) await send('usdz', set.usdz, id);
    if (set.usdzSteps) await send('usdz', set.usdzSteps, playId);
    return { glb: `/${id}.glb`, usdz: set.usdz ? `/${id}.usdz` : '', usdzSteps: set.usdzSteps ? `/${playId}.usdz` : '' };
  };
  const main = await sendSet(files);
  if (!main) return null;
  const variants = await colourList(files, main, sendSet);
  return send('json', JSON.stringify({ ...info, ...main, variants }), newId());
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
  const sendSet = async (set, i) => {
    const name = i ? `${stem}-v${i}` : stem;
    return {
      glb: await put('glb', set.glb, name),
      usdz: set.usdz ? await put('usdz', set.usdz, name) : '',
      usdzSteps: set.usdzSteps ? await put('usdz', set.usdzSteps, `${name}-assembly`) : '',
    };
  };
  const main = await sendSet(files, 0);
  const variants = await colourList(files, main, sendSet);
  await put('json', JSON.stringify({ ...info, ...main, variants }));
  // The short link: <site>/<model name>, which opens ar.html (see vercel.json)
  return `${location.origin}/${spot.folder}${variant ? `?v=${variant}` : ''}`;
}

export async function shareForPhone(product, files) {
  const info = { name: product.name, steps: files.steps, focus: files.focus, intro: files.intro, seconds: files.seconds };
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
