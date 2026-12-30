import { Close } from './Icons.jsx';

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

export default function ColourPicker({ ref_, colours, value, onPick, onClose }) {
  return (
    <div id="pop" ref={ref_} className="glass" role="dialog" aria-label="Colour">
      <div className="hd">
        <b>Colour</b>
        <button aria-label="Close" style={{ padding: '0 12px' }} onClick={onClose}><Close /></button>
      </div>
      <div className="sw" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
        {Object.entries(colours).map(([name, c]) => (
          <button key={name} aria-pressed={name === value} onClick={() => onPick(name)}>
            <i style={{ background: hex(c) }} />{name}
          </button>
        ))}
      </div>
    </div>
  );
}
