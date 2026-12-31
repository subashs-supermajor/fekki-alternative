/**
 * Assembly steps. An imported product is assembled only from the steps file given with it
 * (Excel, CSV or PDF). The built-in products are assembled part by part.
 */
import { unzipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js';
import { fromWriting } from './guideText.js';
import { fromNumbered } from './guideLayout.js';

export const MAX_STEPS = 200;
const MAX_BYTES = 10 * 1024 * 1024;
// Scans are large, and are made smaller before they are sent to the AI
const MAX_SCAN_BYTES = 40 * 1024 * 1024;

/** The steps of a product. An empty list means it has no Assemble button. */
export function stepsOf(product) {
  if (!product) return [];
  if (!product.imported) return product.parts.map((p) => ({ text: p.t, detail: p.d, parts: [p.id] }));
  const known = new Set(product.parts.map((p) => p.id));
  return (product.guide?.steps || []).map((s) => ({
    text: s.text,
    parts: s.parts.filter((id) => known.has(id)), // fitted for the first time
    move: (s.move || []).filter((id) => known.has(id)), // already fitted, and moved together
    aside: !!s.aside, // put together beside the model
  }));
}

/* ---------- Matching the names in the file to the parts of the model ---------- */

// Capitals, spaces and punctuation do not matter: "Armrest L" finds "armrest_l"
const plain = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}*]+/gu, '');

function matching(name, parts) {
  const wanted = plain(name);
  if (!wanted.replace(/\*/g, '')) return [];
  const test = new RegExp(`^${wanted.split('*').join('.*')}$`);
  return parts.filter((p) => [p.t, p.code, p.id].some((value) => test.test(plain(value))));
}

/** Which parts each row moves. A part belongs to the first step that names it. */
export function resolveSteps(rows, parts) {
  const taken = new Set();
  return rows.map((row) => {
    const found = [];
    const unmatched = [];
    for (const name of row.names) {
      const hits = matching(name, parts);
      if (hits.length) found.push(...hits.map((p) => p.id));
      else unmatched.push(name);
    }
    const ids = [...new Set([...found, ...row.picked])].filter((id) => !row.dropped.includes(id) && !taken.has(id));
    const move = (row.move || []).filter((id) => taken.has(id));
    ids.forEach((id) => taken.add(id));
    return { text: row.text, ids, move, aside: !!row.aside, unmatched };
  });
}

/* ---------- Reading the file ---------- */

const namesIn = (cell) => String(cell || '').split(/[;,\n|]+/).map((n) => n.trim()).filter(Boolean);
const makeRow = (text, names) => ({ text: text || `Fit ${names.join(', ')}`, names, picked: [], dropped: [] });

const IS_TEXT = /^(instructions?|description|action|assembly (step|instruction)s?)$/i;
const IS_PARTS = /^(parts?|part ?names?|components?)$/i;

/** A table with a heading row that has an Instruction column and a Parts column. */
function fromTable(table) {
  const head = table.slice(0, 15).findIndex((r) => r.some((c) => IS_TEXT.test(c.trim())) && r.some((c) => IS_PARTS.test(c.trim())));
  if (head < 0) return [];
  const textAt = table[head].findIndex((c) => IS_TEXT.test(c.trim()));
  const partsAt = table[head].findIndex((c) => IS_PARTS.test(c.trim()));
  return table
    .slice(head + 1)
    .map((r) => [String(r[textAt] || '').trim(), namesIn(r[partsAt])])
    .filter(([text, names]) => text || names.length)
    .map(([text, names]) => makeRow(text, names));
}

function decode(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer); // Excel's older "CSV" saving
  }
}

export function parseCsv(text) {
  const source = text.replace(/^\uFEFF/, '');
  const firstLine = source.slice(0, source.search(/\r|\n|$/));
  const delimiter = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const table = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (source[i + 1] === '"') cell += source[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++;
      table.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) table.push([...row, cell]);
  return table;
}

