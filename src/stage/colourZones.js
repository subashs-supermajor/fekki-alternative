import * as T from 'three';

// Imported models often keep their colour inside a picture wrapped round the whole model, or in the
// reflection. This finds a model's main colour, for its swatch, and keeps it on phones.

// Parts that are not counted towards the main colour
const KEEP = /glass|windshield|windscreen|lens|lamp|light|indicator|tyre|tire|rubber|display|screen|mirror/i;
const BINS = 24;
const pictures = new WeakMap();
const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Hue (0..1) and saturation of a linear colour, judged as the eye sees it. */
function hueSat([r, g, b]) {
  const R = toSrgb(r), G = toSrgb(g), B = toSrgb(b);
  const max = Math.max(R, G, B), d = max - Math.min(R, G, B);
  if (!d) return [0, 0];
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h / 6, d / max];
}

function reader(texture) {
  const image = texture?.image;
  if (!image?.width) return null;
  if (!pictures.has(image)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, 256, 256);
    pictures.set(image, ctx.getImageData(0, 0, 256, 256).data);
  }
  const data = pictures.get(image);
  return (u, v) => {
    const x = Math.min(255, Math.floor((u - Math.floor(u)) * 256));
    const y = Math.min(255, Math.floor((v - Math.floor(v)) * 256));
    const i = (y * 256 + x) * 4;
    return [toLinear(data[i] / 255), toLinear(data[i + 1] / 255), toLinear(data[i + 2] / 255)];
  };
}

/** Colour samples over a mesh's surface, each with the area it stands for. */
function samples(mesh, material) {
  const pos = mesh.geometry.attributes.position;
  const uv = mesh.geometry.attributes.uv;
  const index = mesh.geometry.index;
  const count = Math.floor((index ? index.count : pos.count) / 3);
  const step = Math.max(1, Math.floor(count / 2500));
  const map = uv && reader(material.map);
  const specMap = uv && reader(material.specularColorMap);
  const tint = material.color;
  const spec = material.specularColor;
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  const out = [];
  for (let t = 0; t < count; t += step) {
    const [i, j, k] = [0, 1, 2].map((n) => (index ? index.getX(t * 3 + n) : t * 3 + n));
    a.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(pos, j).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrixWorld);
    const area = (b.sub(a).cross(c.sub(a)).length() / 2) * step;
    const u = uv ? (uv.getX(i) + uv.getX(j) + uv.getX(k)) / 3 : 0;
    const v = uv ? (uv.getY(i) + uv.getY(j) + uv.getY(k)) / 3 : 0;
    let colour = map ? map(u, v) : [1, 1, 1];
    colour = [colour[0] * tint.r, colour[1] * tint.g, colour[2] * tint.b];
    // Some models keep their colour in the reflection rather than the surface
    if (spec && (spec.r !== spec.b || spec.g !== spec.b)) {
      const texel = specMap ? specMap(u, v) : [1, 1, 1];
      const shine = [spec.r * 0.04 * texel[0], spec.g * 0.04 * texel[1], spec.b * 0.04 * texel[2]];
      if (hueSat(shine)[1] > hueSat(colour)[1]) colour = shine;
    }
    out.push({ area, colour });
  }
  return out;
}

const bright = (c) => Math.max(...c);
const chromatic = (c) => bright(c) > 0.03 && hueSat(c)[1] > 0.45;
const middle = (list, value) => {
  const sorted = [...list].sort((a, b) => value(a.colour) - value(b.colour));
  const half = sorted.reduce((sum, s) => sum + s.area, 0) / 2;
  let run = 0;
  for (const s of sorted) if ((run += s.area) >= half) return s.colour;
  return [0.5, 0.5, 0.5];
};
const hexOf = (c) =>
  c.reduce((hex, v) => hex * 256 + Math.round(Math.min(1, Math.max(0, toSrgb(v))) * 255), 0);

