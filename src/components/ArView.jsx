import { useEffect, useRef, useState } from 'react';
import { createStage } from '../stage/createStage.js';

const MV_SRC = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.0.0/model-viewer.min.js';

function loadModelViewer() {
  if (customElements.get('model-viewer')) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${MV_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', resolve, { once: true });
      existing.addEventListener('error', reject, { once: true });
      return;
    }
    const s = document.createElement('script');
    s.type = 'module';
    s.src = MV_SRC;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load AR viewer.'));
    document.head.appendChild(s);
  });
}

/** Full-screen mobile AR view rendered when a phone scans the Vercel QR code (?ar=<id> or ?arUrl=<url>). */
export default function ArView({ product, arUrl, arName }) {
  const hiddenStage = useRef(null);
  const viewerRef = useRef(null);
  const [status, setStatus] = useState({ step: 'busy' });
  const [arHint, setArHint] = useState(false);

  useEffect(() => {
    let gone = false;
    let glbUrl = '';
    let usdzUrl = '';
    const stage = product ? createStage(hiddenStage.current) : null;

    const run = async () => {
      await loadModelViewer();
      if (arUrl) {
        if (gone) return;
        const proxied = `/api/ar?url=${encodeURIComponent(arUrl)}`;
        setStatus({ step: 'ready', glbUrl: proxied, usdzUrl: '', name: arName || '3D Model' });
        return;
      }

      const params = new URLSearchParams(location.search);
      const colour = params.get('colour');
      const frame = params.get('frame');
      const p = { ...product };
      if (colour && p.colours?.[colour] !== undefined) p.colour = colour;
      if (frame && p.frames?.[frame] !== undefined) p.frame = frame;

      const files = await stage.exportModel(p);
      if (gone) return;

      glbUrl = URL.createObjectURL(new Blob([files.glb], { type: 'model/gltf-binary' }));
      if (files.usdz) {
        usdzUrl = URL.createObjectURL(new Blob([files.usdz], { type: 'model/vnd.usdz+zip' }));
      }
      setStatus({ step: 'ready', glbUrl, usdzUrl, name: p.name });
    };

    run().catch((err) => {
      if (!gone) setStatus({ step: 'error', message: err.message || 'Could not prepare AR model.' });
    });

    return () => {
      gone = true;
      stage?.dispose();
      if (glbUrl) URL.revokeObjectURL(glbUrl);
      if (usdzUrl) URL.revokeObjectURL(usdzUrl);
    };
  }, [product, arUrl, arName]);

  useEffect(() => {
    const el = viewerRef.current;
    if (!el || status.step !== 'ready') return;
    const onLoad = () => setTimeout(() => setArHint(!el.canActivateAR), 500);
    el.addEventListener('load', onLoad);
    return () => el.removeEventListener('load', onLoad);
  }, [status.step]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#efeeea', zIndex: 10 }}>
      <div ref={hiddenStage} style={{ position: 'fixed', width: 200, height: 200, opacity: 0, pointerEvents: 'none' }} />
      <h1 style={{ position: 'fixed', top: 14, left: 16, margin: 0, fontSize: 20, zIndex: 2 }}>
        {arName || product?.name || '3D Model'}
      </h1>

      {status.step === 'busy' && (
        <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#5a544f' }}>
          Preparing {arName || product?.name || 'model'} for AR…
        </div>
      )}

      {status.step === 'error' && (
        <div style={{ height: '100%', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
          <p>{status.message}</p>
        </div>
      )}

      {status.step === 'ready' && (
        <model-viewer
          ref={viewerRef}
          src={status.glbUrl}
          ios-src={status.usdzUrl || undefined}
          ar
          ar-modes="webxr scene-viewer quick-look"
          camera-controls
          auto-rotate
          shadow-intensity="1"
          alt={status.name}
          style={{ width: '100vw', height: '100dvh', '--poster-color': 'transparent' }}
        >
          <button
            slot="ar-button"
            style={{
              position: 'fixed',
              left: '50%',
              transform: 'translateX(-50%)',
              bottom: 24,
              padding: '14px 24px',
              border: 0,
              borderRadius: 30,
              background: '#151210',
              color: '#fff',
              font: '600 16px system-ui',
            }}
          >
            View in your room
          </button>
        </model-viewer>
      )}

      {arHint && (
        <p
          style={{
            position: 'fixed',
            left: '50%',
            transform: 'translateX(-50%)',
            bottom: 84,
            width: 'min(90vw, 420px)',
            margin: 0,
            textAlign: 'center',
            fontSize: 14,
            color: '#6b6560',
          }}
        >
          AR is available on supported mobile browsers over HTTPS. You can still turn and zoom the 3D model here.
        </p>
      )}
    </div>
  );
}
