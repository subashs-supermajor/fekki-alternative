import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { playEngineStart, playWorkSound, playWorkVoice, stopWorkAudio } from '../soundEffects.js';
import { soundFor } from '../workSounds.js';
import { go } from '../useHashRoute.js';
import { useStage } from '../useStage.js';
import Card from './Card.jsx';
import Swatches from './Swatches.jsx';
import Overview from './Overview.jsx';
import { GuideStep, PartDetail, PartNav } from './PartDetail.jsx';
import { stepsOf } from '../guide.js';
import { shownAs } from '../importedProducts.js';
import { phoneLink } from '../shareStore.js';
import Toolbar from './Toolbar.jsx';
import { Back, Close, Mute, Next, Pause, Play, Voice } from './Icons.jsx';

// The card sits at the side on wide screens and on a phone held sideways (the same test as styles.css)
const SIDE = '(min-width:900px),(orientation:landscape) and (max-height:500px) and (min-width:560px)';
const isWide = () => matchMedia(SIDE).matches;

/** Everything shown while a product is open: the 3D view, controls and the card. */
export default function Viewer({ product, partId, moved, onMoved, onRename, fresh, onFreshShown }) {
  const stageEl = useRef(null);
  const tagEl = useRef(null);
  const cardEl = useRef(null);
  const swatchEl = useRef(null);
  const dimsButton = useRef(null);
  const active = useRef(false);
  const stage = useStage(stageEl, active);

  // Small part pictures, kept per product until its colour changes
  const pictures = useRef({});
  const opened = useRef({ stage: null, id: null });
  const previous = useRef({ part: null });
  const keepSound = useRef(false); // "See it work" closed an open part and has just started its sound
  const [view, setView] = useState({ product: null, part: null, thumbs: {}, direction: 0 });
  const [controls, setControls] = useState({ apart: false, working: false });
  const [tab, setTab] = useState('parts');
  const [dimsOpen, setDimsOpen] = useState(false);
  const [dimCoords, setDimCoords] = useState(null);
  const [unit, setUnit] = useState('cm');
  const [mini, setMini] = useState(false);
  const [assembly, setAssembly] = useState(() => ({
    active: false,
    step: 0,
    paused: false,
    voice: localStorage.getItem('assembly_muted') !== '1', // remembered for the next visit
  }));
  const [, repaint] = useState(0);

  const ready = !!product && view.product === product;
  const part = ready ? view.part : null;
  // The steps come from the file given at import. A built-in product goes part by part
  const steps = ready ? stepsOf(product) : [];
  const current = assembly.active ? steps[assembly.step] || null : null;
  const activePart = assembly.active && ready && !product.imported ? product.parts.find((p) => p.id === current?.parts[0]) || null : part;
  const dimensions = ready ? stage?.measure() : null;
  active.current = ready;

  const sync = () => setControls({ apart: stage.apart > 0.5, working: stage.work > 0 });
  const hideTag = () => {
    if (tagEl.current) tagEl.current.hidden = true;
    stageEl.current.querySelector('canvas')?.classList.remove('over');
  };

  const prevAssemblyStep = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setAssembly((a) => {
      if (!a.active) return a;
      return { ...a, step: Math.max(0, a.step - 1) };
    });
  };
  const togglePauseAssembly = () => {
    setAssembly((a) => ({ ...a, paused: !a.paused }));
  };
  const toggleVoice = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    localStorage.setItem('assembly_muted', assembly.voice ? '1' : '0');
    setAssembly((a) => ({ ...a, voice: !a.voice }));
  };
  const skipAssemblyStep = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setAssembly((a) => {
      if (!a.active) return a;
      return { ...a, step: a.step + 1 };
    });
  };

  // Address changed: move the 3D scene to match, then show the matching card
  useEffect(() => {
    if (!stage) return;
    setDimsOpen(false);
    hideTag();
    if (keepSound.current) keepSound.current = false;
    else stopWorkAudio();
    setAssembly((a) => (a.active ? { ...a, active: false, paused: false, done: false, step: 0 } : a));
    if (!product) {
      stage.work = 0;
      opened.current = { stage, id: null };
      previous.current.part = null;
      setView({ product: null, part: null, thumbs: {}, direction: 0 });
      return;
    }
    const show = () => {
      const next = product.parts.find((p) => p.id === partId) || null;
      if (opened.current.stage !== stage || opened.current.id !== product.id) {
        stage.apart = 0;
        stage.work = 0;
        stage.open(shownAs(product), true);
        opened.current = { stage, id: product.id };
        setTab('parts');
        if (product.id === fresh) {
          setMini(false);
          onFreshShown();
          // A new import is uploaded straight away, so its QR code is waiting in the AR tab. The model is shown first
          setTimeout(() => phoneLink(product, (p) => stage.exportModel(p)).catch((err) => console.warn('AR export failed:', err)), 3500);
        }
      }
      const direction = next ? 1 : previous.current.part ? -1 : 0;
      previous.current.part = next;
      let thumbs = {};
      if (next) {
        stage.work = 0;
        stage.choose([next.id]);
      } else {
        stage.choose(null);
        thumbs = pictures.current[product.id] ||= stage.thumbs(shownAs(product));
      }
      setView({ product, part: next, thumbs, direction });
      setControls({ apart: stage.apart > 0.5, working: stage.work > 0 });
    };
    // The first visit builds the model, which takes a moment: let the page show that first
    const firstVisit = opened.current.id !== product.id && !pictures.current[product.id];
    if (!firstVisit) return show();
    const timer = setTimeout(show, 60);
    return () => clearTimeout(timer);
  }, [stage, product, partId]);

  // Keep the model clear of the card, toolbar and colour sheet
  const measured = useRef('');
  const space = () => {
    if (!stage || !product || !cardEl.current) return;
    const height = cardEl.current.offsetHeight;
    const swatches = swatchEl.current?.offsetHeight || 0;
    document.documentElement.style.setProperty('--sheet', `${height + 8}px`);
    const short = innerHeight <= 500;
    const side = isWide() ? cardEl.current.offsetWidth + 38 : 0;
    const pad = side
      ? assembly.active
        ? [short ? 60 : 116, side, 56, 16]
        : [short ? 56 : 84, side, short ? 76 : 100, 16]
      : [76, 0, height + 84 + swatches, 0];
    const key = pad.join();
    if (key === measured.current) return;
    measured.current = key;
    stage.pad(...pad);
  };
  useLayoutEffect(space);
  // The card can grow by itself, when a picture or the QR code arrives: keep the toolbar above it
  const latestSpace = useRef(space);
  latestSpace.current = space;
  useEffect(() => {
    if (!cardEl.current) return;
    const watch = new ResizeObserver(() => latestSpace.current());
    watch.observe(cardEl.current);
    return () => watch.disconnect();
  }, [stage, product]);
  useEffect(() => {
    measured.current = '';
    space();
  }, [assembly.active]);
  useEffect(() => {
    addEventListener('resize', space);
    return () => removeEventListener('resize', space);
  });
  useEffect(() => {
    measured.current = '';
  }, [stage]);

  // Hover shows a name, tap opens the part
  useEffect(() => {
    if (!stage) return;
    const canvas = stage.canvas;
    const tag = tagEl.current;
    let hover = null;
    let timer = null;
    let x = 0;
    let y = 0;
    const place = () => {
      if (hover) tag.style.transform = `translate(${x}px,${y - 30}px) translate(-50%,-50%)`;
    };
    const setTag = (id) => {
      if (id === part?.id) id = null;
      hover = id;
      tag.hidden = !id;
      if (id) tag.textContent = product.parts.find((p) => p.id === id).t;
      canvas.classList.toggle('over', !!id);
      place();
    };
    const turned = () => {
      onMoved();
      setTag(null);
    };
    const pointerMove = (e) => {
      if (e.pointerType !== 'mouse' || e.buttons || !ready) return;
      x = e.offsetX;
      y = e.offsetY;
      place();
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        const id = stage.pick(x, y);
        if (id !== hover) setTag(id);
      }, 50);
    };
    const leave = () => setTag(null);
    const tap = (e) => {
      if (!ready) return;
      const id = stage.pick(...e.detail);
      onMoved();
      setTag(null);
      if (id) go(`${product.id}/${id}`);
      else if (part) go(product.id);
    };
    const events = { turned, pointermove: pointerMove, pointerleave: leave, tap };
    Object.entries(events).forEach(([name, fn]) => canvas.addEventListener(name, fn));
    return () => {
      clearTimeout(timer);
      Object.entries(events).forEach(([name, fn]) => canvas.removeEventListener(name, fn));
    };
  }, [stage, product, ready, part]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || !product) return;
      go(part ? product.id : '');
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [product, part]);

  // Auto-assemble step-by-step sequence with Web Speech API voice narration
  useEffect(() => {
    if (!assembly.active || !stage || !product || !ready) return;

    const order = stepsOf(product);
    if (assembly.step >= order.length) {
      stage.assemble(-1);
      if (!assembly.paused && assembly.voice && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const doneUtter = new SpeechSynthesisUtterance(`${product.name} assembly complete.`);
        doneUtter.rate = 1.02;
        window.speechSynthesis.speak(doneUtter);
      }
      setAssembly((a) => ({ ...a, active: false, paused: false, step: 0 }));
      return;
    }

    stage.assemble(assembly.step);
    if (assembly.paused) {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      return;
    }

    let cancelled = false;
    let animDone = false;
    let speechDone = !assembly.voice || !('speechSynthesis' in window);

    const tryAdvance = () => {
      if (!cancelled && animDone && speechDone) {
        setAssembly((a) => (a.active && !a.paused ? { ...a, step: a.step + 1 } : a));
      }
    };

    const step = order[assembly.step];
    // Without the voice, a written instruction needs time to be read
    const reading = product.imported && !assembly.voice ? Math.min(7000, step.text.length * 55) : 0;
    const animTimer = setTimeout(() => {
      animDone = true;
      tryAdvance();
    }, Math.max(1650, reading));

    let safetyTimer = null;
    if (assembly.voice && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const text = [`Step ${assembly.step + 1}`, step.text, (step.detail || '').trim()]
        .filter(Boolean)
        .map((line) => line.replace(/[.!?]+$/, ''))
        .join('. ') + '.';
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.02;
      utter.onend = () => {
        speechDone = true;
        tryAdvance();
      };
      utter.onerror = () => {
        speechDone = true;
        tryAdvance();
      };
      window.speechSynthesis.speak(utter);
      safetyTimer = setTimeout(() => {
        speechDone = true;
        tryAdvance();
      }, Math.max(9000, text.length * 100));
    }

    return () => {
      cancelled = true;
      clearTimeout(animTimer);
      clearTimeout(safetyTimer);
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, [assembly.active, assembly.step, assembly.paused, assembly.voice, stage, product, ready]);

  const stopAssembly = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    stage?.assemble(-1);
    setAssembly((a) => ({ ...a, active: false, paused: false, step: 0 }));
  };
  const toggleApart = () => {
    if (assembly.active) stopAssembly();
    stopWorkAudio();
    stage.apart = controls.apart ? 0 : 1;
    sync();
  };
  const toggleAssemble = () => {
    if (assembly.active) return stopAssembly();
    stopWorkAudio();
    onMoved();
    if (part) go(product.id);
    stage.apart = 0;
    stage.work = 0;
    sync();
    setAssembly((a) => ({ ...a, active: true, step: 0, paused: false, done: false }));
  };
  const toggleWork = () => {
    if (assembly.active) stopAssembly();
    onMoved();
    const nextWork = !controls.working;
    if (part) {
      keepSound.current = nextWork;
      go(product.id);
    }
    stage.work = nextWork ? 1 : 0;
    if (nextWork) {
      setDimsOpen(false);
      stage.setRuler(false);
      const sound = soundFor(product);
      if (sound) {
        playWorkVoice(product.works || `Demonstrating ${product.name}.`);
        playWorkSound(sound);
      } else if (product.workMode === 'vehicle' || product.id === 'ebike') {
        // A KTM Duke has one cylinder, so it starts and idles differently from a V-twin
        playEngineStart(/ktm|duke/i.test(product.kind || product.name) ? 'single' : 'twin');
      } else {
        playWorkVoice(product.works || `Demonstrating ${product.name}.`);
      }
    } else {
      stopWorkAudio();
    }
    sync();
  };
  const reset = () => {
    if (assembly.active) stopAssembly();
    stopWorkAudio();
    setDimsOpen(false);
    stage.setRuler(false);
    stage.apart = 0;
    stage.work = 0;
    if (part) go(product.id);
    stage.home();
    sync();
  };
  useEffect(() => {
    if (!dimsOpen || !stage || !ready) {
      setDimCoords(null);
      return;
    }
    let raf = 0;
    const syncCoords = () => {
      // The same object until the view moves, so React redraws nothing while it is still
      setDimCoords(stage.rulerScreen());
      raf = requestAnimationFrame(syncCoords);
    };
    raf = requestAnimationFrame(syncCoords);
    return () => cancelAnimationFrame(raf);
  }, [dimsOpen, stage, ready]);

  const toggleDims = () => {
    const next = !dimsOpen;
    setDimsOpen(next);
    stage.setRuler(next);
  };
  const formatDim = (metres) => {
    if (unit === 'ft') return `${(metres * 3.28084).toFixed(2)} ft`;
    if (unit === 'm') return `${metres.toFixed(2)} m`;
    return `${Math.round(metres * 100)} cm`;
  };
  const pickColour = (name) => {
    product.colour = name;
    delete pictures.current[product.id];
    if (!product.variants) {
      stage.color(product.colours[name]);
      repaint((n) => n + 1);
      return;
    }
    // Another colour of an imported model is another file: put it in the studio
    if (assembly.active) stopAssembly();
    stopWorkAudio();
    setDimsOpen(false);
    stage.setRuler(false);
    stage.work = 0;
    stage.open(shownAs(product), false);
    if (part) stage.choose([part.id]);
    else {
      const thumbs = (pictures.current[product.id] = stage.thumbs(shownAs(product)));
      setView((v) => ({ ...v, thumbs }));
    }
    sync();
    repaint((n) => n + 1);
  };
  const openAr = () => {
    if (part) go(product.id);
    setTab('ar');
    setMini(false);
  };

  const screen = ready ? `${product.id}/${current ? `step${assembly.step}` : activePart?.id ?? ''}` : `loading/${product?.id ?? ''}`;

  return (
    <>
      <div id="stage" ref={stageEl} />
      <div id="wait" hidden={!product || ready}>Building the 3D model</div>
      <div id="tag" ref={tagEl} hidden />
      <header id="top" hidden={!product}>
        <button id="back" className="glass" aria-label="All products" onClick={() => go('')}><Back /></button>
      </header>
      {product && !moved && !part && ready && <div id="hint" className="glass">Tap a part, or drag to turn</div>}
      {product && ready && (
        <Toolbar
          {...controls}
          canAssemble={steps.length > 0}
          assembling={assembly.active}
          dimsOpen={dimsOpen}
          dimsRef={dimsButton}
          onApart={toggleApart}
          onAssemble={toggleAssemble}
          onWork={toggleWork}
          onDims={toggleDims}
          onReset={reset}
        />
      )}
      <Card
        cardRef={cardEl}
        screen={screen}
        direction={ready ? view.direction : 0}
        mini={mini}
        onMini={setMini}
        hidden={!product}
        footer={
          current ? (
            <div className="foot-row" style={{ width: '100%' }}>
              <button
                type="button"
                className="alt icon-btn"
                aria-label="Previous part"
                title="Previous part"
                disabled={assembly.step === 0}
                onClick={prevAssemblyStep}
              >
                <Back />
              </button>
              <button
                type="button"
                className="alt icon-btn"
                aria-label={assembly.paused ? 'Resume' : 'Pause'}
                title={assembly.paused ? 'Resume' : 'Pause'}
                onClick={togglePauseAssembly}
              >
                {assembly.paused ? <Play /> : <Pause />}
              </button>
              <button
                type="button"
                className="alt icon-btn"
                aria-label="Next part"
                title="Next part"
                onClick={skipAssemblyStep}
              >
                <Next />
              </button>
              <button
                type="button"
                className="alt icon-btn"
                aria-label={assembly.voice ? 'Mute voice' : 'Turn voice on'}
                title={assembly.voice ? 'Mute voice' : 'Turn voice on'}
                onClick={toggleVoice}
              >
                {assembly.voice ? <Voice /> : <Mute />}
              </button>
              <button type="button" className="go" style={{ flex: 1 }} onClick={stopAssembly}>
                Skip
              </button>
            </div>
          ) : (
            activePart && <PartNav product={product} part={activePart} />
          )
        }
      >
        {!product ? null : !ready ? (
          <>
            <h1>{product.name}</h1>
            <p className="sub">{product.line}</p>
          </>
        ) : current && product.imported ? (
          <GuideStep product={product} step={current} number={assembly.step + 1} total={steps.length} onBack={stopAssembly} />
        ) : activePart ? (
          <PartDetail
            product={product}
            part={activePart}
            step={assembly.active ? assembly.step + 1 : null}
            onBack={assembly.active ? stopAssembly : undefined}
          />
        ) : (
          <Overview
            product={product}
            onRename={onRename}
            thumbs={view.thumbs}
            working={controls.working}
            tab={tab}
            onTab={setTab}
            onExport={(p) => stage.exportModel(p)}
          />
        )}
      </Card>
      {product && ready && !assembly.active && !dimsOpen && (
        <Swatches ref_={swatchEl} product={product} onColour={pickColour} onAr={openAr} />
      )}
      {dimsOpen && product && dimensions && dimCoords && (
        <>
          <div className="dim-tag glass" style={{ left: dimCoords.x[0], top: dimCoords.x[1] }}>
            {formatDim(dimensions.x)}
          </div>
          <div className="dim-tag glass" style={{ left: dimCoords.y[0], top: dimCoords.y[1] }}>
            {formatDim(dimensions.y)}
          </div>
          <div className="dim-tag glass" style={{ left: dimCoords.z[0], top: dimCoords.z[1] }}>
            {formatDim(dimensions.z)}
          </div>
          <div className="dim-units glass" role="group" aria-label="Dimension unit">
            {['cm', 'ft', 'm'].map((u) => (
              <button key={u} type="button" aria-pressed={unit === u} onClick={() => setUnit(u)}>
                {u}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
