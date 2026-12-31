import { useEffect, useState } from 'react';
import { ACCEPTS, extensionOf, readGuide, resolveSteps, templateCsv } from '../guide.js';
import { aiStatus, readWithAi } from '../guideAi.js';

/** The optional steps file at import: choose it, check which parts each step moves, correct any. */
export default function GuideField({ parts, guide, onGuide, getPictures }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [ai, setAi] = useState(null); // { ready, code }
  const [code, setCode] = useState('');
  const [last, setLast] = useState(null); // the file, so that the AI can read it again

  useEffect(() => {
    aiStatus().then(setAi);
  }, []);

  const askAi = async (file) => {
    setBusy('The AI is reading your file. This can take a few minutes…');
    setError('');
    try {
      onGuide({ file: file.name, rows: await readWithAi(file, parts, getPictures(), code), by: 'ai' });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const choose = async (input) => {
    const file = input.files?.[0];
    input.value = ''; // so the same file can be chosen again after correcting it
    if (!file) return;
    setBusy('Reading…');
    setError('');
    setLast(null);
    onGuide(null);
    try {
      const rows = await readGuide(file, parts);
      setLast(file);
      const matched = resolveSteps(rows, parts).some((s) => s.ids.length);
      const status = ai || (await aiStatus());
      if (rows.length && (matched || !status.ready)) onGuide({ file: file.name, rows });
      else if (!status.ready) {
        setError('This file has no written steps to read. Reading drawings and pictures needs AI reading, which is not set up yet (ANTHROPIC_API_KEY).');
      } else if (status.code && !code) setError('Enter the AI access code below, then press "Read with AI".');
      else await askAi(file);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const downloadCsv = () => {
    const url = URL.createObjectURL(new Blob([templateCsv(parts)], { type: 'text/csv;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: 'assembly-steps.csv' });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const change = (index, patch) => onGuide({ ...guide, rows: guide.rows.map((r, i) => (i === index ? { ...r, ...patch(r) } : r)) });
  const steps = guide ? resolveSteps(guide.rows, parts) : [];
  const used = new Set(steps.flatMap((s) => s.ids));
  const free = parts.filter((p) => !used.has(p.id));
  const nameOf = (id) => parts.find((p) => p.id === id)?.t || id;

  return (
    <div className="field guide">
      <span>Assembly steps (optional)</span>
      <p className="sub small">Without a steps file, this model has no Assemble button.</p>

      <label className="nav-btn guide-pick">
        <input type="file" accept={ACCEPTS.map((t) => `.${t}`).join(',')} disabled={!!busy} onChange={(e) => choose(e.target)} />
        {busy ? 'Reading…' : guide ? 'Choose another file' : 'Choose steps file'}
      </label>
      <p className="small guide-links">
        Templates: <button type="button" onClick={downloadCsv}>Excel / CSV with your part names</button>
        <a href={`${import.meta.env.BASE_URL}assembly-steps-template.pdf`} target="_blank" rel="noreferrer">PDF example</a>
      </p>

      <p className="sub small">Written steps or drawings: PDF, Word, Excel, CSV, text or a picture.</p>
      {busy && <p className="small" role="status">{busy}</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {last && ai?.ready && !busy && !['csv', 'xlsx'].includes(extensionOf(last)) && (
        <div className="guide-ai">
          {ai.code && <input type="password" value={code} onChange={(e) => setCode(e.target.value)} placeholder="AI access code" aria-label="AI access code" />}
          <button type="button" className="nav-btn" disabled={ai.code && !code} onClick={() => askAi(last)}>Read with AI</button>
          <p className="small">Use this if the steps are drawings, or came out wrong. The file and pictures of the parts are sent to Anthropic.</p>
        </div>
      )}

      {guide && (
        <>
          <p className="small" role="status">
            <b>{guide.file}</b>{guide.by === 'ai' ? ' (read by AI, please check)' : ''}: {steps.length} {steps.length === 1 ? 'step' : 'steps'}, {used.size} of {parts.length} parts.
            {free.length > 0 && ` The other ${free.length} will already be in place.`}{' '}
            <button type="button" className="guide-remove" onClick={() => { onGuide(null); setLast(null); }}>Remove file</button>
          </p>
          <ol className="guide-steps">
            {steps.map((step, i) => (
              <li key={i}>
                <p>{step.text}</p>
                {step.move.length > 0 && (
                  <p className="small guide-move">
                    {step.move.length === parts.length ? 'The whole model' : `Moves ${step.move.length === 1 ? nameOf(step.move[0]) : `${step.move.length} fitted pieces together`} into place`}
                  </p>
                )}
                {step.aside && <p className="small guide-move">Put together beside the model</p>}
                <div className="guide-parts">
                  {step.ids.map((id) => (
                    <button
                      key={id}
                      type="button"
                      aria-label={`Remove ${nameOf(id)} from step ${i + 1}`}
                      onClick={() => change(i, (r) => ({ dropped: [...r.dropped, id], picked: r.picked.filter((x) => x !== id) }))}
                    >
                      {nameOf(id)} ✕
                    </button>
                  ))}
                  {free.length > 0 && (
                    <select
                      value=""
                      aria-label={`Add a part to step ${i + 1}`}
                      onChange={(e) => {
                        const id = e.target.value;
                        change(i, (r) => ({ picked: [...r.picked, id], dropped: r.dropped.filter((x) => x !== id) }));
                      }}
                    >
                      <option value="">+ Add part</option>
                      {free.map((p) => <option key={p.id} value={p.id}>{p.t}</option>)}
                    </select>
                  )}
                </div>
                {step.unmatched.length > 0 && <p className="guide-missing">Not found in the model: {step.unmatched.join(', ')}</p>}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
