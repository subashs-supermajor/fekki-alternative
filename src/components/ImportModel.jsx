import { useMemo, useEffect, useRef, useState } from 'react';
import { analyzeGltfScene, hydrateProduct, parseGltfBuffer, saveImportedProduct } from '../importedProducts.js';
import { createStage } from '../stage/createStage.js';
import { studioPicture } from '../homePictures.js';
import { freeName, isTaken } from '../names.js';
import { resolveSteps } from '../guide.js';
import GuideField from './GuideField.jsx';
import { nodeNames } from '../guideLayout.js';
import VariantField from './VariantField.jsx';
import { go } from '../useHashRoute.js';
import { Apart, Back } from './Icons.jsx';

const slugify = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 24) || `model${Date.now().toString(36)}`;

export default function ImportModel({ owner, existingIds, existingNames, onSaved }) {
  const previewEl = useRef(null);
  const stageRef = useRef(null);
  const fileRef = useRef(null);

  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const [fileInfo, setFileInfo] = useState(null); // { name, size, buffer, gltf }
  const [analysis, setAnalysis] = useState(null); // { normScale, offset, size, view }
  const [parts, setParts] = useState([]);
  const [explodePreview, setExplodePreview] = useState(false);

  const [name, setName] = useState('');
  const [id, setId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [line, setLine] = useState('');
  const [make, setMake] = useState('Imported');
  const [photo, setPhoto] = useState('');
  const [guide, setGuide] = useState(null); // the steps file: { file, rows }
  const [colours, setColours] = useState([]); // other colour variants: { name, swatch, buffer }
  const [mainLook, setMainLook] = useState({ name: 'Original', swatch: '#d8d8d6' });
  const lookRef = useRef(undefined); // parts the app added to the model in the preview
  const previewRef = useRef(null);

  // The model's own names and groups, which a steps file may use
  const names = useMemo(() => (fileInfo ? nodeNames(fileInfo.gltf) : []), [fileInfo]);
  const named = parts.map((p) => ({ ...p, ...names[p.meshIndex] }));

  // Initialize dedicated 3D preview stage
  useEffect(() => {
    if (!previewEl.current) return;
    const stage = createStage(previewEl.current);
    stageRef.current = stage;
    let raf = 0;
    let prev = performance.now();
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      stage.tick(dt);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      stage.dispose();
      stageRef.current = null;
    };
  }, []);

  // Re-render preview whenever parsed model or parts change
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !fileInfo || !analysis) return;
    const previewProduct = hydrateProduct(
      {
        id: `preview_${fileInfo.name}_${parts.map((p) => p.e.join(',')).join('|')}`,
        name: name || fileInfo.name,
        line: line || 'Preview',
        make,
        normScale: analysis.normScale,
        offset: analysis.offset,
        view: analysis.view,
        parts,
      },
      fileInfo.gltf
    );
    stage.open(previewProduct, true);
    lookRef.current = previewProduct._rig?.look;
    previewRef.current = previewProduct;
    stage.apart = explodePreview ? 1 : 0;
    stage.snap();
  }, [fileInfo, analysis, parts, explodePreview]);

  const handleFile = async (file) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.glb') && !lower.endsWith('.gltf')) {
      setError('Please select a .glb or .gltf 3D model file.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const buffer = await file.arrayBuffer();
      const gltf = await parseGltfBuffer(buffer.slice(0));
      const info = analyzeGltfScene(gltf.scene);
      if (!info.parts.length) {
        setError('No 3D meshes were found in this file.');
        setBusy(false);
        return;
      }
      const baseName = file.name.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' ').trim();
      setFileInfo({ name: file.name, size: file.size, buffer, gltf });
      setAnalysis(info);
      setParts(info.parts);
      const freshName = freeName(baseName || 'Custom Model', existingNames);
      setName(freshName);
      setId(slugify(freshName));
      setIdTouched(false);
      setLine(`3D model with ${info.parts.length} interactive ${info.parts.length === 1 ? 'part' : 'parts'}.`);
      setExplodePreview(false);
      setPhoto('');
      setGuide(null);
      setColours([]);
    } catch (err) {
      setError(`Could not parse 3D model: ${err?.message || 'Invalid file'}`);
    } finally {
      setBusy(false);
    }
  };

  const renderStudioThumbnail = () => {
    const stage = stageRef.current;
    if (!stage) return '';
    return studioPicture(stage);
  };

  const captureThumbnail = () => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.apart = 0;
    stage.snap();
    stage.grid(false); // the saved picture has a plain floor
    stage.tick(0.016);
    setPhoto(renderStudioThumbnail());
    stage.grid(true);
    setExplodePreview(false);
  };

  const goToStep = (nextStep) => {
    setError('');
    if (nextStep === 3 && !photo) {
      setTimeout(captureThumbnail, 60);
    }
    setStep(nextStep);
  };

  const updatePart = (index, patch) => {
    setParts((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const updateExplode = (index, axis, val) => {
    const num = Number(val);
    if (Number.isNaN(num)) return;
    setParts((prev) =>
      prev.map((p, i) => {
        if (i !== index) return p;
        const nextE = [...p.e];
        nextE[axis] = num;
        return { ...p, e: nextE };
      })
    );
  };

  const handleSave = async (e) => {
    e.preventDefault();
    let cleanId = slugify(id || name);
    // An ID the person did not type may belong to another account's model: take the next free one
    if (!idTouched) for (let n = 2, base = cleanId; existingIds.includes(cleanId); n++) cleanId = `${base}${n}`;
    if (!name.trim()) {
      setError('Please enter a product name.');
      return;
    }
    if (isTaken(name, existingNames)) {
      setError(`Another model is already called "${name.trim()}". Choose a different name.`);
      return;
    }
    if (existingIds.includes(cleanId)) {
      setError(`The ID "${cleanId}" is already in use. Choose a different ID.`);
      return;
    }
    const steps = guide ? resolveSteps(guide.rows, parts).map((s) => ({ text: s.text, parts: s.ids, move: s.move, aside: s.aside })) : [];
    if (guide && !steps.some((s) => s.parts.length)) {
      setError('No step in the steps file has a part. Add parts to the steps, or remove the file.');
      return;
    }
    const names = [mainLook, ...colours].map((v) => v.name.trim().toLowerCase());
    if (colours.length && (names.includes('') || new Set(names).size < names.length)) {
      setError('Give each colour its own name.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let thumb = photo;
      if (!thumb) {
        stageRef.current?.grid(false);
        stageRef.current?.tick(0.016);
        thumb = renderStudioThumbnail();
        stageRef.current?.grid(true);
      }
      const record = {
        id: cleanId,
        owner,
        name: name.trim(),
        line: line.trim() || 'Imported 3D model.',
        make: make.trim() || 'Imported',
        normScale: analysis.normScale,
        offset: analysis.offset,
        view: analysis.view,
        parts,
        guide: guide ? { file: guide.file, steps } : null,
        variants: colours.length
          ? [mainLook, ...colours].map((v) => ({ name: v.name.trim(), swatch: parseInt(v.swatch.slice(1), 16), buffer: v.buffer }))
          : null,
        photo: thumb,
        photoLook: lookRef.current,
        buffer: fileInfo.buffer,
      };
      const hydrated = await saveImportedProduct(record);
      onSaved(hydrated);
      go(cleanId);
    } catch (err) {
      setError(`Failed to save model: ${err?.message || 'Storage error'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="import-page" aria-label="Import 3D model">
      <div className="import-shell">
        <header className="import-top">
          <button type="button" className="back auth-back" onClick={() => go('')}>
            <Back />
            <span>Back to products</span>
          </button>
          <div className="import-steps" aria-label="Import steps">
            <span className={step === 1 ? 'active' : step > 1 ? 'done' : ''}>1. Upload & Frame</span>
            <span className={step === 2 ? 'active' : step > 2 ? 'done' : ''}>2. Parts & Explode</span>
            <span className={step === 3 ? 'active' : ''}>3. Details & Save</span>
          </div>
        </header>

        <div className="import-grid">
          <div className="import-preview glass">
            <div ref={previewEl} className="import-stage" />
            {!fileInfo && (
              <div className="import-empty">
                <p>Drop a <b>.glb</b> or <b>.gltf</b> model to preview it in the 3D studio</p>
              </div>
            )}
            {fileInfo && (
              <div className="import-preview-bar">
                <span className="small sub">
                  {analysis.size.x}m × {analysis.size.y}m × {analysis.size.z}m · {parts.length} parts
                </span>
                {step >= 2 && (
                  <button
                    type="button"
                    className="nav-btn"
                    onClick={() => setExplodePreview((v) => !v)}
                  >
                    <Apart />
                    <span>{explodePreview ? 'Close preview' : 'Test take apart'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="import-panel glass">
            {error && (
              <p className="auth-error" role="alert">
                {error}
              </p>
            )}

            {step === 1 && (
              <div className="import-step">
                <div>
                  <h2>1. Upload your 3D model</h2>
                  <p className="sub small">
                    We auto-center your model on the studio floor, normalize its scale, and detect its meshes as interactive parts.
                  </p>
                </div>

                <label
                  className={`dropzone${dragOver ? ' over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    handleFile(e.dataTransfer.files?.[0]);
                  }}
                >
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".glb,.gltf"
                    hidden
                    onChange={(e) => handleFile(e.target.files?.[0])}
                  />
                  <b>{busy ? 'Loading model…' : fileInfo ? fileInfo.name : 'Choose a .glb or .gltf file'}</b>
                  <span className="small sub">
                    {fileInfo
                      ? `${(fileInfo.size / 1024).toFixed(0)} KB · Click or drop to replace`
                      : 'Drag and drop here, or click to browse'}
                  </span>
                </label>

                {fileInfo && analysis && (
                  <dl>
                    <div>
                      <dt>Detected parts</dt>
                      <dd>{parts.length}</dd>
                    </div>
                    <div>
                      <dt>Normalized size</dt>
                      <dd>{analysis.size.x} × {analysis.size.y} × {analysis.size.z} m</dd>
                    </div>
                  </dl>
                )}

                <div className="import-actions">
                  <button
                    type="button"
                    className="go"
                    disabled={!fileInfo || busy}
                    onClick={() => goToStep(2)}
                  >
                    Next: Map parts & explode
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="import-step">
                <div>
                  <h2>2. Map parts & explode</h2>
                  <p className="sub small">
                    Rename detected meshes and adjust their explode offsets (X, Y, Z in metres) for the &ldquo;Take apart&rdquo; view.
                  </p>
                </div>

                <div className="part-mapper">
                  {parts.map((p, i) => (
                    <div key={p.id} className="part-map-item">
                      <div className="part-map-row">
                        <input
                          type="text"
                          value={p.t}
                          aria-label={`Part ${i + 1} name`}
                          onChange={(e) => updatePart(i, { t: e.target.value })}
                          placeholder="Part name"
                        />
                        <input
                          type="text"
                          value={p.code}
                          aria-label={`Part ${i + 1} code`}
                          onChange={(e) => updatePart(i, { code: e.target.value })}
                          placeholder="Part code"
                        />
                      </div>
                      <input
                        type="text"
                        value={p.d}
                        aria-label={`Part ${i + 1} description`}
                        onChange={(e) => updatePart(i, { d: e.target.value })}
                        placeholder="Short description"
                      />
                      <div className="explode-row">
                        <span className="small sub">Explode (X / Y / Z):</span>
                        {[0, 1, 2].map((axis) => (
                          <input
                            key={axis}
                            type="number"
                            step="0.05"
                            value={p.e[axis]}
                            aria-label={`Part ${i + 1} explode axis ${axis}`}
                            onChange={(e) => updateExplode(i, axis, e.target.value)}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="import-actions">
                  <button type="button" className="alt" onClick={() => goToStep(1)}>
                    Back
                  </button>
                  <button type="button" className="go" onClick={() => goToStep(3)}>
                    Next: Details & thumbnail
                  </button>
                </div>
              </div>
            )}

            {step === 3 && (
              <form className="import-step" onSubmit={handleSave}>
                <div>
                  <h2>3. Product details & save</h2>
                  <p className="sub small">
                    Set the shelf card details and capture a thumbnail before opening your model in the 3D viewer.
                  </p>
                </div>

                <label className="field">
                  <span>Product name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (!idTouched) setId(slugify(e.target.value));
                    }}
                    required
                  />
                </label>

                <label className="field">
                  <span>URL ID (letters & numbers only, no hyphens)</span>
                  <input
                    type="text"
                    value={id}
                    onChange={(e) => {
                      setIdTouched(true);
                      setId(slugify(e.target.value));
                    }}
                    required
                  />
                </label>

                <label className="field">
                  <span>Tagline</span>
                  <input
                    type="text"
                    value={line}
                    onChange={(e) => setLine(e.target.value)}
                    placeholder="Short description for the shelf card"
                  />
                </label>

                <label className="field">
                  <span>Category</span>
                  <input
                    type="text"
                    value={make}
                    onChange={(e) => setMake(e.target.value)}
                    placeholder="e.g. Automobile / Bike, Home Furniture, Appliance"
                  />
                  <div className="chips" style={{ marginTop: 4 }}>
                    {['Automobile / Bike', 'Home Furniture', 'Appliance', 'Hardware'].map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={make === cat}
                        onClick={() => setMake(cat)}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </label>

                <div className="thumb-box">
                  {photo && <img src={photo} alt="Captured thumbnail" />}
                  <button type="button" className="nav-btn" onClick={captureThumbnail}>
                    Capture current 3D angle
                  </button>
                </div>

                <VariantField
                  gltf={fileInfo.gltf}
                  fileName={fileInfo.name}
                  count={parts.length}
                  main={mainLook}
                  onMain={setMainLook}
                  colours={colours}
                  onColours={setColours}
                />

                <GuideField parts={named} guide={guide} onGuide={setGuide} getPictures={() => stageRef.current?.thumbs(previewRef.current) || {}} />

                <div className="import-actions">
                  <button type="button" className="alt" onClick={() => goToStep(2)}>
                    Back
                  </button>
                  <button type="submit" className="go" disabled={busy}>
                    {busy ? 'Saving…' : 'Save & open in 3D'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
