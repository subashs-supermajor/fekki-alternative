import { START_SECONDS, renderIdle, renderStart } from './engineSynth.js';

let audioCtx = null;
let activeNodes = [];

export function stopWorkAudio() {
  request++;
  for (const node of activeNodes) {
    try {
      node.stop?.();
      node.disconnect?.();
    } catch {}
  }
  activeNodes = [];
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

const buffers = {}; // engine kind -> its start and idle
let request = 0; // lets a stop cancel a start that is still waiting for the audio device

function makeBuffers(ctx, kind) {
  const toBuffer = (data) => {
    const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buffer.copyToChannel(data, 0);
    return buffer;
  };
  return { start: toBuffer(renderStart(ctx.sampleRate, kind)), idle: toBuffer(renderIdle(ctx.sampleRate, kind)) };
}

/** Electric start, rev flare and an idle that keeps running until stopped. No words are spoken. */
export async function playEngineStart(kind = 'twin') {
  stopWorkAudio();
  const mine = request;

  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    if (mine !== request) return;
    buffers[kind] ||= makeBuffers(audioCtx, kind);

    const now = audioCtx.currentTime + 0.02;
    const master = audioCtx.createGain();
    master.gain.value = 0.7;
    master.connect(audioCtx.destination);

    const play = (buffer, when, loop) => {
      const source = audioCtx.createBufferSource();
      const gain = audioCtx.createGain();
      source.buffer = buffer;
      source.loop = loop;
      source.connect(gain);
      gain.connect(master);
      source.start(when);
      activeNodes.push(source, gain);
      return gain.gain;
    };

    // Cross-fade from the start into the idle loop
    // Equal-power curves keep the volume level through the join
    const curve = (fn) => Float32Array.from({ length: 33 }, (_, i) => fn((i / 32) * (Math.PI / 2)));
    const join = now + START_SECONDS - 0.35;
    const start = play(buffers[kind].start, now, false);
    start.setValueCurveAtTime(curve(Math.cos), join, 0.35);
    const idle = play(buffers[kind].idle, join, true);
    idle.value = 0;
    idle.setValueCurveAtTime(curve(Math.sin), join, 0.35);
    activeNodes.push(master);

  } catch (err) {
    console.warn('Engine sound failed:', err);
  }
}

/** Loops of machine sound (see workSounds.js), played until stopWorkAudio. Call after playWorkVoice. */
export async function playWorkSound(loops) {
  const mine = request;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    if (mine !== request) return;

    const now = audioCtx.currentTime + 0.02;
    const master = audioCtx.createGain();
    // Kept under the spoken description, and faded in so it does not start with a bang
    master.gain.setValueAtTime(0, now);
    master.gain.linearRampToValueAtTime(0.55, now + 0.15);
    master.connect(audioCtx.destination);
    activeNodes.push(master);

    for (const { render, once = false, delay = 0 } of loops) {
      const data = render(audioCtx.sampleRate);
      const buffer = audioCtx.createBuffer(1, data.length, audioCtx.sampleRate);
      buffer.copyToChannel(data, 0);
      const source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.loop = !once;
      source.connect(master);
      source.start(now + delay);
      activeNodes.push(source);
    }
  } catch (err) {
    console.warn('Work sound failed:', err);
  }
}

export function playWorkVoice(text) {
  stopWorkAudio();
  if (text && 'speechSynthesis' in window) {
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  }
}
