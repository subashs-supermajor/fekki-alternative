/**
 * Uploads a model once and remembers its phone link, so the QR code appears again at once.
 * An upload carries on even if the AR tab is closed before it finishes.
 */
import { saveShare } from './importedProducts.js';
import { shareForPhone } from './arShare.js';

const VERSION = 4; // raise it when the exported files change, so that models are uploaded again
const jobs = new Map(); // uploads in progress

/** Only Vercel Blob links last: a Wi-Fi link ends with the dev server. */
export const isStored = (url) => url.startsWith('https:') && /^\/[\w-]+$/.test(new URL(url).pathname);

/** Vercel removes a shared model after a while, so a saved link is checked before it is shown. */
async function stillThere(url) {
  if (!url.startsWith(location.origin)) return false;
  const { pathname, searchParams } = new URL(url);
  const find = new URLSearchParams({ find: pathname.slice(1), v: searchParams.get('v') || '' });
  const res = await fetch(`/api/ar?${find}`, { cache: 'no-store' }).catch(() => null);
  return !!res?.ok;
}

export function phoneLink(product, onExport) {
  const key = [VERSION, product.name, product.colour || '', product.frame || ''].join('|');
  const id = `${product.id}|${key}`;
  if (!jobs.has(id)) {
    const make = async () => {
      const saved = product.shares?.[key];
      if (saved && (await stillThere(saved))) return saved;
      const url = await shareForPhone(product, await onExport(product));
      if (product.imported && isStored(url)) {
        product.shares = { ...product.shares, [key]: url };
        await saveShare(product.id, key, url).catch((err) => console.warn('Link not saved:', err));
      }
      return url;
    };
    jobs.set(id, make().finally(() => jobs.delete(id)));
  }
  return jobs.get(id);
}
