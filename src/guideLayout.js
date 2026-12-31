/**
 * Reads a PDF laid out as numbered steps: a title ending in the model's name for the part, the
 * step number on its own line, then the instruction. Names of groups in the model (a caster made
 * of a fork and two wheels) put the whole group in place in one step.
 */

const plain = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const NOTE = /may\s+come\s+fitted/gi;
const tidy = (text) => text.replace(NOTE, ' ').replace(/\s+/g, ' ').trim();

/** "Left armrest" and "armrest_l" are the same thing, as are "Caster 1" and "caster_01". */
const meaning = (text) =>
  String(text || '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+|(?<=\p{L})(?=\p{N})/u)
    .filter(Boolean)
    .map((w) => (w === 'left' ? 'l' : w === 'right' ? 'r' : /^\d+$/.test(w) ? String(Number(w)) : w))
    .sort()
    .join(' ');

/**
 * For each mesh, in the order the parts are listed: the name of the model's object it belongs to,
 * and of the groups that object sits in. A mesh with two materials is two meshes of one object.
 */
export function nodeNames(gltf) {
  const isObject = (o) => gltf.parser?.associations?.get(o)?.nodes !== undefined;
  const names = [];
  gltf.scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    let object = mesh;
    while (object !== gltf.scene && !isObject(object)) object = object.parent;
    if (object === gltf.scene) object = mesh;
    const groups = [];
    for (let up = object.parent; up && up !== gltf.scene; up = up.parent) if (up.name) groups.push(up.name);
    names.push({ own: object.name, groups });
  });
  return names;
}

// The first word of a line may be the small print of a name, so the largest print counts
const size = (line) => Math.max(...(line.words ? line.words.map((w) => w.h) : [line.h]));

/** Rows of steps, or none if the PDF is not laid out this way. `lines` are { text, page, h }. */
export function fromNumbered(lines, parts) {
  // A number that ends a page is the page number
  const body = lines.filter((l, i) => !(/^\d+$/.test(l.text) && lines[i + 1]?.page !== l.page));
  const numbers = [];
  body.forEach((line, i) => {
    if (tidy(line.text) === String(numbers.length + 1) && i > 0) numbers.push(i);
  });
  if (numbers.length < 3) return [];

  const find = (key) => {
    const own = parts.filter((p) => plain(p.own) === key || plain(p.t) === key);
    return own.length ? own : parts.filter((p) => (p.groups || []).some((g) => plain(g) === key));
  };

  const steps = numbers.map((at, n) => {
    const title = body[at - 1];
    const words = tidy(title.text).split(' ');
    let named = [];
    let used = 0;
    for (let k = Math.min(6, words.length); k > 0 && !named.length; k--) {
      named = find(plain(words.slice(-k).join('')));
      if (named.length) used = k;
    }
    const heading = words.slice(0, words.length - used).join(' ');
    const end = n + 1 < numbers.length ? numbers[n + 1] - 1 : body.length;
    const about = [];
    // The instruction stops at the next heading, which is set larger, or at the end of the page
    for (let i = at + 1; i < end && body[i].page === body[at].page && size(body[i]) <= size(title) + 0.5; i++) {
      about.push(tidy(body[i].text));
    }
    const text = [heading.replace(/[.:]$/, ''), about.join(' ').trim()].filter(Boolean).join('. ');
    return { heading, text, set: new Set(named.map((p) => p.id)), aside: false };
  });
  if (steps.filter((s) => s.set.size).length < steps.length * 0.8) return [];

  /* ---------- Which steps move something already put together ---------- */

  const seen = new Set();
  const groupSteps = [];
  steps.forEach((s, i) => {
    if ([...s.set].some((id) => seen.has(id)) && s.set.size < parts.length) {
      // What the step fits: the model's name at the end of its title
      const words = tidy(body[numbers[i] - 1].text).split(' ');
      s.group = meaning(words.slice(s.heading ? s.heading.split(' ').length : 0).join(' '));
      groupSteps.push(i);
    }
    s.set.forEach((id) => seen.add(id));
  });
  const groupAt = (key) => groupSteps.find((i) => steps[i].group === key);

  // "Fit the headrest to the backrest" while the backrest is still to be fitted: they go on together
  const into = new Map();
  for (const i of groupSteps) {
    const said = ` ${steps[i].heading.toLowerCase()} `;
    const later = groupSteps.filter((j) => j > i && said.includes(` ${steps[j].group} `));
    if (!later.length) continue;
    into.set(i, later[later.length - 1]);
    steps[later[later.length - 1]].set = new Set([...steps[later[later.length - 1]].set, ...steps[i].set]);
  }
  // "Headrest: short screw 1" after the headrest has gone onto the backrest moves with the backrest
  steps.forEach((s, i) => {
    const colon = s.heading.indexOf(':');
    if (colon < 0 || s.group) return;
    let j = groupAt(meaning(s.heading.slice(0, colon)));
    if (j === undefined || j > i) return;
    while (into.has(j)) {
      j = into.get(j);
      if (j > i) s.set.forEach((id) => steps[j].set.add(id));
    }
  });
  // Until its group is fitted, a piece is put together beside the model
  steps.forEach((s, i) => {
    s.aside = groupSteps.some((j) => j > i && [...s.set].some((id) => steps[j].set.has(id)));
  });

  const fitted = new Set();
  return steps.map((s) => {
    const ids = [...s.set];
    const row = {
      text: s.text,
      names: [],
      picked: ids.filter((id) => !fitted.has(id)),
      move: ids.filter((id) => fitted.has(id)),
      aside: s.aside,
      dropped: [],
    };
    ids.forEach((id) => fitted.add(id));
    return row;
  });
}
