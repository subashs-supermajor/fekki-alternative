/**
 * Uploads a model once and remembers its phone link, so the QR code appears again at once.
 * An upload carries on even if the AR tab is closed before it finishes.
 */
import { saveShare } from './importedProducts.js';
import { shareForPhone } from './arShare.js';

const VERSION = 'p1'; // change it when the exported files change, so that models are uploaded again
const LINKS = 'share_links'; // links of the built-in products, which have no saved record of their own
const jobs = new Map(); // uploads in progress

/** Only Vercel Blob links last: a Wi-Fi link ends with the dev server. */
export const isStored = (url) => url.startsWith('https:') && /^\/[\w-]+$/.test(new URL(url).pathname);

const links = () => JSON.parse(localStorage.getItem(LINKS) || '{}');

/** A saved link is used for as long as it opens. Only a clear "not there" makes a new one. */
async function stillThere(url) {
  const { origin, pathname, search, searchParams } = new URL(url);
  if (search.startsWith('?ar=')) return false;
  const find = new URLSearchParams({ find: pathname.slice(1), v: searchParams.get('v') || '' });
  if (origin === location.origin) {
    const res = await fetch(`/api/ar?${find}`, { cache: 'no-store' }).catch(() => null);
    return res?.status !== 404;
  }
  // A Wi-Fi link lasts as long as the dev server that holds the model
  if (url.startsWith('https:')) return false;
  const res = await fetch(`${origin}/api/ar?${find}`, { cache: 'no-store' }).catch(() => null);
  return !!res?.ok;
}

/** The product as files for a phone, with those of its other colours. */
async function exportAll(product, onExport) {
  const files = await onExport(product);
  if (!product.variants) return files;
  const variants = [];
  for (const [i, v] of product.variants.entries()) {
    variants.push({ name: v.name, swatch: v.swatch, files: i ? await onExport(v.product) : files });
  }
  return { ...files, variants };
}

export function phoneLink(product, onExport) {
  // An imported model's colours are all on one page, so they share one link
  const key = [VERSION, product.name, ...(product.imported ? [] : [product.colour || '', product.frame || ''])].join('|');
  const id = `${product.id}|${key}`;
  if (!jobs.has(id)) {
    const make = async () => {
      const saved = product.imported ? product.shares?.[key] : links()[id];
      if (saved && (await stillThere(saved))) return saved;
      const url = await shareForPhone(product, await exportAll(product, onExport));
      if (product.imported) {
        product.shares = { ...product.shares, [key]: url };
        await saveShare(product.id, key, url).catch((err) => console.warn('Link not saved:', err));
      } else localStorage.setItem(LINKS, JSON.stringify({ ...links(), [id]: url }));
      return url;
    };
    jobs.set(id, make().finally(() => jobs.delete(id)));
  }
  return jobs.get(id);
}
