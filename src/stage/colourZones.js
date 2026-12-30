import * as T from 'three';

// Colour choices for imported models. Their colours often live inside a picture wrapped round the
// whole model, so the main colour is found by looking at the surface, and only that colour is swapped.

export const BODY_COLOURS = { Black: 0x1c1d20, Red: 0xb3190f, Blue: 0x1d4f9e, Green: 0x1f6b35, White: 0xe8e8e4 };
export const FRAME_COLOURS = { Silver: 0xb9bcc0, Bronze: 0x8a5a2b, Red: 0x9a1b12 };

// Parts that keep their own colour whatever the body is painted
const KEEP = /glass|windshield|windscreen|lens|lamp|light|indicator|tyre|tire|rubber|display|screen|mirror/i;
const BINS = 24;
const pictures = new WeakMap();
const recolours = new WeakMap(); // material -> which swap it wears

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
const dark = (c) => bright(c) < 0.07;
const middle = (list, value) => {
  const sorted = [...list].sort((a, b) => value(a.colour) - value(b.colour));
  const half = sorted.reduce((sum, s) => sum + s.area, 0) / 2;
  let run = 0;
  for (const s of sorted) if ((run += s.area) >= half) return s.colour;
  return [0.5, 0.5, 0.5];
};
const hexOf = (c) =>
  c.reduce((hex, v) => hex * 256 + Math.round(Math.min(1, Math.max(0, toSrgb(v))) * 255), 0);

