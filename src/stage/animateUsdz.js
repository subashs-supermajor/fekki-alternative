/**
 * Puts the assembly animation into an iPhone (.usdz) file. Apple's AR viewer is not a web page,
 * so it cannot show our buttons, but it does play an animation stored in the file. Three's
 * exporter writes still models only, so its transforms are swapped for timed ones here.
 */
import { unzipSync, zipSync, strFromU8, strToU8 } from 'three/examples/jsm/libs/fflate.module.js';

const FPS = 60;
const HOLD = 3; // seconds the finished product stays before the animation starts again

const matrix = (m) => {
  const e = m.elements;
  return `( ${[0, 4, 8, 12].map((i) => `(${e[i]}, ${e[i + 1]}, ${e[i + 2]}, ${e[i + 3]})`).join(', ')} )`;
};

/** USDZ is a zip in which the contents of every file start on a multiple of 64 bytes. */
export function pack(files) {
  let offset = 0;
  const aligned = {};
  for (const [name, data] of Object.entries(files)) {
    offset += 30 + name.length + 4; // zip header, and the header of the padding field
    const padding = (64 - (offset % 64)) % 64;
    aligned[name] = [data, { extra: { 12345: new Uint8Array(padding) } }];
    offset += padding + data.length;
  }
  return zipSync(aligned, { level: 0 });
}

/** `scene` must be the one the file was exported from, and `clip` the animation of its groups. */
export function animateUsdz(usdz, scene, clip) {
  const files = unzipSync(usdz);
  let text = strFromU8(files['model.usda']);
  const tracks = new Map(clip.tracks.map((t) => [t.name, t]));
  const samples = new Map(); // name in the file -> its timed transforms

  scene.traverse((group) => {
    const move = tracks.get(`${group.uuid}.position`);
    const size = tracks.get(`${group.uuid}.scale`);
    if (!move || !size) return;
    const position = group.position.clone();
    const scale = group.scale.clone();
    move.times.forEach((time, i) => {
      group.position.fromArray(move.values, i * 3);
      // A scale of exactly zero cannot be inverted, which the viewer needs for lighting
      group.scale.setScalar(Math.max(size.values[i * 3], 0.0001));
      group.updateMatrixWorld(true);
      for (const mesh of group.children) {
        const name = `Object_${mesh.id}`;
        if (!samples.has(name)) samples.set(name, []);
        samples.get(name).push(`        ${+(time * FPS).toFixed(3)}: ${matrix(mesh.matrixWorld)},`);
      }
    });
    group.position.copy(position);
    group.scale.copy(scale);
    group.updateMatrixWorld(true);
  });

  text = text.replace(/(def Xform "(Object_\d+)"[\s\S]*?matrix4d xformOp:transform)( = [^\n]*)/g, (all, head, name) =>
    samples.has(name) ? `${head}.timeSamples = {\n${samples.get(name).join('\n')}\n    }` : all,
  );
  text = text.replace(
    'metersPerUnit = 1',
    `metersPerUnit = 1\n    startTimeCode = 0\n    endTimeCode = ${Math.ceil((clip.duration + HOLD) * FPS)}\n    timeCodesPerSecond = ${FPS}\n    framesPerSecond = ${FPS}\n    autoPlay = true`,
  );
  files['model.usda'] = strToU8(text);
  return pack(files);
}