/** The first sheet of an .xlsx file, which is a zip of XML files. */
function readSheet(buffer) {
  const files = unzipSync(new Uint8Array(buffer));
  const xml = (path) => files[path] && new DOMParser().parseFromString(strFromU8(files[path]), 'application/xml');
  const all = (node, tag) => Array.from(node.getElementsByTagNameNS('*', tag));
  const textOf = (node) => all(node, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');

  let path = 'xl/worksheets/sheet1.xml';
  const sheet = xml('xl/workbook.xml') && all(xml('xl/workbook.xml'), 'sheet')[0];
  const rels = xml('xl/_rels/workbook.xml.rels');
  if (sheet && rels) {
    const id = Array.from(sheet.attributes).find((a) => a.localName === 'id')?.value;
    const target = all(rels, 'Relationship').find((r) => r.getAttribute('Id') === id)?.getAttribute('Target');
    if (target) path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  }
  const doc = xml(path);
  if (!doc) throw new Error('No sheet was found in this Excel file.');
  const strings = xml('xl/sharedStrings.xml');
  const shared = strings ? all(strings, 'si').map(textOf) : [];

  return all(doc, 'row').map((row) => {
    const cells = [];
    all(row, 'c').forEach((c, i) => {
      const letters = (c.getAttribute('r') || '').match(/^[A-Z]+/)?.[0];
      const at = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : i;
      const value = all(c, 'v')[0]?.textContent || '';
      const type = c.getAttribute('t');
      cells[at] = type === 's' ? shared[Number(value)] || '' : type === 'inlineStr' ? textOf(c) : value;
    });
    return Array.from(cells, (value) => value || '');
  });
}

/** The words of a PDF, gathered into lines from the top of each page to the bottom. */
export async function openPdf(buffer) {
  // Loaded only when a PDF is chosen, so that it does not slow the rest of the app down
  const module = await import('pdfjs-dist/legacy/build/pdf.js');
  const pdfjs = module.default || module;
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.js?url')).default;
  return pdfjs.getDocument({ data: new Uint8Array(buffer.slice(0)), isEvalSupported: false }).promise;
}

async function pdfLines(buffer) {
  const doc = await openPdf(buffer);
  const lines = [];
  for (let n = 1; n <= Math.min(doc.numPages, 40); n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    const words = items.filter((w) => w.str.trim()).map((w) => ({ text: w.str.trim(), x: w.transform[4], y: w.transform[5], h: w.height || 10 }));
    words.sort((a, b) => b.y - a.y || a.x - b.x);
    let line = null;
    for (const word of words) {
      if (!line || line.page !== n || Math.abs(line.y - word.y) > 3) lines.push((line = { page: n, y: word.y, h: word.h, words: [] }));
      line.words.push(word);
    }
  }
  await doc.destroy();
  lines.forEach((l) => {
    l.words.sort((a, b) => a.x - b.x);
    l.text = l.words.map((w) => w.text).join(' ');
  });
  return lines;
}

/** Written as "Step 1: ..." followed by "Parts: ...". */
function fromSentences(lines) {
  const rows = [];
  let step = null;
  let inParts = false;
  for (const { text } of lines) {
    const start = text.match(/^step\s*\d+\s*[:.)-]\s*(.*)$/i);
    const parts = text.match(/(?:^|\|\s*)parts?\s*:\s*(.*)$/i);
    if (start) {
      step = { text: '', names: '' };
      rows.push(step);
      inParts = false;
    }
    if (!step) continue;
    if (parts) {
      step.names = parts[1];
      inParts = true;
      if (start) step.text = start[1].slice(0, start[1].search(/\|?\s*parts?\s*:/i)).trim();
    } else if (start) step.text = start[1];
    else if (inParts && /[;,]$/.test(step.names)) step.names += ` ${text}`;
    else if (!inParts && !/^page\s*\d+/i.test(text)) step.text += ` ${text}`;
  }
  return rows.some((r) => r.names) ? rows.map((r) => makeRow(r.text.trim(), namesIn(r.names))) : [];
}

