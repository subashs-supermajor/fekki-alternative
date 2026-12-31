/**
 * Reads steps written in ordinary sentences, with no "Parts:" line or table:
 * each step is scanned for the names of the model's parts.
 */

const SAME = { l: 'left', r: 'right', lh: 'left', rh: 'right', castor: 'caster' };
const SIDES = new Set(['left', 'right', 'front', 'rear', 'back']);
const NUMBERS = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };

function words(text) {
  return String(text || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+|(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/u)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .map((w) => SAME[w] || w);
}

/** Where all the words of a name stand close together, or null. */
function find(said, name) {
  const spots = [];
  for (let at = 0; at < said.length; at++) {
    if (said[at] !== name[0]) continue;
    const used = [at];
    for (const word of name.slice(1)) {
      let best = -1;
      for (let i = Math.max(0, at - 4); i < Math.min(said.length, at + 5); i++) {
        if (said[i] === word && !used.includes(i) && (best < 0 || Math.abs(i - at) < Math.abs(best - at))) best = i;
      }
      if (best < 0) break;
      used.push(best);
    }
    // "left and right armrests" sets a side further from its part than other words stand
    const reach = name.some((w) => SIDES.has(w)) ? name.length + 1 : name.length;
    if (used.length === name.length && Math.max(...used) - Math.min(...used) <= reach) spots.push(used);
  }
  return spots;
}

/** The ids of the parts a sentence speaks of. */
export function partsIn(text, parts) {
  const known = new Set(parts.flatMap((p) => words(p.t)));
  const said = words(text);
  // "arm rest" is how some people write "armrest"
  for (let i = 0; i < said.length - 1; i++) if (known.has(said[i] + said[i + 1])) said.splice(i, 2, said[i] + said[i + 1]);
  const hits = [];
  for (const part of parts) {
    const all = words(part.t);
    const name = all.filter((w) => !/^\d+$/.test(w));
    const number = all.find((w) => /^\d+$/.test(w));
    if (!name.length) continue;
    let spots = find(said, name);
    // "the armrests" or "both casters" means every side and every number of them
    const stem = name.filter((w) => !SIDES.has(w));
    if (!spots.length && stem.length && stem.length < name.length) {
      spots = find(said, stem).filter((s) => !s.some((i) => SIDES.has(said[i - 1])));
    }
    if (number) {
      spots = spots.filter((s) => {
        const next = said[Math.max(...s) + 1];
        const given = NUMBERS[next] || next;
        return !/^\d+$/.test(given || '') || Number(given) === Number(number);
      });
    }
    if (spots.length) hits.push({ id: part.id, spots });
  }
  // "gas lift cover" is not also a mention of the "gas lift"
  const covered = (spot, id) => hits.some((h) => h.id !== id && h.spots.some((s) => s.length > spot.length && spot.every((i) => s.includes(i))));
  return hits.filter((h) => h.spots.some((s) => !covered(s, h.id))).map((h) => h.id);
}

const MARK = /^\s*(?:step\s*\d+\s*[:.)\-–]?|\d{1,3}\s*[.):\-–](?!\d)|[•▪●*-])\s*/i;

/** Lines of writing into steps. Numbered or bulleted writing keeps its own steps; otherwise each sentence is one. */
export function fromWriting(lines, parts) {
  let steps = [];
  if (lines.filter((l) => MARK.test(l)).length >= 2) {
    for (const line of lines) {
      if (MARK.test(line)) steps.push(line.replace(MARK, ''));
      else if (steps.length && !/^\s*page\s*\d+/i.test(line)) steps[steps.length - 1] += ` ${line.trim()}`;
    }
  } else {
    // A short line with no full stop before a capital is a heading, not the start of a sentence
    const joined = lines.map((l, i) => (l.length < 45 && !/[.!?;:,]$/.test(l) && /^[A-Z]/.test(lines[i + 1] || '') ? `${l}.` : l)).join(' ');
    steps = joined.split(/(?<=[.!?;])\s+|\b(?:then|next|after that|finally)\b[,:]?/i);
  }
  const numbered = lines.filter((l) => MARK.test(l)).length >= 2;
  const rows = steps
    .map((s) => (s || '').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 3)
    .map((text) => ({ text: text[0].toUpperCase() + text.slice(1), names: [], picked: partsIn(text, parts), dropped: [] }))
    // Without numbering, a sentence that names no part is taken for a title or a note
    .filter((row) => numbered || row.picked.length);
  return rows.some((r) => r.picked.length) ? rows : [];
}
