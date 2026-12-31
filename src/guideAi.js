/** Sends drawings, scans and unusual files to the AI reader (api/guide.js). */
import { docxLines, extensionOf, openPdf, PICTURES } from './guide.js';

// A Vercel function accepts 4.5 MB, so what is sent is kept below that
const BUDGET = 3_800_000;

export async function aiStatus() {
  try {
    const res = await fetch('/api/guide');
    const answer = await res.json();
    return { ready: !!answer.ready, code: !!answer.code };
  } catch {
    return { ready: false, code: false };
  }
}

const base64 = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

const load = (src) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('This picture could not be opened.'));
  image.src = src;
});

function canvas(width, height) {
  const el = Object.assign(document.createElement('canvas'), { width: Math.round(width), height: Math.round(height) });
  const ink = el.getContext('2d');
  ink.fillStyle = '#fff';
  ink.fillRect(0, 0, el.width, el.height);
  return [el, ink];
}

const jpeg = (el, quality = 0.82) => el.toDataURL('image/jpeg', quality).split(',')[1];

/** One picture showing every part with its number and name, so that drawings can be matched to parts. */
async function partSheet(parts, pictures) {
  const columns = Math.ceil(Math.sqrt(parts.length));
  const cell = Math.max(110, Math.min(220, Math.floor(1560 / columns)));
  const [el, ink] = canvas(columns * cell, Math.ceil(parts.length / columns) * cell);
  ink.font = '13px sans-serif';
  for (let i = 0; i < parts.length; i++) {
    const x = (i % columns) * cell;
    const y = Math.floor(i / columns) * cell;
    if (pictures[parts[i].id]) {
      const image = await load(pictures[parts[i].id]);
      const fit = Math.min((cell - 8) / image.width, (cell - 24) / image.height);
      ink.drawImage(image, x + (cell - image.width * fit) / 2, y + 2, image.width * fit, image.height * fit);
    }
    ink.fillStyle = '#000';
    ink.fillText(`${i + 1}. ${parts[i].t}`.slice(0, 26), x + 4, y + cell - 8, cell - 8);
    ink.strokeStyle = '#ccc';
    ink.strokeRect(x, y, cell, cell);
  }
  return jpeg(el);
}

async function pagePictures(buffer) {
  const doc = await openPdf(buffer);
  const count = Math.min(doc.numPages, 24);
  let pages = [];
  for (let width = 1300; width >= 700; width -= 200) {
    pages = [];
    for (let n = 1; n <= count; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      const [el, ink] = canvas(viewport.width, viewport.height);
      await page.render({ canvasContext: ink, viewport }).promise;
      pages.push(jpeg(el, 0.75));
    }
    if (pages.join('').length < BUDGET - 500_000) break;
  }
  await doc.destroy();
  return pages;
}

async function documentOf(file) {
  const type = extensionOf(file);
  if (PICTURES.includes(type)) {
    const url = URL.createObjectURL(file);
    try {
      const image = await load(url);
      const fit = Math.min(1, 1800 / Math.max(image.width, image.height));
      const [el, ink] = canvas(image.width * fit, image.height * fit);
      ink.drawImage(image, 0, 0, el.width, el.height);
      return { pages: [jpeg(el)] };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (type === 'pdf') {
    const buffer = await file.arrayBuffer();
    return buffer.byteLength * 1.34 < BUDGET - 500_000 ? { pdf: base64(buffer) } : { pages: await pagePictures(buffer) };
  }
  if (type === 'txt') return { text: (await file.text()).slice(0, 100_000) };
  if (type === 'docx') {
    return { text: docxLines(await file.arrayBuffer()).join('\n').slice(0, 100_000) };
  }
  throw new Error('The AI reader takes PDF, Word, text and picture files.');
}

/** Rows of steps in the same shape as the other readers give. */
export async function readWithAi(file, parts, pictures, code) {
  const body = JSON.stringify({ ...(await documentOf(file)), names: parts.map((p) => p.t), sheet: await partSheet(parts, pictures) });
  if (body.length > 4_400_000) throw new Error('This file is too large for AI reading. Split it, or save it with fewer pages.');
  const res = await fetch('/api/guide', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-guide-code': code || '' }, body });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(answer.error || `AI reading failed (${res.status}). It may have taken too long.`);
  const rows = answer.steps.map((s) => ({
    text: s.instruction,
    names: [],
    picked: s.parts.map((n) => parts[n - 1]?.id).filter(Boolean),
    dropped: [],
  }));
  if (!rows.some((r) => r.picked.length)) throw new Error(`The AI could not match any step to a part.${answer.note ? ` ${answer.note}` : ''}`);
  return rows;
}
