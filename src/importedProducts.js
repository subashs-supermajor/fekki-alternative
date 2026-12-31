import * as T from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import { findProfile, makeFluid, makeHalo, splitCups } from './modelProfiles.js';
import { animationRig, findRig } from './rigs.js';

const DB_NAME = 'product_demos_db';
const STORE = 'models';
const loader = new GLTFLoader();
const TINT_DEPTH = 2.2; // 1 = colour exactly as in the file, higher = deeper

// Support older GLB/GLTF models (e.g. Sketchfab) using KHR_materials_pbrSpecularGlossiness.
// Diffuse and specular are kept apart, as in the file: many of these models hold a part's colour
// in the specular channel, with a black diffuse colour or a black area of a texture
loader.register((parser) => {
  const specGloss = (materialIndex) =>
    parser.json.materials?.[materialIndex]?.extensions?.KHR_materials_pbrSpecularGlossiness;

  return {
    name: 'KHR_materials_pbrSpecularGlossiness',
    getMaterialType(materialIndex) {
      return specGloss(materialIndex) ? T.MeshPhysicalMaterial : null;
    },
    extendMaterialParams(materialIndex, materialParams) {
      const sg = specGloss(materialIndex);
      if (!sg) return Promise.resolve();

      const pending = [];
      const df = sg.diffuseFactor || [1, 1, 1, 1];
      const sf = sg.specularFactor || [1, 1, 1];

      // The stronger the reflection, the less light is left for the diffuse colour
      materialParams.color = new T.Color(df[0], df[1], df[2]).multiplyScalar(1 - Math.max(...sf));
      materialParams.metalness = 0;
      // three.js reflects 0.04 * specularColor (ior 1.5), so scale up to get the file's value
      // The studio's tone mapping pales tinted reflections, so deepen the tint. Greys are unchanged
      const peak = Math.max(...sf) || 1;
      const low = Math.min(...sf);
      // The weakest channel is lowered most, so yellow gets richer without turning orange
      const deep = sf.slice(0, 3).map((v) => peak * (v / peak) ** (v === low ? TINT_DEPTH : 1.15));
      materialParams.specularColor = new T.Color(...deep).multiplyScalar(1 / 0.04);
      materialParams.opacity = df[3] ?? 1;

      const gloss = sg.glossinessFactor ?? 1;
      materialParams.roughness = Math.max(0.15, Math.min(1, 1 - gloss));

      if (sg.diffuseTexture) {
        pending.push(parser.assignTexture(materialParams, 'map', sg.diffuseTexture, T.sRGBEncoding));
      }
      if (sg.specularGlossinessTexture) {
        pending.push(
          parser.assignTexture(materialParams, 'specularColorMap', sg.specularGlossinessTexture, T.sRGBEncoding)
        );
      }

      // A lamp that glows without its own glow picture would be a flat patch: let the lens picture shape the glow
      const def = parser.json.materials[materialIndex];
      if (sg.specularGlossinessTexture && !def.emissiveTexture && def.emissiveFactor?.some((v) => v > 0)) {
        pending.push(
          parser.assignTexture(materialParams, 'emissiveMap', sg.specularGlossinessTexture, T.sRGBEncoding)
        );
      }

      return Promise.all(pending);
    },
  };
});

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function parseGltfBuffer(buffer) {
  return new Promise((resolve, reject) => {
    loader.parse(buffer, '', resolve, reject);
  });
}

/**
 * The space the model really takes up. Every vertex is measured, because the quick box of a tilted
 * part reaches below it, and a skinned mesh is drawn where its bones put it, not where it is stored.
 */
function meshBoxes(scene) {
  const boxes = [];
  const v = new T.Vector3();
  scene.traverse((obj) => {
    if (!obj.isMesh) return;
    if (!obj.isSkinnedMesh) return boxes.push(new T.Box3().expandByObject(obj, true));
    obj.skeleton.update();
    const box = new T.Box3();
    for (let i = 0; i < obj.geometry.attributes.position.count; i++) {
      v.fromBufferAttribute(obj.geometry.attributes.position, i);
      obj.boneTransform(i, v);
      box.expandByPoint(v.applyMatrix4(obj.matrixWorld));
    }
    boxes.push(box);
  });
  return boxes;
}

