import { go } from '../useHashRoute.js';
import { photo } from '../photo.js';
import ArCode from './ArCode.jsx';

const TABS = [['parts', 'Parts'], ['why', 'Why 3D'], ['photo', 'Photo'], ['ar', 'AR']];

export default function Overview({ product, thumbs, working, tab, onTab, onExport }) {
  return (
    <>
      <h1 className="keep">{product.name}</h1>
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
              <button key={p.id} className="row" onClick={() => go(`${product.id}-${p.id}`)}>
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
