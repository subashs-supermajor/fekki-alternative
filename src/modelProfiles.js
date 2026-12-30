import * as T from 'three';

/**
 * Hand-made settings for models whose mesh names don't say what each part is.
 * A profile is chosen by the material names inside the file. All positions are in
 * stage units (after the model is scaled and centred). The KTM faces +X.
 */
const KTM_DUKE = {
  needs: ['mat_glass.001', 'mat_glass.004', 'mat_lights.001', 'mat_cockpit'],
  // material name -> [role, glow strength, options]
  // solid: the lens itself turns solid when lit. pattern: glow follows the picture, so LED detail stays visible
  lights: {
    mat_lights: ['headLights', 0], // headlight unit: no glow of its own, the white LEDs below do the lighting
    mat_glass: ['backLights', 0.55], // tail light lens
    'mat_lights.001': ['backLights', 1.6, { pattern: true }], // tail light LED unit
    'mat_glass.004': ['frontIndicators', 1.3, { solid: true }],
    'mat_glass.001': ['backIndicators', 1.3, { solid: true }],
    mat_gauge: ['displays', 1.8, { pattern: true }],
  },
  // Lenses that have their own colour even when switched off
  tint: { mat_glass: { color: 0xc0160c, opacity: 0.7 } },
  // LED glow spots: [role, x, y, z, width, height, brightness (optional)]
  halos: [
    ['headLights', 0.56, 0.6, 0.05, 0.13, 0.13],
    ['headLights', 0.56, 0.6, -0.05, 0.13, 0.13],
    // white LED points, three in each lamp opening
    ...[-1, 1].flatMap((side) =>
      [
        [0.622, 0.043],
        [0.602, 0.04],
        [0.582, 0.034],
      ].map(([y, z]) => ['headLights', 0.566, y, z * side, 0.028, 0.017, 1.35])
    ),
    ['backLights', -0.56, 0.675, -0.016, 0.24, 0.1],
    ['frontIndicators', 0.385, 0.721, 0.112, 0.1, 0.07],
    ['frontIndicators', 0.385, 0.721, -0.118, 0.1, 0.07],
    ['backIndicators', -0.572, 0.609, 0.094, 0.1, 0.07],
    ['backIndicators', -0.568, 0.609, -0.128, 0.1, 0.07],
  ],
  // Brake and clutch fluid cups: pieces of the cockpit mesh that are see-through
  reservoirs: {
    material: 'mat_cockpit',
    cups: [
      { at: [0.33, 0.781, 0.103], size: [0.04, 0.035, 0.038] },
      { at: [0.328, 0.778, -0.126], size: [0.029, 0.027, 0.029] },
    ],
  },
};

const PROFILES = [KTM_DUKE];

export function findProfile(meshes) {
  const names = new Set(meshes.map((m) => m.material?.name));
  return PROFILES.find((p) => p.needs.every((n) => names.has(n))) || null;
}

/** Split off the connected pieces of a mesh that lie inside one of the cup boxes. */
export function splitCups(mesh, cups, toStage) {
  const geo = mesh.geometry;
  if (!geo.index) return null;
  const pos = geo.attributes.position;
  const index = geo.index.array;
  const parent = Array.from({ length: pos.count }, (_, i) => i);
  const find = (a) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  const seen = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    if (seen.has(key)) parent[find(i)] = find(seen.get(key));
    else seen.set(key, i);
  }
  for (let i = 0; i < index.length; i += 3) {
    parent[find(index[i])] = find(index[i + 1]);
    parent[find(index[i + 1])] = find(index[i + 2]);
  }
  const boxes = new Map();
  const v = new T.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const root = find(i);
    if (!boxes.has(root)) boxes.set(root, new T.Box3());
    boxes.get(root).expandByPoint(toStage(v.fromBufferAttribute(pos, i)));
  }
  const targets = cups.map(({ at, size }) =>
    new T.Box3().setFromCenterAndSize(new T.Vector3(...at), new T.Vector3(...size)).expandByScalar(0.002)
  );
  const rest = [];
  const cup = [];
  for (let i = 0; i < index.length; i += 3) {
    const box = boxes.get(find(index[i]));
    (targets.some((t) => t.containsBox(box)) ? cup : rest).push(index[i], index[i + 1], index[i + 2]);
  }
  if (!cup.length) return null;
  const part = (list) => {
    const g = geo.clone();
    g.setIndex(list);
    return g;
  };
  return { rest: part(rest), cup: part(cup) };
}

/** Brake fluid seen inside a cup. */
export function makeFluid({ at, size }) {
  const r = Math.min(size[0], size[2]) * 0.34;
  const h = size[1] * 0.45;
  const fluid = new T.Mesh(
    new T.CylinderGeometry(r, r, h, 24),
    new T.MeshStandardMaterial({ color: 0xc98a1c, roughness: 0.25 })
  );
  fluid.position.set(at[0], at[1] - size[1] * 0.18, at[2]);
  return fluid;
}

let glowMap;
/** Soft spot of light around an LED. Hidden until the light is switched on. */
export function makeHalo([, x, y, z, w, h]) {
  if (!glowMap) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    glowMap = new T.CanvasTexture(c);
  }
  const halo = new T.Sprite(
    new T.SpriteMaterial({ map: glowMap, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
  );
  halo.position.set(x, y, z);
  halo.scale.set(w, h, 1);
  halo.visible = false;
  halo.raycast = () => {}; // taps go to the part behind
  return halo;
}
