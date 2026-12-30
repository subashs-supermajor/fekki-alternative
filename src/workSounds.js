/**
 * Sounds for "See it work", made sample by sample, so no audio files are needed.
 *
 * A sound is a list of loops. A loop that goes with a movement lasts exactly as long as one
 * round of that movement (see rigs.js), so the two stay together. A sound that happens only once,
 * such as an engine being started, is marked `once`, and `delay` holds a sound back.
 */

const TAU = Math.PI * 2;
const clamp = (v) => Math.max(0, Math.min(1, v));

/** Rises from `from` to `to` with soft edges, silent outside. */
const during = (t, from, to, edge = 0.12) => clamp(Math.min((t - from) / edge, (to - t) / edge));

function noise(seed = 5) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s / 2147483647) * 2 - 1;
  };
}

/** A tone whose pitch and loudness may change. The pitch is nudged so the loop joins without a click. */
function tone(out, rate, freq, amp, shape = [1]) {
  const period = out.length / rate;
  let cycles = 0;
  for (let i = 0; i < out.length; i++) cycles += freq((i / out.length) * period) / rate;
  const fit = Math.max(1, Math.round(cycles)) / cycles;
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    phase += (TAU * freq(t) * fit) / rate;
    const a = amp(t);
    if (!a) continue;
    let v = 0;
    for (let h = 0; h < shape.length; h++) v += shape[h] * Math.sin(phase * (h + 1));
    out[i] += v * a;
  }
}

/** Hiss or rumble: noise with the highs taken off (`soft` near 1 keeps them). */
function rush(out, rate, soft, amp, seed) {
  const rand = noise(seed);
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    low += (rand() - low) * soft;
    out[i] += low * amp(i / rate);
  }
}

/** A knock: a door latch, a part coming to rest. */
function knock(out, rate, at, pitch, gain) {
  const rand = noise(11);
  const start = Math.round(at * rate);
  for (let i = 0; i < rate * 0.18; i++) {
    const t = i / rate;
    const v = Math.sin(TAU * pitch * t) * Math.exp(-t / 0.035) + rand() * 0.5 * Math.exp(-t / 0.006);
    out[(start + i) % out.length] += v * gain;
  }
}

/** A combustion engine: one thud and puff of exhaust for every firing. */
function engine(out, rate, firings, gain) {
  const period = out.length / rate;
  const count = Math.max(1, Math.round(period * firings));
  const rand = noise(7);
  for (let k = 0; k < count; k++) {
    const start = Math.round((k / count) * out.length);
    const strength = gain * (0.85 + 0.15 * rand()) * (k % 2 ? 0.8 : 1);
    let low = 0;
    for (let i = 0; i < rate * 0.07; i++) {
      const t = i / rate;
      low += (rand() - low) * 0.18;
      const v = Math.sin(TAU * 68 * t) * Math.exp(-t / 0.018) + low * 1.8 * Math.exp(-t / 0.012);
      out[(start + i) % out.length] += v * strength * Math.min(1, i / (rate * 0.002));
    }
  }
}

/** One loop, `seconds` long, filled by `paint`. */
const loop = (seconds, paint) => ({
  seconds,
  render(rate) {
    const out = new Float32Array(Math.round(seconds * rate));
    paint(out, rate);
    // Soft limit, so layers never crackle
    for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]) * 0.8;
    return out;
  },
});

/** An electric motor running steadily. */
const motor = (pitch, gain, hiss = 0.05) =>
  loop(2, (out, rate) => {
    tone(out, rate, () => pitch, () => gain, [1, 0.5, 0.25, 0.12]);
    tone(out, rate, () => pitch * 1.01, () => gain * 0.5);
    rush(out, rate, 0.35, () => hiss, 3);
  });

/** An electric drive whose pitch and loudness follow how fast something moves (0 to 1). */
const drive = (seconds, speed, pitch, gain) =>
  loop(seconds, (out, rate) => {
    tone(out, rate, (t) => pitch * (0.75 + 0.25 * speed(t)), (t) => gain * Math.sqrt(speed(t)), [1, 0.45, 0.3, 0.15]);
    rush(out, rate, 0.2, (t) => gain * 0.5 * speed(t), 9);
  });

/** A small click: a switch, a knob stopping. */
const click = (out, rate, at, gain) => knock(out, rate, at, 1900, gain);

