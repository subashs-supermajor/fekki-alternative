/**
 * Builds the sound of a motorbike engine (a big 75° V-twin, or a single cylinder) sample by sample: every bang of each cylinder is made
 * on its own, then sent through resonances that stand in for the exhaust and engine case.
 * Pure maths, no browser needed.
 */

export const START_SECONDS = 3.2;

// gaps: crank angle (degrees) between firings. Uneven gaps give a V-twin its "potato-potato" beat.
// curve: engine speed after the first bang. rings: what the exhaust and engine case ring at.
const ENGINES = {
  twin: {
    gaps: [285, 435],
    idle: 1450,
    curve: [[0.75, 700], [1.15, 3900], [1.4, 3600], [2.3, 1750], [START_SECONDS, 1450]],
    rings: [[85, 3.5, 1.5], [170, 4, 1.1], [390, 3, 0.7], [950, 2.5, 0.45], [2300, 1.5, 0.25]],
  },
  // A sporty single, as in a KTM Duke: quick to rev, with a hard, bright bark and two blips
  single: {
    gaps: [720],
    idle: 1700,
    curve: [
      [0.62, 900], [0.95, 5600], [1.35, 2300], [1.75, 2100], [2.05, 6800], [2.6, 2400], [START_SECONDS, 1700],
    ],
    rings: [[110, 3, 1.3], [240, 4, 1.2], [560, 3, 1], [1350, 2.5, 0.7], [2900, 1.5, 0.4]],
  },
};

const random = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

const smooth = (x) => x * x * (3 - 2 * x);

// Engine speed after the first bang: flare up, then settle to idle
function rpmAt({ curve, idle }, t) {
  for (let i = 1; i < curve.length; i++) {
    const [t1, r1] = curve[i];
    const [t0, r0] = curve[i - 1];
    if (t <= t1) return r0 + (r1 - r0) * smooth(Math.max(0, (t - t0) / (t1 - t0)));
  }
  return idle;
}

/** One combustion: a sharp pressure thud followed by a rush of exhaust gas. */
function addBang(out, rate, at, gain, rpm, rand, wrap) {
  const length = Math.floor(rate * 0.06);
  const decay = 0.011 - Math.min(0.006, rpm / 900000);
  let low = 0;
  for (let i = 0; i < length; i++) {
    let n = at + i;
    if (n >= out.length) {
      if (!wrap) break;
      n -= out.length;
    }
    const t = i / rate;
    low += (rand() * 2 - 1 - low) * 0.22;
    const thud = Math.sin(2 * Math.PI * 62 * t) * Math.exp(-t / 0.014);
    const rush = low * Math.exp(-t / decay) * 2.4;
    const attack = Math.min(1, i / (rate * 0.0012));
    out[n] += gain * attack * (thud + rush);
  }
}

/** Light ticking of valves and gears. */
function addTick(out, rate, at, gain, rand, wrap) {
  let last = 0;
  for (let i = 0; i < rate * 0.004; i++) {
    let n = at + i;
    if (n >= out.length) {
      if (!wrap) break;
      n -= out.length;
    }
    const white = rand() * 2 - 1;
    out[n] += gain * (white - last) * Math.exp(-i / (rate * 0.0008));
    last = white;
  }
}

/** A ringing band-pass filter. For loops it runs twice, so the end flows into the start. */
function resonate(input, rate, freq, q, gain, out, wrap) {
  const w = (2 * Math.PI * freq) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const b = alpha / (1 + alpha);
  const a1 = (-2 * Math.cos(w)) / (1 + alpha);
  const a2 = (1 - alpha) / (1 + alpha);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let pass = wrap ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < input.length; i++) {
      const x = input[i];
      const y = b * (x - x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      if (pass) out[i] += y * gain;
    }
  }
}

function voice(bangs, ticks, rate, wrap, { rings }) {
  const out = new Float32Array(bangs.length);
  for (let i = 0; i < out.length; i++) out[i] = bangs[i] * 0.3;
  for (const [freq, q, gain] of rings) resonate(bangs, rate, freq, q, gain, out, wrap); // exhaust
  resonate(ticks, rate, 3800, 1.2, 0.5, out, wrap); // valve train
  // Soft clipping, like a loud exhaust
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 1.5) * 0.85;
  return out;
}

/** Seamless idle: a whole number of engine cycles that repeats without a click. */
export function renderIdle(rate, kind = 'twin', cycles = 40) {
  const engine = ENGINES[kind];
  const rand = random(7);
  const cycle = Math.round((rate * 120) / engine.idle);
  const bangs = new Float32Array(cycle * cycles);
  const ticks = new Float32Array(cycle * cycles);
  for (let c = 0; c < cycles; c++) {
    let angle = 0;
    engine.gaps.forEach((gap, cylinder) => {
      // No two bangs at idle are quite alike
      const jitter = Math.round((rand() - 0.5) * rate * 0.003);
      const gain = (cylinder ? 0.82 : 1) * (0.85 + rand() * 0.3);
      const at = (c * cycle + Math.round((angle / 720) * cycle) + jitter + bangs.length) % bangs.length;
      addBang(bangs, rate, at, gain * 0.62, engine.idle, rand, true);
      angle += gap;
    });
    for (let k = 0; k < 8; k++) {
      addTick(ticks, rate, c * cycle + Math.round((k / 8) * cycle), 0.05 + rand() * 0.04, rand, true);
    }
  }
  return voice(bangs, ticks, rate, true, engine);
}

/** Starter motor turning the engine over, the catch, a rev flare and the drop to idle. */
export function renderStart(rate, kind = 'twin') {
  const engine = ENGINES[kind];
  const rand = random(3);
  const length = Math.round(rate * START_SECONDS);
  const bangs = new Float32Array(length);
  const ticks = new Float32Array(length);

  let time = 0.75;
  for (let k = 0; time < START_SECONDS - 0.06; k++) {
    const rpm = rpmAt(engine, time);
    const load = 0.62 + Math.min(0.35, Math.max(0, rpm - engine.idle) / 6000);
    const gain = (k % 2 ? 0.82 : 1) * (0.9 + rand() * 0.2) * load;
    addBang(bangs, rate, Math.round(time * rate), gain, rpm, rand, false);
    for (let i = 0; i < 4; i++) addTick(ticks, rate, Math.round((time + (i * 15) / rpm) * rate), 0.06, rand, false);
    time += (engine.gaps[k % engine.gaps.length] / 720) * (120 / rpm);
  }
  // Compression strokes while the starter turns the engine
  for (const t of [0.16, 0.34, 0.5, 0.63]) addBang(bangs, rate, Math.round(t * rate), 0.22, 500, rand, false);

  const out = voice(bangs, ticks, rate, false, engine);

  // Electric starter: a gear whine that dips at every compression
  let phase = 0;
  for (let i = 0; i < rate * 0.9; i++) {
    const t = i / rate;
    const dip = 1 - 0.18 * Math.max(0, Math.sin(2 * Math.PI * 5.8 * t - 0.6));
    const freq = (330 + 160 * Math.min(1, t / 0.3)) * dip;
    phase += (2 * Math.PI * freq) / rate;
    const fade = Math.min(1, t / 0.04) * (t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.18));
    const whine = Math.sin(phase) + 0.5 * Math.sin(2.02 * phase) + 0.3 * Math.sin(5.1 * phase);
    out[i] += fade * dip * (0.09 * whine + 0.04 * (rand() - 0.5));
  }
  return out;
}
