import { useEffect, useState } from 'react';
import { createStage } from './stage/createStage.js';

/** Creates the three.js studio inside the given element and runs its frame loop. */
export function useStage(elementRef, activeRef) {
  const [stage, setStage] = useState(null);

  useEffect(() => {
    const s = createStage(elementRef.current);
    if (import.meta.env.DEV) window.__stage = s; // used by scripts/render-photos.mjs
    let frame;
    let then = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - then) / 1000);
      then = now;
      if (activeRef.current) s.tick(dt);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    setStage(s);
    return () => {
      cancelAnimationFrame(frame);
      s.dispose();
    };
  }, []);

  return stage;
}