/** Wet concrete: a low churn that swells once a turn, with stones tumbling in it. */
const churn = (out, rate) => {
  const period = out.length / rate;
  rush(out, rate, 0.035, (t) => 0.75 * (0.55 + 0.45 * Math.sin((TAU * t) / period)) ** 2, 51);
  rush(out, rate, 0.3, (t) => 0.1 * Math.max(0, Math.sin((TAU * 3 * t) / period)) ** 2, 53);
  const rand = noise(57);
  for (let k = 0; k < 60; k++) {
    knock(out, rate, ((rand() + 1) / 2) * period, 180 + 260 * Math.abs(rand()), 0.07);
  }
};

const ROLL = TAU / 1.6;
const rolling = (speed) => (out, rate) => rush(out, rate, 0.06, (t) => speed * Math.abs(Math.cos(1.6 * t)), 13);

const SOUNDS = {
  // Skid steer: diesel engine, hydraulics while the arms and bucket move
  loader: () => [
    loop(7, (out, rate) => {
      engine(out, rate, 26, 0.28);
      const work = (t) =>
        during(t, 0.4, 2.6) + during(t, 2.8, 3.6) + during(t, 4.0, 4.7) * 0.8 + during(t, 4.8, 6.6) * 0.6;
      tone(out, rate, (t) => 520 + 90 * during(t, 0.4, 2.6, 0.8), (t) => 0.07 * work(t), [1, 0.4, 0.3]);
      rush(out, rate, 0.45, (t) => 0.07 * work(t), 4);
      knock(out, rate, 3.62, 130, 0.3);
      knock(out, rate, 6.65, 75, 0.55);
    }),
  ],
  // Wardrobe: doors sweeping, then closing with a soft knock
  doors: () => [
    loop(TAU / 1.3, (out, rate) => {
      const speed = (t) => Math.abs(Math.sin(1.3 * t));
      rush(out, rate, 0.08, (t) => 0.22 * speed(t) ** 2, 21);
      tone(out, rate, (t) => 310 + 120 * speed(t), (t) => 0.018 * speed(t) ** 4, [1, 0.7, 0.5]);
      knock(out, rate, TAU / 1.3 - 0.09, 110, 0.5);
    }),
  ],
  desk: () => [drive(TAU / 1.1, (t) => Math.abs(Math.sin(1.1 * t)), 190, 0.17)],
  // Office chair: the seat bearing as it swivels, a click on the column, then the gas lift
  chair: () => [
    loop(10, (out, rate) => {
      rush(out, rate, 0.05, (t) => 0.4 * during(t, 0.2, 3, 0.6), 33);
      click(out, rate, 3.3, 0.3);
      rush(out, rate, 0.75, (t) => 0.16 * during(t, 5.2, 6.8, 0.25) + 0.12 * during(t, 7.8, 9.4, 0.25), 31);
      knock(out, rate, 9.42, 90, 0.35);
    }),
  ],
  // Fridge: the seal lets go, the compressor hums, the doors thud shut
  fridge: () => [
    loop(8, (out, rate) => {
      knock(out, rate, 0.32, 210, 0.4);
      rush(out, rate, 0.08, (t) => 0.3 * during(t, 0.35, 1.5, 0.3) + 0.3 * during(t, 5.9, 7.1, 0.3), 61);
      tone(out, rate, () => 100, (t) => 0.02 + 0.07 * during(t, 1, 6.5, 0.8), [1, 0.5, 0.25]);
      knock(out, rate, 7.15, 85, 0.7);
    }),
  ],
  // Dental chair: the lifting motor both ways, and the lamp switch
  dental: () => [
    loop(10, (out, rate) => {
      const run = (t) => during(t, 0.3, 2.8, 0.35) + during(t, 6.6, 9.1, 0.35);
      tone(out, rate, (t) => 150 + 60 * run(t), (t) => 0.13 * run(t), [1, 0.5, 0.3, 0.15]);
      rush(out, rate, 0.2, (t) => 0.06 * run(t), 63);
      click(out, rate, 3.1, 0.5);
      tone(out, rate, () => 1320, (t) => 0.025 * during(t, 3.15, 3.6, 0.1));
      click(out, rate, 6.3, 0.5);
      knock(out, rate, 9.15, 100, 0.25);
    }),
  ],
  microscope: () => [
    loop(4, (out, rate) => {
      const run = (t) => during(t, 0.3, 1.5, 0.2) + during(t, 2.2, 3.4, 0.2);
      tone(out, rate, () => 620, (t) => 0.05 * run(t), [1, 0.3]);
      click(out, rate, 0.25, 0.2);
      click(out, rate, 2.15, 0.2);
    }),
  ],
  // Mixer truck: diesel, the drum drive's whine and the concrete turning over
  mixer: () => [
    loop(2, (out, rate) => engine(out, rate, 22, 0.22)),
    loop(4, (out, rate) => (churn(out, rate), tone(out, rate, () => 130, () => 0.035, [1, 0.6, 0.4]))),
  ],
  turntable: () => [motor(120, 0.04, 0.02)],
  // A pedalled bicycle: chain, tyres and a faint hub motor
  cycle: () => {
    // Two pedal strokes: one turn of the crank at the speed it turns on screen
    const turn = TAU / 1.38;
    const stroke = (t) => 0.55 + 0.45 * Math.abs(Math.sin((TAU * t) / turn));
    return [
      loop(turn, (out, rate) => {
        // Chain rollers meeting the sprocket teeth
        const links = Math.round(turn * 13);
        for (let i = 0; i < links; i++) {
          const at = (i / links) * turn;
          knock(out, rate, at, i % 2 ? 2600 : 2100, 0.14 * stroke(at));
        }
        rush(out, rate, 0.12, (t) => 0.22 * stroke(t), 73);
        tone(out, rate, () => 540, (t) => 0.028 * stroke(t), [1, 0.4]);
      }),
    ];
  },
  // Washing machine: latch, door shut, then motor and water as the drum turns
  washer: () => [
    loop(9, (out, rate) => {
      knock(out, rate, 0.02, 900, 0.3);
      knock(out, rate, 4.2, 140, 0.55);
      const spin = (t) => clamp((t - 4.4) / 1.8) * during(t, 4.4, 8.95, 0.3);
      tone(out, rate, (t) => 70 + 170 * spin(t), (t) => 0.14 * spin(t), [1, 0.5, 0.3]);
      rush(out, rate, 0.14, (t) => spin(t) * (0.2 + 0.15 * Math.sin(TAU * 2 * t)), 41);
    }),
  ],
  petrolMower: () => [loop(2, (out, rate) => (engine(out, rate, 48, 0.3), rush(out, rate, 0.3, () => 0.06, 2))), loop(ROLL, rolling(0.25))],
  electricMower: () => [motor(155, 0.11, 0.12), loop(ROLL, rolling(0.25))],
  electricBlade: () => [motor(155, 0.11, 0.14)],
  truck: () => [loop(2, (out, rate) => engine(out, rate, 22, 0.38)), loop(ROLL, rolling(0.35))],
  mobility: () => [
    drive(ROLL, (t) => Math.abs(Math.cos(1.6 * t)), 240, 0.12),
    loop(ROLL, rolling(0.18)),
  ],
  drone: () => [
    loop(2, (out, rate) => {
      // Four rotors, each a little different, which gives the buzz its beat
      for (const f of [178, 183, 190, 197]) tone(out, rate, () => f, () => 0.055, [1, 0.8, 0.5, 0.35, 0.2]);
      rush(out, rate, 0.5, () => 0.08, 6);
    }),
  ],
  // Robot arm: servo whine for each swing, with the crackle of a welding torch
  robot: (length) => [
    drive(length / Math.max(1, Math.round(length / 1.6)), (t) => Math.abs(Math.sin((Math.PI * t) / 1.6)), 420, 0.09),
    loop(2, (out, rate) => {
      const rand = noise(17);
      let burst = 0;
      for (let i = 0; i < out.length; i++) {
        if (rand() > 0.9985) burst = 1;
        burst *= 0.992;
        out[i] += rand() * burst * 0.16;
      }
      tone(out, rate, () => 100, () => 0.03, [1, 0.6, 0.6, 0.4]);
    }),
  ],
  servo: () => [motor(210, 0.07, 0.03)],
  // Hammer drill: the rod slides out and clicks into the chuck, then the motor winds up and hammers
  drill: () => [
    loop(11, (out, rate) => {
      rush(out, rate, 0.5, (t) => 0.08 * (during(t, 0.3, 1.3, 0.2) + during(t, 9.8, 10.7, 0.2)), 81);
      knock(out, rate, 3.6, 800, 0.45);
      click(out, rate, 3.68, 0.35);
      const run = (t) => during(t, 3.9, 7.5, 0.55);
      const speed = (t) => clamp((t - 3.9) / 0.6) * clamp((7.5 - t) / 0.6);
      tone(out, rate, (t) => 120 + 260 * speed(t), (t) => 0.12 * run(t), [1, 0.6, 0.45, 0.3, 0.2]);
      tone(out, rate, (t) => 500 + 800 * speed(t), (t) => 0.03 * run(t));
      const hit = (t) => Math.max(0, Math.sin(TAU * 28 * t)) ** 6;
      rush(out, rate, 0.6, (t) => 0.42 * during(t, 4.5, 6.9, 0.3) * hit(t), 8);
      knock(out, rate, 7.8, 600, 0.35);
      knock(out, rate, 10.82, 500, 0.3);
    }),
  ],
  // Robot vacuum: a start beep, drive motors, suction while it is out, and a chime once docked
  vacuum: () => [
    loop(11, (out, rate) => {
      const beep = (at, pitch) => tone(out, rate, () => pitch, (t) => 0.12 * during(t, at, at + 0.14, 0.02), [1, 0.2]);
      beep(0.05, 880);
      beep(0.25, 1320);
      // Suction
      const suck = (t) => during(t, 0.4, 10.3, 0.7);
      tone(out, rate, (t) => 180 + 130 * suck(t), (t) => 0.055 * suck(t), [1, 0.5, 0.3, 0.2]);
      rush(out, rate, 0.3, (t) => 0.2 * suck(t), 71);
      // Drive wheels: out, turning on the spot, and back in
      const wheels = (t) => during(t, 0.6, 3.4, 0.25) + during(t, 3.8, 7.2, 0.25) + during(t, 7.6, 10.4, 0.25);
      tone(out, rate, (t) => 410 + 60 * during(t, 3.8, 7.2, 0.5), (t) => 0.045 * wheels(t), [1, 0.4, 0.2]);
      knock(out, rate, 10.42, 120, 0.4);
      beep(10.6, 1320);
      beep(10.78, 880);
    }),
  ],
  // Generator: the knob clicks round, the starter cranks, the engine catches and runs
  generator: () => [
    {
      ...loop(2, (out, rate) => {
        click(out, rate, 0.3, 0.3);
        click(out, rate, 1.05, 0.55);
        const crank = (t) => during(t, 1.15, 1.95, 0.08);
        tone(out, rate, (t) => 90 + 30 * Math.sin(TAU * 7 * t), (t) => 0.2 * crank(t), [1, 0.7, 0.5, 0.3]);
        rush(out, rate, 0.12, (t) => 0.3 * crank(t) * Math.abs(Math.sin(TAU * 7 * t)), 67);
      }),
      once: true,
    },
    {
      ...loop(2, (out, rate) => (engine(out, rate, 50, 0.34), tone(out, rate, () => 100, () => 0.05, [1, 0.5]))),
      delay: 2,
    },
  ],
  water: () => [
    loop(2, (out, rate) => {
      rush(out, rate, 0.55, () => 0.22, 23);
      rush(out, rate, 0.08, () => 0.2, 29);
    }),
  ],
  grill: () => [
    loop(2, (out, rate) => {
      rush(out, rate, 0.25, () => 0.16, 37);
      const rand = noise(43);
      for (let k = 0; k < 14; k++) knock(out, rate, ((rand() + 1) / 2) * 2, 2400, 0.04);
    }),
  ],
};

