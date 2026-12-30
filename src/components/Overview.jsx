import { useState } from 'react';
import { go } from '../useHashRoute.js';
import { photo } from '../photo.js';
import ArCode from './ArCode.jsx';
import { Check, Pencil } from './Icons.jsx';

const TABS = [['parts', 'Parts'], ['why', 'Why 3D'], ['photo', 'Photo'], ['ar', 'AR']];

/** The model's name, with a pencil to change it on models you imported. */
function Title({ product, onRename }) {
  const [draft, setDraft] = useState(null); // null while the name is only shown
  const [problem, setProblem] = useState('');
  if (!product.imported) return <h1 className="keep">{product.name}</h1>;

  const save = async (e) => {
    e.preventDefault();
    const name = draft.trim();
    const refused = name && name !== product.name ? await onRename(product.id, name) : '';
    setProblem(refused || '');
    if (!refused) setDraft(null);
  };
  const cancel = () => {
    setProblem('');
    setDraft(null);
  };

  if (draft === null) {
    return (
      <div className="keep title">
        <h1>{product.name}</h1>
        <button type="button" className="rename" aria-label="Rename" title="Rename" onClick={() => setDraft(product.name)}>
          <Pencil />
        </button>
      </div>
    );
  }
  return (
    <form className="keep title" onSubmit={save}>
      <input
        aria-label="Model name"
        value={draft}
        maxLength={60}
        autoFocus
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setProblem('');
          setDraft(e.target.value);
        }}
        onKeyDown={(e) => e.key === 'Escape' && cancel()}
      />
      <button type="submit" className="rename" aria-label="Save name" title="Save name">
        <Check />
      </button>
      {problem && <p className="auth-error" role="alert">{problem}</p>}
    </form>
  );
}

export default function Overview({ product, onRename, thumbs, working, tab, onTab, onExport }) {
  return (
    <>
      <Title key={product.id} product={product} onRename={onRename} />
      <p className="sub">{product.line}</p>
      {working && <p><b style={{ fontWeight: 600 }}>Now showing:</b> {product.works}</p>}
      <div className="chips" role="group" aria-label="Show">
        {TABS.map(([id, label]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => onTab(id)}>{label}</button>
        ))}
      </div>
      <div>
        {tab === 'parts' && (
          <div className="list">
            {product.parts.map((p) => (
              <button key={p.id} className="row" onClick={() => go(`${product.id}/${p.id}`)}>
                <img src={thumbs[p.id]} alt="" />
                <span>{p.t}<small>{p.code}</small></span>
              </button>
            ))}
          </div>
        )}
        {tab === 'why' && (
          <ul className="why">
            {product.why.map((w) => <li key={w}>{w}</li>)}
            <li>One 3D model makes the shop pictures, the build guide and the parts list, so it is paid for once.</li>
          </ul>
        )}
        {tab === 'ar' && <ArCode product={product} onExport={onExport} />}
        {tab === 'photo' && (
          <>
            <img className="photo" src={product.photo || photo(product.id)} alt={`${product.name}, studio picture`} />
            <p className="small sub" style={{ marginTop: 8 }}>Rendered from this same 3D model, with no camera.</p>
          </>
        )}
      </div>
    </>
  );
}
