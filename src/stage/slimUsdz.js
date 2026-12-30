/**
 * Makes an iPhone (.usdz) file smaller without a visible difference. Three's exporter saves every
 * picture as PNG and writes the shapes out as long text. Pictures with nothing see-through become
 * high quality JPEG, as in the .glb, and numbers lose the digits that are too fine to see.
 * The file stays bigger than a .glb: Apple's format allows no compression.
 */
import { unzipSync, strFromU8, strToU8 } from 'three/examples/jsm/libs/fflate.module.js';
import { pack } from './animateUsdz.js';

const QUALITY = 0.92;
// Significant digits kept: 5 is a tenth of a millimetre or finer on a part a metre from its origin
const DIGITS = { 'point3f[] points': 5, 'normal3f[] normals': 4, 'float2[] primvars:st': 5 };

const shortNumbers = (text) =>
  text.replace(/^(\s*)(int\[\] faceVertex\w+|point3f\[\] points|normal3f\[\] normals|float2\[\] primvars:st) = \[(.*)\]/gm,
    (all, indent, name, values) => {
      const digits = DIGITS[name];
      const short = digits ? values.replace(/-?\d+\.\d+(e[-+]?\d+)?/g, (n) => String(Number(Number(n).toPrecision(digits)))) : values;
      return `${indent}${name} = [${short.replace(/, /g, ',')}]`;
    });

/** The JPEG of an opaque PNG, or null where the PNG has to stay. */
async function asJpeg(png) {
  const image = await createImageBitmap(new Blob([png], { type: 'image/png' }));
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return null;
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', QUALITY));
  return blob && blob.size < png.length ? new Uint8Array(await blob.arrayBuffer()) : null;
}

export async function slimUsdz(usdz) {
  const files = unzipSync(usdz);
  let model = strFromU8(files['model.usda']);
  const slim = {};
  for (const [name, data] of Object.entries(files)) {
    if (name.startsWith('geometries/')) slim[name] = strToU8(shortNumbers(strFromU8(data)));
    else if (name.endsWith('.png')) {
      const jpeg = await asJpeg(data);
      const next = jpeg ? name.replace(/png$/, 'jpg') : name;
      if (jpeg) model = model.split(`@${name}@`).join(`@${next}@`);
      slim[next] = jpeg || data;
    } else slim[name] = data;
  }
  // The model's description has to stay the first file
  slim['model.usda'] = strToU8(model);
  return pack(slim);
}