// Checked in order, against the product's name
const BY_NAME = [
  [/wash|laundry/, 'washer'],
  [/drone|quadcopter|uav/, 'drone'],
  [/dental|dentist/, 'dental'],
  [/microscope/, 'microscope'],
  [/mixer|concrete/, 'mixer'],
  [/robot|kuka/, 'robot'],
  [/skid|loader|excavator|digger|backhoe|bulldozer|^skid$/, 'loader'],
  [/trimmer|corded|electric mower/, 'electricBlade'],
  [/mower/, 'petrolMower'],
  [/truck|lorry|tractor/, 'truck'],
  [/mobility|wheel ?chair/, 'mobility'],
  [/vacuum/, 'vacuum'],
  [/drill/, 'drill'],
  [/generator/, 'generator'],
  [/fridge|refrigerator|freezer/, 'fridge'],
  [/bathroom|shower|bath ?tub/, 'water'],
  [/grill|barbecue/, 'grill'],
  [/wardrobe|closet|cupboard/, 'doors'],
  [/standing desk|desk/, 'desk'],
  [/office chair|swivel/, 'chair'],
];

/** The loops for a product, or null when it has no sound of its own (bikes use the engine start). */
export function soundFor(product) {
  const name = `${product.kind || product.name || ''}`.toLowerCase();
  if (product.id === 'ebike' || /e-?bike|bicycle|\bcycle/.test(name)) return SOUNDS.cycle();
  if (/bike|ktm|moto|scooter/.test(name)) return null;
  const length = product._rig?.length;
  // The built-in mower runs on a battery
  const kind =
    product.id === 'mower'
      ? 'electricBlade'
      : (BY_NAME.find(([names]) => names.test(name))?.[1] ?? (length ? 'servo' : 'turntable'));
  return SOUNDS[kind](length || 8);
}