/** A mesh collapsed to a point cannot be seen, but would pull the model's centre towards it. */
function splitSpecks(boxes) {
  const spans = boxes.map((b) => b.getSize(new T.Vector3()).length());
  const smallest = Math.max(0, ...spans) * 0.002;
  return { seen: boxes.filter((b, i) => spans[i] > smallest), specks: spans.some((s) => s <= smallest) };
}

function realBox(scene) {
  const box = new T.Box3();
  for (const part of splitSpecks(meshBoxes(scene)).seen) box.union(part);
  return box;
}

/** Normalize a loaded GLTF scene to ~1.6m max dimension, centered on XZ and resting at y = 0. */
export function analyzeGltfScene(scene) {
  scene.updateMatrixWorld(true);
  const rawBox = realBox(scene);
  const rawSize = rawBox.getSize(new T.Vector3());
  const rawCenter = rawBox.getCenter(new T.Vector3());
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);
  const normScale = 1.6 / maxDim;

  const meshes = [];
  let idx = 0;
  scene.traverse((obj) => {
    if (!obj.isMesh) return;
    idx += 1;
    const label = (obj.name || obj.parent?.name || `Part ${idx}`).replace(/[_-]+/g, ' ').trim();
    const id = `part${idx}`;

    // Compute world-space bounding box center for auto-explode
    obj.updateWorldMatrix(true, false);
    const b = new T.Box3().setFromObject(obj);
    const c = b.getCenter(new T.Vector3());
    const rel = c.sub(rawCenter).multiplyScalar(normScale);
    const dir = rel.length() > 0.02 ? rel.clone().normalize().multiplyScalar(0.35) : new T.Vector3(0, 0.25, 0);

    meshes.push({
      id,
      meshIndex: idx - 1,
      t: label || `Part ${idx}`,
      code: `IMP-${String(idx).padStart(2, '0')}`,
      d: '',
      e: [Number(dir.x.toFixed(2)), Number(Math.max(0, dir.y).toFixed(2)), Number(dir.z.toFixed(2))],
    });
  });

  const height = rawSize.y * normScale;
  return {
    normScale,
    offset: [-rawCenter.x, -rawBox.min.y, -rawCenter.z],
    size: {
      x: Number((rawSize.x * normScale).toFixed(2)),
      y: Number(height.toFixed(2)),
      z: Number((rawSize.z * normScale).toFixed(2)),
    },
    view: {
      at: [0, Number((height * 0.5).toFixed(2)), 0],
      d: 3.1,
      az: 0.55,
      el: 0.28,
    },
    parts: meshes,
  };
}