/** Lets a material swap one of its colours, without touching the file's colours or pictures. */
function teach(material, zone, mode) {
  recolours.set(material, { zone, mode });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, zone);
    const head = `uniform vec3 zTo;uniform float zOn,zHue,zRef;
      vec3 zSwap(vec3 c){
        vec3 s=pow(max(c,0.),vec3(.4545));float hi=max(s.r,max(s.g,s.b)),d=hi-min(s.r,min(s.g,s.b));
        float sat=hi>0.?d/hi:0.,top=max(c.r,max(c.g,c.b));
        ${
          mode === 'hue'
            ? `float h=d>0.?(hi==s.r?mod((s.g-s.b)/d,6.):hi==s.g?(s.b-s.r)/d+2.:(s.r-s.g)/d+4.)/6.:0.;
        float far=abs(h-zHue);far=min(far,1.-far);
        float w=(1.-smoothstep(.07,.12,far))*smoothstep(.2,.45,sat);
        vec3 to=zTo*clamp(top/zRef,0.,1.5);`
            : mode === 'dark'
              ? `float w=1.-smoothstep(.07,.12,top);
        vec3 to=zTo*clamp(.45+.55*top/zRef,.3,1.3);`
              : `float w=1.-smoothstep(.35,.55,sat);
        vec3 to=zTo*clamp(top/zRef,.1,1.4);`
        }
        return mix(c,to,w*zOn);
      }`;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main', `${head}\nvoid main`)
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        material.diffuseColor=zSwap(material.diffuseColor);
        material.specularColor=zSwap(material.specularColor);`
      );
  };
  material.customProgramCacheKey = () => `zone-${mode}`;
  material.needsUpdate = true;
}

const newZone = (hue, ref) => ({
  zTo: { value: new T.Color() },
  zOn: { value: 0 },
  zHue: { value: hue },
  zRef: { value: Math.max(ref, 0.02) },
});

/**
 * Finds the body colour, and a separate dark frame if there is one, among the model's own meshes.
 * Returns { body: {zone, original}, frame: {zone, original} | null }.
 */
export function colourZones(group) {
  group.updateMatrixWorld(true);
  const found = new Map(); // material -> samples
  group.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.userData.file) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!material?.color || material.transparent || KEEP.test(`${mesh.name} ${material.name}`)) return;
    if (!found.has(material)) found.set(material, []);
    found.get(material).push(...samples(mesh, material));
  });
  const all = [...found.values()].flat();
  const total = all.reduce((sum, s) => sum + s.area, 0);
  if (!total) return null;
  const areaOf = (list, test) => list.reduce((sum, s) => sum + (!test || test(s.colour) ? s.area : 0), 0);

  const bins = new Array(BINS).fill(0);
  for (const s of all) if (chromatic(s.colour)) bins[Math.floor(hueSat(s.colour)[0] * BINS) % BINS] += s.area;
  const around = (i) => bins[(i + BINS - 1) % BINS] + bins[i] + bins[(i + 1) % BINS];
  let best = 0;
  for (let i = 1; i < BINS; i++) if (around(i) > around(best)) best = i;

  const body = new Set();
  let zone, original;
  if (around(best) > total * 0.1) {
    const hue = (best + 0.5) / BINS;
    const same = (c) => {
      const far = Math.abs(hueSat(c)[0] - hue);
      return chromatic(c) && Math.min(far, 1 - far) < 0.08;
    };
    const painted = all.filter((s) => same(s.colour));
    original = middle(painted, bright);
    zone = newZone(hueSat(original)[0], bright(original));
    for (const [material, list] of found) {
      if (areaOf(list, same) < areaOf(painted) * 0.02) continue;
      body.add(material);
      teach(material, zone, 'hue');
    }
  } else {
    // A grey, white or black product: paint its biggest material
    const [material, list] = [...found].sort((a, b) => areaOf(b[1]) - areaOf(a[1]))[0];
    original = middle(list, bright);
    zone = newZone(0, bright(original));
    body.add(material);
    teach(material, zone, 'grey');
  }

  const frames = [...found].filter(([m, list]) => !body.has(m) && areaOf(list, dark) > areaOf(list) * 0.7);
  let frame = null;
  const framed = frames.flatMap(([, list]) => list);
  if (areaOf(framed) > total * 0.08) {
    const colour = middle(framed, bright);
    frame = { zone: newZone(0, bright(colour)), original: hexOf(colour) };
    for (const [material] of frames) teach(material, frame.zone, 'dark');
  }
  return { body: { zone, original: hexOf(original) }, frame };
}

/** Gives the product its swatches, keeping a choice already made. */
export function offerColours(product, zones) {
  const list = (original, extra) => ({
    Original: original,
    ...Object.fromEntries(
      Object.entries(extra).filter(([, c]) =>
        [16, 8, 0].some((shift) => Math.abs(((c >> shift) & 255) - ((original >> shift) & 255)) > 45)
      )
    ),
  });
  product.colours = list(zones.body.original, BODY_COLOURS);
  if (!product.colours[product.colour]) product.colour = 'Original';
  if (zones.frame) {
    product.frames = list(zones.frame.original, FRAME_COLOURS);
    if (!product.frames[product.frame]) product.frame = 'Original';
  }
}

/** Puts the chosen colour on a zone; the original hex switches the swap off. */
export function wear(part, hex) {
  if (!part) return;
  part.zone.zOn.value = hex === undefined || hex === part.original ? 0 : 1;
  if (part.zone.zOn.value) part.zone.zTo.value.setHex(hex).convertSRGBToLinear();
}

// The colour swap above happens while drawing, so a model sent to a phone would lose it.
// bake() paints the same result into the copy's own colour and picture.

const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The same sum as zSwap in the shader, on one linear colour. Changes `c` itself. */
function swap(c, mode, { zTo, zOn, zHue, zRef }) {
  if (!zOn.value) return c;
  const top = Math.max(c[0], c[1], c[2]);
  const [hue, sat] = hueSat(c);
  let w, light;
  if (mode === 'hue') {
    let far = Math.abs(hue - zHue.value);
    far = Math.min(far, 1 - far);
    w = (1 - smooth(0.07, 0.12, far)) * smooth(0.2, 0.45, sat);
    light = Math.min(1.5, top / zRef.value);
  } else if (mode === 'dark') {
    w = 1 - smooth(0.07, 0.12, top);
    light = Math.min(1.3, Math.max(0.3, 0.45 + (0.55 * top) / zRef.value));
  } else {
    w = 1 - smooth(0.35, 0.55, sat);
    light = Math.min(1.4, Math.max(0.1, top / zRef.value));
  }
  const to = zTo.value;
  c[0] += (to.r * light - c[0]) * w;
  c[1] += (to.g * light - c[1]) * w;
  c[2] += (to.b * light - c[2]) * w;
  return c;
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
 * Writes what `material` shows in the studio into `copy`, which a phone can read: the chosen colour,
 * and any colour the file keeps in its reflection (phones would show those parts black).
 */
export function bake(material, copy) {
  const taught = recolours.get(material);
  const spec = material.specularColor;
  const tinted = !!spec && (spec.r !== spec.g || spec.g !== spec.b);
  if (!tinted && !taught?.zone.zOn.value) return;
  const paint = (c) => (taught ? swap(c, taught.mode, taught.zone) : c);
  const tint = material.color;
  const shine = (texel) =>
    paint([spec.r * 0.04 * texel[0], spec.g * 0.04 * texel[1], spec.b * 0.04 * texel[2]]);
  const mix = (surface, reflection) => {
    const c = paint([surface[0] * tint.r, surface[1] * tint.g, surface[2] * tint.b]);
    if (!tinted) return c;
    const s = shine(reflection);
    return [c[0] + s[0], c[1] + s[1], c[2] + s[2]];
  };

  const map = material.map?.image;
  const specMap = tinted ? material.specularColorMap?.image : null;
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
  if (tinted) {
    copy.specularColor.setRGB(1, 1, 1);
    copy.specularColorMap = null;
  }
}