/** Laid out as a table with the headings Step, Instruction and Parts. */
function fromColumns(lines) {
  const rows = [];
  let columns = null;
  let row = null;
  let last = null;
  for (const line of lines) {
    const textHead = line.words.find((w) => IS_TEXT.test(w.text));
    const partsHead = line.words.find((w) => IS_PARTS.test(w.text));
    if (textHead && partsHead) {
      columns = { text: textHead.x - 4, parts: partsHead.x - 4 };
      row = null;
      continue;
    }
    if (!columns) continue;
    const cell = (from, to) => line.words.filter((w) => w.x >= from && w.x < to).map((w) => w.text).join(' ');
    const number = cell(-Infinity, columns.text);
    const text = cell(columns.text, columns.parts);
    const names = cell(columns.parts, Infinity);
    if (/^(step\s*)?\d+[.)]?$/i.test(number)) rows.push((row = { text, names }));
    // A wrapped cell carries on just below. Anything further down is a note or a page footer
    else if (row && !number && last.page === line.page && last.y - line.y < line.h * 2.5) {
      row.text += ` ${text}`;
      row.names += ` ${names}`;
    } else continue;
    last = line;
  }
  return rows.filter((r) => r.text.trim() || r.names.trim()).map((r) => makeRow(r.text.trim(), namesIn(r.names)));
}

/** The paragraphs of a Word (.docx) file. */
export function docxLines(buffer) {
  const xml = unzipSync(new Uint8Array(buffer))['word/document.xml'];
  if (!xml) throw new Error('No text was found in this Word file.');
  const doc = new DOMParser().parseFromString(strFromU8(xml), 'application/xml');
  return Array.from(doc.getElementsByTagNameNS('*', 'p'), (p) => {
    const text = Array.from(p.getElementsByTagNameNS('*', 't'), (t) => t.textContent).join('').trim();
    // Word keeps its list numbers apart from the words, so they are put back as bullets
    return text && p.getElementsByTagNameNS('*', 'numPr').length ? `- ${text}` : text;
  }).filter(Boolean);
}

export const PICTURES = ['png', 'jpg', 'jpeg', 'webp'];
export const ACCEPTS = ['xlsx', 'csv', 'pdf', 'docx', 'txt', ...PICTURES];

export const extensionOf = (file) => file.name.toLowerCase().split('.').pop();

/**
 * Reads the writing in a steps file into rows of { text, names, picked, dropped }.
 * No rows means there was nothing to read as writing, such as in a drawing.
 */
export async function readGuide(file, parts) {
  const type = extensionOf(file);
  if (!ACCEPTS.includes(type)) {
    throw new Error(type === 'xls' || type === 'doc' ? `Old .${type} files cannot be read. Save it as .${type}x or PDF.` : 'Choose an Excel, CSV, PDF, Word, text or picture file.');
  }
  const scan = type === 'pdf' || PICTURES.includes(type);
  if (file.size > (scan ? MAX_SCAN_BYTES : MAX_BYTES)) throw new Error(`The steps file must be smaller than ${scan ? 40 : 10} MB.`);
  if (PICTURES.includes(type)) return [];
  const buffer = await file.arrayBuffer();
  let rows;
  try {
    let lines;
    if (type === 'pdf') {
      const found = await pdfLines(buffer);
      rows = fromNumbered(found, parts);
      if (!rows.length) rows = fromSentences(found);
      if (!rows.length) rows = fromColumns(found);
      lines = found.map((l) => l.text);
    } else if (type === 'docx') {
      lines = docxLines(buffer);
    } else if (type === 'txt') {
      lines = decode(buffer).split(/\r?\n/).filter((l) => l.trim());
    } else {
      const table = type === 'csv' ? parseCsv(decode(buffer)) : readSheet(buffer);
      rows = fromTable(table);
      lines = table.map((r) => r.join(' ').trim()).filter(Boolean);
    }
    if (!rows?.length) rows = fromWriting(lines, parts);
  } catch (err) {
    throw new Error(`This file could not be read (${err?.message || 'unknown error'}).`);
  }
  if (rows.length > MAX_STEPS) throw new Error(`A steps file can have at most ${MAX_STEPS} steps.`);
  return rows;
}

/** A CSV to start from, with one step for each part of the model. */
export function templateCsv(parts) {
  const quote = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = parts.map((p, i) => [i + 1, quote(`Fit the ${p.t}`), quote(p.t)].join(','));
  return `\uFEFFStep,Instruction,Parts\r\n${lines.join('\r\n')}\r\n`;
}
