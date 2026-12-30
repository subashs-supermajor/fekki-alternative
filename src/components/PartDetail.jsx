import { go } from '../useHashRoute.js';
import { Back, Next, Warn } from './Icons.jsx';

export function PartDetail({ product, part, step, onBack }) {
  const desc = part.d && !/^imported mesh component/i.test(part.d.trim()) ? part.d : '';
  return (
    <>
      <div className="part-hd keep">
        <button className="back" onClick={onBack || (() => go(product.id))}><Back />All parts</button>
        {step != null && <span className="step-pill">Step {step}</span>}
      </div>
      <h2 className="keep">{part.t}</h2>
      {desc && <p>{desc}</p>}
      <dl><div><dt>Part number</dt><dd>{part.code}</dd></div></dl>
      {part.safe && <p className="warn"><Warn /><span>{part.safe}</span></p>}
    </>
  );
}

export function PartNav({ product, part }) {
  const i = product.parts.indexOf(part);
  const n = product.parts.length;
  const open = (step) => go(`${product.id}-${product.parts[(i + step + n) % n].id}`);
  return (
    <>
      <button className="alt icon-btn" style={{ flex: 1 }} onClick={() => open(-1)}><Back /><span>Previous part</span></button>
      <button className="go icon-btn" onClick={() => open(1)}><span>Next part</span><Next /></button>
    </>
  );
}