/** The colour a model mostly is, as a number like 0xb3190f. A colourful one wins over grey trim. */
export function mainColour(scene) {
  scene.updateMatrixWorld(true);
  const found = new Map(); // material -> samples
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!material?.color || material.transparent || KEEP.test(`${mesh.name} ${material.name}`)) return;
    if (!found.has(material)) found.set(material, []);
    found.get(material).push(...samples(mesh, material));
  });
  const all = [...found.values()].flat();
  const total = all.reduce((sum, s) => sum + s.area, 0);
  if (!total) return 0xd8d8d6;

  const bins = new Array(BINS).fill(0);
  for (const s of all) if (chromatic(s.colour)) bins[Math.floor(hueSat(s.colour)[0] * BINS) % BINS] += s.area;
  const around = (i) => bins[(i + BINS - 1) % BINS] + bins[i] + bins[(i + 1) % BINS];
  let best = 0;
  for (let i = 1; i < BINS; i++) if (around(i) > around(best)) best = i;
  if (around(best) <= total * 0.1) {
    // A grey, white or black product: its biggest material
    const area = (list) => list.reduce((sum, s) => sum + s.area, 0);
    return hexOf(middle([...found.values()].sort((a, b) => area(b) - area(a))[0], bright));
  }
  const hue = (best + 0.5) / BINS;
  const same = (c) => {
    const far = Math.abs(hueSat(c)[0] - hue);
    return chromatic(c) && Math.min(far, 1 - far) < 0.08;
  };
  return hexOf(middle(all.filter((s) => same(s.colour)), bright));
}

/** A picture's pixels at the given size. */
function pixels(image, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (image) ctx.drawImage(image, 0, 0, w, h);
  return { canvas, ctx, data: image ? ctx.getImageData(0, 0, w, h) : ctx.createImageData(w, h) };
}

/**
 * Writes what `material` shows in the studio into `copy`, which a phone can read: any colour the
 * file keeps in its reflection (phones would show those parts black).
 */
export function bake(material, copy) {
  const spec = material.specularColor;
  if (!spec || (spec.r === spec.g && spec.g === spec.b)) return;
  const tint = material.color;
  const shine = (texel) => [spec.r * 0.04 * texel[0], spec.g * 0.04 * texel[1], spec.b * 0.04 * texel[2]];
  const mix = (surface, reflection) => {
    const c = [surface[0] * tint.r, surface[1] * tint.g, surface[2] * tint.b];
    const s = shine(reflection);
    return [c[0] + s[0], c[1] + s[1], c[2] + s[2]];
  };

  const map = material.map?.image;
  const specMap = material.specularColorMap?.image || null;
  if (!map && !specMap) {
    copy.color.setRGB(...mix([1, 1, 1], [1, 1, 1]).map((v) => Math.min(1, v)));
  } else {
    const w = Math.min(1024, Math.max(map?.width || 0, specMap?.width || 0));
    const h = Math.min(1024, Math.max(map?.height || 0, specMap?.height || 0));
    const base = pixels(map, w, h);
    const gleam = specMap ? pixels(specMap, w, h).data.data : null;
    const d = base.data.data;
    const linear = Array.from({ length: 256 }, (_, v) => toLinear(v / 255));
    // Many pixels repeat, so each pair of colours is worked out once
    const seen = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const key =
        (map ? (d[i] << 16) | (d[i + 1] << 8) | d[i + 2] : 0) * 16777216 +
        (gleam ? (gleam[i] << 16) | (gleam[i + 1] << 8) | gleam[i + 2] : 0);
      let out = seen.get(key);
      if (!out) {
        const surface = map ? [linear[d[i]], linear[d[i + 1]], linear[d[i + 2]]] : [1, 1, 1];
        const reflection = gleam ? [linear[gleam[i]], linear[gleam[i + 1]], linear[gleam[i + 2]]] : [1, 1, 1];
        out = mix(surface, reflection).map((v) => Math.round(toSrgb(Math.min(1, v)) * 255));
        seen.set(key, out);
      }
      d[i] = out[0];
      d[i + 1] = out[1];
      d[i + 2] = out[2];
      if (!map) d[i + 3] = 255;
    }
    base.ctx.putImageData(base.data, 0, 0);
    const source = material.map || material.specularColorMap;
    const texture = new T.CanvasTexture(base.canvas);
    for (const key of ['flipY', 'wrapS', 'wrapT', 'encoding']) texture[key] = source[key];
    texture.offset.copy(source.offset);
    texture.repeat.copy(source.repeat);
    copy.map = texture;
    copy.color.setRGB(1, 1, 1);
  }
  copy.specularColor.setRGB(1, 1, 1);
  copy.specularColorMap = null;
}