/** Build a product object compatible with Viewer and createStage from a stored record + parsed GLTF. */
export function hydrateProduct(record, gltf) {
  const { parts } = record;
  // Skinned models saved earlier were measured wrongly, so measure them again
  let skinned = false;
  gltf.scene.traverse((obj) => (skinned ||= Boolean(obj.isSkinnedMesh)));
  gltf.scene.updateMatrixWorld(true);
  // Centring saved with an older import is measured again where it could be off
  if (skinned || splitSpecks(meshBoxes(gltf.scene)).specks) {
    const fresh = analyzeGltfScene(gltf.scene);
    record = { ...record, ...fresh, parts, view: { ...record.view, ...(skinned ? fresh.view : { at: fresh.view.at }) } };
  }
  const { normScale, offset } = record;
  const catText = `${record.make || ''} ${record.name || ''}`.toLowerCase();
  const workMode = /skid|loader|excavator|caterpillar|cat|digger|tractor|backhoe|bulldozer/.test(catText)
    ? 'loader'
    : /chair|stool|swivel|office/.test(catText) && !/dental|dentist|mobility|wheel ?chair|massage|recliner|dining/.test(catText)
    ? 'chair'
    : /wardrobe|cabinet|cupboard|closet|dresser|locker|almirah/.test(catText)
    ? 'wardrobe'
    : /bike|ktm|moto|car|auto|vehicle|scooter|truck/.test(catText)
    ? 'vehicle'
    : /fridge|washer|oven|microwave|fan|ac|appliance|blender|coffee|grill|mower/.test(catText)
    ? 'appliance'
    : /table|desk|sofa|bed|drawer|furniture|shelf/.test(catText)
    ? 'furniture'
    : 'showcase';

  const roleMap = {
    frontIndicators: [],
    backIndicators: [],
    headLights: [],
    backLights: [],
    displays: [],
    spinners: [],
    movers: [],
    doors: [],
    chairSeats: [],
    loaderArms: [],
    loaderBuckets: [],
    wheelPivots: [],
  };
  const wheelAxis = record.size && record.size.x > record.size.z ? 'z' : 'x';

  parts.forEach((p) => {
    const label = `${p.t || ''} ${p.d || ''}`.toLowerCase();
    if (/indicator|blinker|turn|signal/.test(label)) {
      if (/rear|back|tail/.test(label) || p.e[2] < 0) roleMap.backIndicators.push(p.id);
      else roleMap.frontIndicators.push(p.id);
    }
    else if (/display|screen|dash|speedo|meter/.test(label)) roleMap.displays.push(p.id);
    else if (/headlight|front_light|drl/.test(label)) roleMap.headLights.push(p.id);
    else if (/taillight|tail_light|rear_light|brake_light|backlight/.test(label)) roleMap.backLights.push(p.id);
    else if (/lamp|light|led|burner|heater/.test(label)) {
      if (p.e[2] < 0) roleMap.backLights.push(p.id);
      else roleMap.headLights.push(p.id);
    }
    else if (/fan|blade|rotor|drum|spinner/.test(label)) roleMap.spinners.push(p.id);
    // Only furniture and appliances slide these: a vehicle's cab door must stay where it is
    else if (/furniture|wardrobe|appliance/.test(workMode) && /drawer|door|lid|hinge/.test(label)) {
      roleMap.movers.push(p.id);
    }
  });

  const worksDesc =
    workMode === 'vehicle'
      ? 'Self-starts the engine with background voice, lights the display and blinks the front and rear indicators.'
      : workMode === 'loader'
      ? 'Lifts the front arm and tilts the bucket as if excavating.'
      : workMode === 'chair'
      ? 'Rotates the seat and adjusts the height up and down.'
      : workMode === 'wardrobe'
      ? 'Opens the doors and drawers to show the interior.'
      : workMode === 'appliance'
      ? 'Runs moving parts, illuminates indicators and narrates the operation.'
      : workMode === 'furniture'
      ? 'Demonstrates moving sections and highlights key components.'
      : 'Highlights active components with voice explanation.';

  const product = {
    id: record.id,
    name: record.title || record.name,
    // The name it was imported under: the movement, sound and added parts are chosen from it
    kind: record.name,
    shares: record.shares || {},
    guide: record.guide || null,
    line: record.line,
    make: record.make || 'Imported',
    workMode,
    size: record.size || null,
    imported: true,
    normScale: record.normScale,
    photo: record.photo,
    view: record.view,
    apart: 1.35,
    scale: 1,
    colour: 'Default',
    colours: { Default: 0xd8d8d6 },
    works: record.works || worksDesc,
    why: record.why || ['Imported directly as a 3D model and mapped into interactive parts.'],
    parts,
    build(P) {
      // Unlike a plain copy, this one gives skinned meshes a skeleton of their own
      const root = cloneSkinned(gltf.scene);
      root.updateMatrixWorld(true);

      const rawMeshes = [];
      root.traverse((obj) => {
        if (obj.isMesh) rawMeshes.push(obj);
      });

      // Marks the file's own meshes, apart from anything a rig adds, for the colour choices
      for (const mesh of rawMeshes) mesh.userData.file = true;

      const profile = findProfile(rawMeshes);
      const glow = {}; // part id -> strength
      const halos = [];
      if (profile) for (const list of Object.values(roleMap)) list.length = 0;
      product._lights = { profile, glow, halos };

      // A model with its own hand-made movement uses that instead of the guesses below
      const rig = profile
        ? null
        : findRig(rawMeshes, record.name || '', offset, normScale) || animationRig(gltf, root, offset, normScale);
      product._rig = rig;
      // A movement that happens on one side turns the camera to that side
      if (rig?.view) Object.assign(product.view, rig.view);
      if (rig) {
        for (const list of [roleMap.movers, roleMap.spinners, roleMap.displays]) list.length = 0;
        if (!record.works) product.works = rig.desc;
        rawMeshes.forEach((mesh, i) => {
          const partDef = parts[i] || parts[0];
          if (!partDef) return;
          const piece = mesh.clone();
          mesh.matrixWorld.decompose(piece.position, piece.quaternion, piece.scale);
          piece.matrixAutoUpdate = true;
          P(partDef.id).attach(rig.place(mesh, piece));
        });
        return;
      }

      // Pass 1: measure every mesh in normalized stage coordinates
      const meshMeta = rawMeshes.map((mesh, i) => {
        const partDef = parts[i] || parts[0];
        const mNames = (Array.isArray(mesh.material) ? mesh.material : [mesh.material])
          .map((m) => m?.name || '')
          .join(' ');
        const fullLabel = `${mesh.name || ''} ${mNames}`.toLowerCase();
        const lowLbl = `${fullLabel} ${(partDef?.t || '').toLowerCase()}`;
        mesh.updateWorldMatrix(true, false);
        const wb = new T.Box3().setFromObject(mesh);
        const wMin = wb.min.clone().add(new T.Vector3(...offset)).multiplyScalar(normScale);
        const wMax = wb.max.clone().add(new T.Vector3(...offset)).multiplyScalar(normScale);
        const wc = wMin.clone().add(wMax).multiplyScalar(0.5);
        const ws = wMax.clone().sub(wMin);
        return { mesh, partDef, fullLabel, lowLbl, wMin, wMax, wc, ws, maxDim: Math.max(ws.x, ws.y, ws.z) };
      });

      const modelBox = new T.Box3();
      meshMeta.forEach((m) => {
        modelBox.expandByPoint(m.wMin);
        modelBox.expandByPoint(m.wMax);
      });
      const modelH = Math.max(0.1, modelBox.max.y - modelBox.min.y);

      // Loader kinematics: compute shared arm shoulder pivot (PV) and bucket pin (BK)
      let loaderInfo = null;
      if (workMode === 'loader') {
        const armBox = new T.Box3();
        const bucketBox = new T.Box3();
        meshMeta.forEach((m) => {
          if (/bucket|shovel|scoop|edge|teeth/.test(m.lowLbl)) {
            bucketBox.expandByPoint(m.wMin);
            bucketBox.expandByPoint(m.wMax);
          } else if (/arm|boom|lift/.test(m.lowLbl)) {
            armBox.expandByPoint(m.wMin);
            armBox.expandByPoint(m.wMax);
          }
        });
        if (!bucketBox.isEmpty()) {
          const bc = bucketBox.getCenter(new T.Vector3());
          const fwdAxis = Math.abs(bc.x) >= Math.abs(bc.z) ? 'x' : 'z';
          const fwdSign = bc[fwdAxis] >= 0 ? 1 : -1;
          const rotAxis = fwdAxis === 'x' ? 'z' : 'x';
          const liftSign = fwdAxis === 'x' ? fwdSign : -fwdSign;
          const ab = armBox.isEmpty() ? modelBox : armBox;
          const pvX = fwdAxis === 'x' ? (fwdSign > 0 ? ab.min.x + 0.08 : ab.max.x - 0.08) : 0;
          const pvZ = fwdAxis === 'z' ? (fwdSign > 0 ? ab.min.z + 0.08 : ab.max.z - 0.08) : 0;
          const pvY = ab.max.y - 0.08;
          const bkX = fwdAxis === 'x' ? (fwdSign > 0 ? bucketBox.min.x + 0.04 : bucketBox.max.x - 0.04) : bc.x;
          const bkZ = fwdAxis === 'z' ? (fwdSign > 0 ? bucketBox.min.z + 0.04 : bucketBox.max.z - 0.04) : bc.z;
          const bkY = bucketBox.min.y + (bucketBox.max.y - bucketBox.min.y) * 0.35;
          loaderInfo = {
            pv: new T.Vector3(pvX, pvY, pvZ),
            bk: new T.Vector3(bkX, bkY, bkZ),
            fwdAxis,
            rotAxis,
            liftSign,
          };
          roleMap.loaderMeta = loaderInfo;
        }
      }

      // Chair kinematics: find shared upper seat center
      const chairUpperMeta =
        workMode === 'chair'
          ? meshMeta.filter((m) => !/base|wheel|caster|leg|foot|star|piston|cylinder/.test(m.lowLbl) && m.wc.y > modelH * 0.28)
          : [];
      const chairCenter = new T.Vector3();
      if (chairUpperMeta.length) {
        const cb = new T.Box3();
        chairUpperMeta.forEach((m) => {
          cb.expandByPoint(m.wMin);
          cb.expandByPoint(m.wMax);
        });
        cb.getCenter(chairCenter);
      }

      meshMeta.forEach(({ mesh, partDef, fullLabel, lowLbl, wc, ws, maxDim }) => {
        if (!partDef) return;
        if (profile) {
          const [role, strength, options] = profile.lights[mesh.material.name] || [];
          if (role) {
            roleMap[role].push(partDef.id);
            glow[partDef.id] = { strength, solid: options?.solid };
          }
        } else if (/indicator|blinker|turn|signal/.test(fullLabel)) {
          const isBack = /rear|back|tail/.test(fullLabel) || partDef.e[2] < 0;
          const targetArr = isBack ? roleMap.backIndicators : roleMap.frontIndicators;
          if (!targetArr.includes(partDef.id)) targetArr.push(partDef.id);
        } else if (/display|screen|dash|speedo|meter/.test(fullLabel)) {
          if (!roleMap.displays.includes(partDef.id)) roleMap.displays.push(partDef.id);
        } else if (/headlight|front_light|drl/.test(fullLabel)) {
          if (!roleMap.headLights.includes(partDef.id)) roleMap.headLights.push(partDef.id);
        } else if (/taillight|tail_light|rear_light|brake_light|backlight/.test(fullLabel)) {
          if (!roleMap.backLights.includes(partDef.id)) roleMap.backLights.push(partDef.id);
        } else if (/lamp|light|led/.test(fullLabel)) {
          const targetArr = partDef.e[2] < 0 ? roleMap.backLights : roleMap.headLights;
          if (!targetArr.includes(partDef.id)) targetArr.push(partDef.id);
        } else if (workMode === 'vehicle') {
          const firstMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          const isWhiteOrGlass =
            firstMat &&
            !firstMat.map &&
            ((firstMat.color && firstMat.color.r > 0.8 && firstMat.color.g > 0.8 && firstMat.color.b > 0.8) ||
              firstMat.transparent ||
              firstMat.transmission > 0);
          if (isWhiteOrGlass && maxDim > 0.04 && maxDim < 0.35 && wc.y > 0.4) {
            if (Math.abs(wc.x) > 0.09) {
              const targetArr = wc.z < 0 ? roleMap.backIndicators : roleMap.frontIndicators;
              if (!targetArr.includes(partDef.id)) targetArr.push(partDef.id);
            } else {
              const targetArr = wc.z < 0 ? roleMap.backLights : roleMap.headLights;
              if (!targetArr.includes(partDef.id)) targetArr.push(partDef.id);
            }
          }
        }

        const axleAxis = ws.x < ws.z ? 'x' : 'z';
        const thinDim = axleAxis === 'x' ? ws.x : ws.z;
        const longDim = axleAxis === 'x' ? ws.z : ws.x;
        const isCircularWheelShape =
          maxDim > 0.26 &&
          wc.y < 0.44 &&
          Math.abs(ws.y - longDim) / Math.max(ws.y, longDim, 0.001) < 0.22 &&
          thinDim / Math.max(longDim, 0.001) < 0.6 &&
          (axleAxis === 'x' ? Math.abs(wc.z) > 0.25 : Math.abs(wc.x) > 0.25);
        const notExcluded = !/caliper|guard|fender|mudguard|exhaust|muffler|fork|swingarm|chain|stand|peg/.test(lowLbl);
        const isWheel =
          workMode === 'vehicle' &&
          notExcluded &&
          (/wheel|tire|tyre|rim/.test(fullLabel) ||
            /wheel|tire|tyre|rim/.test((partDef.t || '').toLowerCase()) ||
            isCircularWheelShape);

        const cloned = mesh.clone();
        mesh.matrixWorld.decompose(cloned.position, cloned.quaternion, cloned.scale);
        cloned.matrixAutoUpdate = true;

        const inner = new T.Group();
        inner.position.set(offset[0], offset[1], offset[2]);
        inner.add(cloned);

        const isLoaderArm = loaderInfo && /arm|boom|lift/.test(lowLbl) && !/cylinder/.test(lowLbl);
        const isLoaderBucket = loaderInfo && /bucket|shovel|scoop|edge|teeth/.test(lowLbl);
        const isChairUpper = workMode === 'chair' && !/base|wheel|caster|leg|foot|star|piston|cylinder/.test(lowLbl) && wc.y > modelH * 0.28;
        const isDoor = workMode === 'wardrobe' && /door|shutter|flap/.test(lowLbl);
        const isDrawer = (workMode === 'wardrobe' || workMode === 'furniture') && /drawer|tray/.test(lowLbl);

        if (isWheel) {
          const pivot = new T.Group();
          pivot.position.set(wc.x, wc.y, wc.z);
          const holder = new T.Group();
          holder.position.set(-wc.x, -wc.y, -wc.z);
          const scaled = new T.Group();
          scaled.scale.setScalar(normScale);
          scaled.add(inner);
          holder.add(scaled);
          pivot.add(holder);
          roleMap.wheelPivots.push({ pivot, axis: axleAxis });
          P(partDef.id).attach(pivot);
        } else if (isLoaderArm) {
          const { pv } = loaderInfo;
          const pivot = new T.Group();
          pivot.position.copy(pv);
          const holder = new T.Group();
          holder.position.copy(pv).negate();
          const scaled = new T.Group();
          scaled.scale.setScalar(normScale);
          scaled.add(inner);
          holder.add(scaled);
          pivot.add(holder);
          roleMap.loaderArms.push(pivot);
          P(partDef.id).attach(pivot);
        } else if (isLoaderBucket) {
          const { bk } = loaderInfo;
          const pivot = new T.Group();
          pivot.position.copy(bk);
          const holder = new T.Group();
          holder.position.copy(bk).negate();
          const scaled = new T.Group();
          scaled.scale.setScalar(normScale);
          scaled.add(inner);
          holder.add(scaled);
          pivot.add(holder);
          roleMap.loaderBuckets.push(pivot);
          P(partDef.id).attach(pivot);
        } else if (isChairUpper) {
          const pivot = new T.Group();
          pivot.position.set(chairCenter.x, 0, chairCenter.z);
          const holder = new T.Group();
          holder.position.set(-chairCenter.x, 0, -chairCenter.z);
          const scaled = new T.Group();
          scaled.scale.setScalar(normScale);
          scaled.add(inner);
          holder.add(scaled);
          pivot.add(holder);
          roleMap.chairSeats.push(pivot);
          P(partDef.id).attach(pivot);
        } else if (isDoor) {
          const sideSign = wc.x < 0 ? -1 : 1;
          const hx = wc.x + sideSign * ws.x * 0.48;
          const pivot = new T.Group();
          pivot.position.set(hx, wc.y, wc.z);
          const holder = new T.Group();
          holder.position.set(-hx, -wc.y, -wc.z);
          const scaled = new T.Group();
          scaled.scale.setScalar(normScale);
          scaled.add(inner);
          holder.add(scaled);
          pivot.add(holder);
          roleMap.doors.push({ pivot, dir: -sideSign });
          P(partDef.id).attach(pivot);
        } else {
          const holder = new T.Group();
          holder.scale.setScalar(normScale);
          holder.add(inner);
          if (isDrawer && !roleMap.movers.includes(partDef.id)) roleMap.movers.push(partDef.id);
          P(partDef.id).attach(holder);
        }

        if (profile?.lights[mesh.material.name]?.[2]?.pattern) {
          cloned.material = cloned.material.clone();
          cloned.material.emissiveMap = cloned.material.map;
        }

        const tint = profile?.tint[mesh.material.name];
        if (tint) {
          cloned.material = cloned.material.clone();
          cloned.material.color.setHex(tint.color);
          cloned.material.transparent = true;
          cloned.material.opacity = tint.opacity;
        }

        if (profile && mesh.material.name === profile.reservoirs.material) {
          const { cups } = profile.reservoirs;
          const toStage = (v) =>
            v.applyMatrix4(mesh.matrixWorld).add(new T.Vector3(...offset)).multiplyScalar(normScale);
          const split = splitCups(mesh, cups, toStage);
          if (split) {
            cloned.geometry = split.rest;
            const cup = cloned.clone();
            cup.geometry = split.cup;
            cup.material = new T.MeshPhysicalMaterial({ name: 'reservoir', side: T.DoubleSide });
            inner.add(cup);
            for (const c of cups) P(partDef.id).attach(makeFluid(c));
          }
        }
      });

      for (const spec of profile?.halos || []) {
        const role = spec[0];
        const id = roleMap[role][0];
        if (!id) continue;
        const halo = makeHalo(spec);
        halos.push({ role, halo, boost: spec[6] ?? 1 });
        P(id).attach(halo);
      }
    },
    work(a, t, n) {
      product._rig?.animate(a, t);
      // Nothing in this model is known to move: turn the whole of it, so it is shown from every side
      const moving =
        product._rig ||
        product._lights.profile ||
        [roleMap.wheelPivots, roleMap.movers, roleMap.spinners, roleMap.doors, roleMap.chairSeats].some(
          (list) => list.length
        ) ||
        roleMap.loaderMeta;
      if (!moving) {
        for (const p of parts) {
          const node = n(p.id);
          if (node) node.g.rotation.y = a * t * 0.8;
        }
        if (!record.works) product.works = 'Turns the whole product round, so you can see every side.';
      }
      const w = -Math.min(t, 1) * t * 2.6 * a;
      for (const { pivot, axis } of roleMap.wheelPivots) {
        if (axis === 'x') pivot.rotation.x = w;
        else pivot.rotation.z = w;
      }

      const blinkOn = Math.sin(t * 9.5) > 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.5);

      const { profile, glow, halos } = product._lights;
      const setPartEmissive = (id, hex, level) => {
        const intensity = level && profile ? a * (glow[id]?.strength ?? 1) : level;
        const node = n(id);
        if (!node?.part?.mats) return;
        for (const mat of Object.values(node.part.mats)) {
          if (glow[id]?.solid) mat.userData.lit = 0.88;
          if (intensity > 0) {
            mat.userData.glowHex = hex;
            mat.userData.glow = intensity;
          } else {
            mat.userData.glowHex = undefined;
            mat.userData.glow = 0;
          }
        }
      };

      for (const id of roleMap.frontIndicators) {
        setPartEmissive(id, 0xff6a00, a > 0.05 && blinkOn ? a * 3.2 : 0);
      }
      for (const id of roleMap.backIndicators) {
        setPartEmissive(id, 0xff6a00, a > 0.05 && blinkOn ? a * 3.2 : 0);
      }
      for (const id of roleMap.headLights) {
        setPartEmissive(id, 0xfff2cc, a * 2.2);
      }
      for (const id of roleMap.backLights) {
        setPartEmissive(id, profile ? 0xff0800 : 0xff2400, a * 2.4);
      }
      for (const id of roleMap.displays) {
        setPartEmissive(id, 0x7fd4ff, a * 1.25);
      }
      const lit = {
        headLights: [a > 0.05, 0xfff6dc, 0.75],
        backLights: [a > 0.05, 0xff1200, 0.85],
        frontIndicators: [a > 0.05 && blinkOn, 0xff8a00, 0.85],
        backIndicators: [a > 0.05 && blinkOn, 0xff8a00, 0.85],
      };
      for (const { role, halo, boost } of halos) {
        const [on, hex, strength] = lit[role];
        halo.visible = Boolean(on) && a > 0.05;
        halo.material.color.setHex(hex);
        halo.material.opacity = Math.min(1, a * strength * boost);
      }
      for (const id of roleMap.spinners) {
        const node = n(id);
        if (node) node.g.rotation.y = t * 8 * a;
      }
      for (const id of roleMap.movers) {
        const node = n(id);
        if (node) node.g.position.z = pulse * 0.14 * a;
      }
      for (const { pivot, dir } of roleMap.doors) {
        pivot.rotation.y = dir * pulse * 1.15 * a;
      }
      if (workMode === 'chair') {
        const lift = 0.5 - 0.5 * Math.cos(t * 2.0);
        for (const h of roleMap.chairSeats) {
          h.rotation.y = Math.sin(t * 1.15) * 1.2 * a;
          h.position.y = lift * 0.12 * a;
        }
      }
      if (workMode === 'loader' && roleMap.loaderMeta) {
        const { pv, bk, fwdAxis, rotAxis, liftSign } = roleMap.loaderMeta;
        const u = t % 7;
        const ease = (x) => x * x * (3 - 2 * x);
        const up = u < 0.4 ? 0 : u < 2.6 ? (u - 0.4) / 2.2 : u < 4.6 ? 1 : u < 6.5 ? 1 - (u - 4.6) / 1.9 : 0;
        const tip = u < 2.7 ? 0 : u < 3.6 ? (u - 2.7) / 0.9 : u < 4.0 ? 1 : u < 4.9 ? 1 - (u - 4.0) / 0.9 : 0;
        const L = 0.58 * ease(Math.max(0, Math.min(1, up))) * a * liftSign;
        const D = -0.85 * ease(Math.max(0, Math.min(1, tip))) * a * liftSign;

        for (const p of roleMap.loaderArms) {
          p.rotation[rotAxis] = L;
        }
        // Keep bucket attached to the raised arm pin (bk rotated around pv by L)
        const dF = bk[fwdAxis] - pv[fwdAxis];
        const dY = bk.y - pv.y;
        const angle = L * (fwdAxis === 'x' ? 1 : -1);
        const newF = pv[fwdAxis] + dF * Math.cos(angle) - dY * Math.sin(angle);
        const newY = pv.y + dF * Math.sin(angle) + dY * Math.cos(angle);
        for (const p of roleMap.loaderBuckets) {
          p.position[fwdAxis] = newF;
          p.position.y = newY;
          p.rotation[rotAxis] = L + D;
        }
      }
    },
  };
  return product;
}

