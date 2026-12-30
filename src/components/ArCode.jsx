import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

async function send(id, ext, data, name) {
  const res = await fetch(`/__ar/${id}.${ext}`, {
    method: 'POST',
    headers: { 'x-ar': '1', 'x-name': encodeURIComponent(name) },
    body: data,
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok || !answer?.url) {
    throw new Error(answer?.error || 'AR needs the app to be run with "npm run dev" or "npm run preview".');
  }
  return answer.url;
}

/** The "AR" tab: a QR code that opens this product on a phone. */
export default function ArCode({ product, onExport }) {
  const [state, setState] = useState({ step: 'busy' });
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);

  const copyLink = async () => {
    if (!state.url) return;
    try {
      await navigator.clipboard.writeText(state.url);
    } catch {
      const el = document.createElement('textarea');
      el.value = state.url;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  useEffect(() => {
    let gone = false;
    setState({ step: 'busy' });
    const make = async () => {
      // Let the message appear before the export holds up the page
      await new Promise((done) => setTimeout(done, 80));
      let url = '';
      let iphone = false;

      let files = null;
      try {
        files = await onExport(product);
        if (gone) return;
        iphone = !!files.usdz;
        const id = newId();
        url = await send(id, 'glb', files.glb, product.name);
        if (files.usdz) url = await send(id, 'usdz', files.usdz, product.name);
      } catch (err) {
        // When deployed on Vercel, /__ar/ middleware is not present.
        if (!product.imported) {
          const qs = new URLSearchParams({ ar: product.id });
          if (product.colour) qs.set('colour', product.colour);
          if (product.frame) qs.set('frame', product.frame);
          url = `${location.origin}${location.pathname}?${qs.toString()}`;
        } else if (files?.glb) {
          const up = await fetch(`/api/ar?name=${encodeURIComponent(product.name)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'model/gltf-binary' },
            body: files.glb,
          });
          const data = await up.json().catch(() => null);
          if (!up.ok || !data?.glbUrl) {
            throw new Error(data?.error || 'Could not upload this model for mobile AR.');
          }
          const qs = new URLSearchParams({ arUrl: data.glbUrl, name: product.name });
          url = `${location.origin}${location.pathname}?${qs.toString()}`;
        } else {
          throw err;
        }
      }

      if (gone) return;
      const image = await QRCode.toDataURL(url, { width: 440, margin: 1 });
      if (!gone) setState({ step: 'ready', url, image, iphone });
    };
    make().catch((err) => {
      console.warn('AR export failed:', err);
      if (!gone) setState({ step: 'failed', message: err.message || 'The model could not be exported.' });
    });
    return () => {
      gone = true;
    };
  }, [product.id, product.colour, product.frame, attempt]);

  if (state.step === 'busy') return <p className="sub">Preparing the model for your phone…</p>;
  if (state.step === 'failed') {
    return (
      <>
        <p>{state.message}</p>
        <div className="chips"><button onClick={() => setAttempt(attempt + 1)}>Try again</button></div>
      </>
    );
  }
  return (
    <div className="ar">
      <img src={state.image} alt={`QR code that opens ${product.name} in AR`} />
      <p>Scan with your phone's camera.</p>
      {/* <p className="small sub">
        The phone must be on the same Wi-Fi as this computer. {state.iphone ? 'AR works on iPhone and iPad; ' : ''}
        Android shows the model in 3D, and needs an https web address for AR.
      </p> */}
      <button type="button" className="alt" style={{ display: 'block', margin: '0 auto' }} onClick={copyLink}>
        {copied ? 'Copied!' : 'Copy link'}
      </button>
    </div>
  );
}
