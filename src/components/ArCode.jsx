import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { isStored, phoneLink } from '../shareStore.js';

/** The "AR" tab: a QR code that opens this product on a phone. */
export default function ArCode({ product, onExport }) {
  const [state, setState] = useState({ step: 'busy' });
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const shown = useRef(false);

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
      // Let the message appear before the export holds up the page. After a change of colour
      // or name, wait a little longer in case another one follows
      await new Promise((done) => setTimeout(done, shown.current ? 900 : 80));
      shown.current = true;
      if (gone) return;
      const url = await phoneLink(product, onExport);
      if (gone) return;
      const image = await QRCode.toDataURL(url, { width: 440, margin: 1 });
      if (!gone) setState({ step: 'ready', url, image });
    };
    make().catch((err) => {
      console.warn('AR export failed:', err);
      if (!gone) setState({ step: 'failed', message: err.message || 'The model could not be exported.' });
    });
    return () => {
      gone = true;
    };
  }, [product.id, product.name, product.colour, product.frame, attempt]);

  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (state.step === 'busy') {
    return <p className="sub" role="status">{local ? 'Preparing the model for your phone…' : 'Uploading your model to Vercel…'}</p>;
  }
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
      <p>{isStored(state.url) ? 'Saved on Vercel. ' : ''}Scan with your phone's camera.</p>
      {local && !isStored(state.url) && <p className="small sub">Works on your Wi-Fi only. Import on the live site to store it on Vercel.</p>}
      {/* <p className="small sub">
        The phone must be on the same Wi-Fi as this computer. {state.iphone ? 'AR works on iPhone and iPad; ' : ''}
        Android shows the model in 3D, and needs an https web address for AR.
      </p> */}
      <div className="ar-links">
        <button type="button" className="alt" onClick={copyLink}>
          {copied ? 'Copied!' : 'Copy link'}
        </button>
        <a className="alt ar-open" href={state.url} target="_blank" rel="noreferrer">Open</a>
      </div>
    </div>
  );
}
