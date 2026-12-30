import { useEffect, useLayoutEffect, useRef } from 'react';

/** The sheet (phone) or side panel (wide screen). Drag or tap the grip to shrink it. */
export default function Card({ cardRef, screen, direction, mini, onMini, hidden, concealed, footer, children }) {
  const body = useRef(null);
  const drag = useRef({ y: 0, height: 0, moved: 0 });

  // Every new screen opens in full, at the top, with a small slide in
  useLayoutEffect(() => {
    onMini(false);
    body.current.scrollTop = 0;
  }, [screen]);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    body.current.animate(
      [{ opacity: 0, transform: `translate(${direction * 18}px,${direction ? 0 : 6}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 280, easing: 'cubic-bezier(.22,.9,.3,1)' }
    );
  }, [screen]);

  const down = (e) => {
    drag.current = { y: e.clientY, moved: 0, height: cardRef.current.offsetHeight };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const d = drag.current;
    d.moved = e.clientY - d.y;
    if (!mini) cardRef.current.style.height = `${Math.max(90, Math.min(d.height, d.height - d.moved))}px`;
  };
  const up = () => {
    cardRef.current.style.height = '';
    const { moved } = drag.current;
    if (Math.abs(moved) >= 8) onMini(moved > 0);
  };
  const click = () => {
    if (Math.abs(drag.current.moved) < 8) onMini(!mini);
    drag.current.moved = 0;
  };

  return (
    <main id="card" ref={cardRef} className={mini ? 'glass mini' : 'glass'} hidden={hidden} style={{ visibility: concealed ? 'hidden' : undefined }}>
      <button id="grip" aria-label="Show less or more" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={click}><i /></button>
      <div id="body" ref={body}>{children}</div>
      <div id="foot">{footer}</div>
    </main>
  );
}