export async function readImportedRecords() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

/** Swaps the saved picture of a model and leaves the rest of its record as it is. */
export async function updateImportedPhoto(id, photo, photoLook) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const req = store.get(id);
    req.onsuccess = () => {
      if (req.result) store.put({ ...req.result, photo, photoLook });
    };
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/** Keeps the phone links of an uploaded model, so that it is not uploaded every time. */
export async function saveShare(id, key, url) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const req = store.get(id);
    req.onsuccess = () => {
      if (req.result) store.put({ ...req.result, shares: { ...req.result.shares, [key]: url } });
    };
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/** Gives a model a new name to show. The imported name stays, so it keeps working the same way. */
export async function renameImportedProduct(id, title) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const req = store.get(id);
    req.onsuccess = () => {
      if (req.result) store.put({ ...req.result, title });
    };
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/** Gives models saved before they had an owner to one account. */
async function claim(records, owner) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    for (const record of records) tx.objectStore(STORE).put({ ...record, owner });
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * The models of one account. `ids` lists every saved ID, other accounts' too: a new model
 * must not take one of them, or it would replace that model.
 */
export async function loadImportedProducts(user, firstOwner) {
  const all = await readImportedRecords();
  const unowned = all.filter((r) => !r.owner);
  const heir = firstOwner || user;
  if (unowned.length) await claim(unowned, heir);
  const records = all.filter((r) => (r.owner || heir) === user);

  const hydrated = [];
  for (const rec of records) {
    try {
      hydrated.push(await toProduct(rec));
    } catch (err) {
      console.warn('Failed to load imported model:', rec.id, err);
    }
  }
  return { products: hydrated, ids: all.map((r) => r.id) };
}

/** A record as a product, with a product of its own for each colour variant. */
async function toProduct(record) {
  const product = hydrateProduct(record, await parseGltfBuffer(record.buffer.slice(0)));
  if (!(record.variants?.length > 1)) return product;
  // The first colour is the model itself; each other one is its own file of the same product
  product.variants = [];
  for (const [i, { name, swatch, buffer }] of record.variants.entries()) {
    const own = i ? hydrateProduct({ ...record, id: `${record.id}~${i}`, buffer }, await parseGltfBuffer(buffer.slice(0))) : null;
    product.variants.push({ name, swatch, product: own });
  }
  product.colours = Object.fromEntries(product.variants.map((v) => [v.name, v.swatch]));
  product.colour = product.variants[0].name;
  return product;
}

/** What is on screen for the chosen colour. */
export const shownAs = (product) => product.variants?.find((v) => v.name === product.colour)?.product || product;

export async function saveImportedProduct(record) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  return toProduct(record);
}

export async function deleteImportedProduct(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
