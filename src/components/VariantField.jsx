import { useEffect, useRef, useState } from 'react';
import { analyzeGltfScene, parseGltfBuffer } from '../importedProducts.js';
import { mainColour } from '../stage/colourZones.js';

const MOST = 8;
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const words = (file) => file.replace(/\.(glb|gltf)$/i, '').split(/[\s_()-]+/).filter(Boolean);

/** "chair_red.glb" beside "chair.glb" is called "Red". */
function colourName(file, mainFile, taken) {
  const main = words(mainFile).map((w) => w.toLowerCase());
  const own = words(file).filter((w) => !main.includes(w.toLowerCase()) && !/^\d+$/.test(w));
  const base = (own.length ? own : words(file)).join(' ').replace(/^./, (c) => c.toUpperCase()) || 'Colour';
  let name = base;
  for (let n = 2; taken.includes(name.toLowerCase()); n++) name = `${base} ${n}`;
  return name;
}

/** The optional colour variants at import: each is a file of the same model in another colour. */
export default function VariantField({ gltf, fileName, count, main, onMain, colours, onColours }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(main);
  latest.current = main;

  // The swatch of the model itself starts from its own main colour
  useEffect(() => {
    onMain({ ...latest.current, swatch: hex(mainColour(gltf.scene.clone())) });
  }, [gltf]);

  const add = async (input) => {
    const files = [...input.files];
    input.value = '';
    setBusy(true);
    setError('');
    const next = [...colours];
    const problems = [];
    for (const file of files) {
      if (next.length >= MOST) {
        problems.push(`Up to ${MOST} variants can be added.`);
        break;
      }
      try {
        const buffer = await file.arrayBuffer();
        const scene = (await parseGltfBuffer(buffer.slice(0))).scene;
        // Take apart and Assemble work by part, so every colour needs the same parts
        const found = analyzeGltfScene(scene).parts.length;
        if (found !== count) {
          problems.push(`${file.name} has ${found} parts, but your model has ${count}. A variant must be the same model in another colour.`);
          continue;
        }
        const taken = [main, ...next].map((v) => v.name.toLowerCase());
        next.push({ name: colourName(file.name, fileName, taken), swatch: hex(mainColour(scene)), buffer });
      } catch {
        problems.push(`${file.name} could not be read. Choose a .glb or .gltf file.`);
      }
    }
    onColours(next);
    setError(problems.join(' '));
    setBusy(false);
  };

  const row = (value, onChange, label, onRemove) => (
    <div className="variant">
      <input type="color" value={value.swatch} aria-label={`${label}: swatch colour`} onChange={(e) => onChange({ ...value, swatch: e.target.value })} />
      <input type="text" value={value.name} aria-label={`${label}: name`} maxLength={30} onChange={(e) => onChange({ ...value, name: e.target.value })} />
      {onRemove ? <button type="button" className="guide-remove" onClick={onRemove}>Remove</button> : <span className="small sub">This model</span>}
    </div>
  );

  return (
    <div className="field guide">
      <span>Colour variants (optional)</span>
      <p className="sub small">Upload the same model in other colours. Without variants, no colour choices are shown.</p>
      <label className="nav-btn guide-pick">
        <input type="file" accept=".glb,.gltf" multiple onChange={(e) => add(e.target)} />
        {busy ? 'Reading…' : 'Add variant files'}
      </label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {colours.length > 0 && (
        <>
          {row(main, onMain, 'This model')}
          {colours.map((c, i) => (
            <div key={i}>
              {row(c, (value) => onColours(colours.map((x, n) => (n === i ? value : x))), `Variant ${i + 1}`, () => onColours(colours.filter((_, n) => n !== i)))}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
