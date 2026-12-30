/** No two models may share a name. Capitals, spaces, hyphens and underscores do not tell them apart. */
const plain = (name) => name.toLowerCase().replace(/[\s_-]+/g, ' ').trim();

export const isTaken = (name, taken) => taken.some((other) => plain(other) === plain(name));

/** A name as it appears in links and file names: "E bike" becomes "E-bike". */
// Only English letters and numbers: the upload library garbles other scripts in a signed link
export const linkName = (name) =>
  name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'model';

/** What the address of a model's 3D page shows: its name, or its ID where the name would not point to it alone. */
export function addressName(product, all) {
  const name = linkName(product.name);
  const unclear =
    ['login', 'signup', 'import'].includes(name) ||
    all.some((other) => other !== product && (other.id === name || linkName(other.name) === name));
  return unclear ? product.id : name;
}

/** The name itself, or with the first free number after it. */
export function freeName(name, taken) {
  let next = name;
  for (let n = 2; isTaken(next, taken); n++) next = `${name} ${n}`;
  return next;
}
