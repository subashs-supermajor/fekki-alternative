const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

function Row({ label, colours, value, onPick }) {
  return (
    <div role="group" aria-label={label}>
      <small>{label}</small>
      <div>
        {Object.entries(colours).map(([name, c]) => (
          <button key={name} title={name} aria-label={`${label}: ${name}`} aria-pressed={name === value} onClick={() => onPick(name)}>
            <i style={{ background: hex(c) }} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Colour squares that stay on screen beside the product only when multiple options exist. */
export default function Swatches({ ref_, product, onColour }) {
  const hasColours = product.colours && Object.keys(product.colours).length > 1;
  if (!hasColours) return null;

  return (
    <div id="swatches" ref={ref_}>
      <div className="rows">
        <Row label="Color" colours={product.colours} value={product.colour} onPick={onColour} />
      </div>
    </div>
  );
}
