import * as T from 'three';

/**
 * Hand-made "See it work" movements for models whose mesh names don't say what moves.
 * A rig is chosen by the material names inside the file.
 *
 * Positions are measured from the middle of the model's footprint, on the floor, with the
 * model's longest side 1.6 long.
 */

const smooth = (x) => {
  const v = Math.max(0, Math.min(1, x));
  return v * v * (3 - 2 * v);
};

/** Shared measuring and wrapping tools for one model. */
function workshop(meshes, offset, normScale) {
  const shift = new T.Vector3(...offset);
  const toStage = (mesh, v) => v.applyMatrix4(mesh.matrixWorld).add(shift).multiplyScalar(normScale);

  const whole = new T.Box3();
  const v = new T.Vector3();
  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) whole.expandByPoint(toStage(mesh, v.fromBufferAttribute(pos, i)));
  }
  const size = whole.getSize(new T.Vector3());
  const k = Math.max(size.x, size.y, size.z) / 1.6;
  const origin = whole.getCenter(new T.Vector3());
  origin.y = whole.min.y;

  const group = (...children) => {
    const g = new T.Group();
    if (children.length) g.add(...children);
    return g;
  };

  return {
    k,
    group,
    at: (x, y, z) => new T.Vector3(x, y, z).multiplyScalar(k).add(origin),
    local: (p) => p.clone().sub(origin).divideScalar(k),
    toStage: (mesh, p) => toStage(mesh, p),
    /** A mesh placed where it stands in the studio. */
    stand(piece) {
      const inner = group(piece);
      inner.position.copy(shift);
      const scaled = group(inner);
      scaled.scale.setScalar(normScale);
      return scaled;
    },
    /** A group that turns and moves about the point p. */
    pivot(p, child) {
      const holder = group(child);
      holder.position.copy(p).negate();
      const pivot = group(holder);
      pivot.position.copy(p);
      return pivot;
    },
  };
}

/** Connected pieces of a mesh, as lists of vertex numbers (three per triangle). */
function islands(geo) {
  const pos = geo.attributes.position;
  const index = geo.index ? geo.index.array : Array.from({ length: pos.count }, (_, i) => i);
  const parent = Array.from({ length: pos.count }, (_, i) => i);
  const find = (a) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  geo.computeBoundingBox();
  const step = geo.boundingBox.getSize(new T.Vector3()).length() * 1e-5 || 1e-5;
  const seen = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((c) => Math.round(c / step)).join();
    if (seen.has(key)) parent[find(i)] = find(seen.get(key));
    else seen.set(key, i);
  }
  for (let i = 0; i < index.length; i += 3) {
    parent[find(index[i])] = find(index[i + 1]);
    parent[find(index[i + 1])] = find(index[i + 2]);
  }
  const out = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const root = find(index[i]);
    if (!out.has(root)) out.set(root, []);
    out.get(root).push(index[i], index[i + 1], index[i + 2]);
  }
  return [...out.values()];
}

/** The same mesh showing only the listed triangles. */
function cut(mesh, list) {
  const piece = mesh.clone();
  piece.geometry = mesh.geometry.clone();
  piece.geometry.setIndex(list);
  return piece;
}

/**
 * Skid steer loader: the arms lift, the bucket stays level, then tips. The hydraulic rams
 * stretch so both ends stay joined, and everything else stays where it is.
 */
function skidSteer(shop) {
  const BUCKET = /^(Shovel_Metal|Shovel_mount|Shovel_pistolns_Nuts|Lugs_larger004|Circle_Metal|Cube004)/;
  const ARM = /^(Main_arm|Shovel_arm_details_connectors|Shovel_arm_wires(001)?_Plastic|NurbsPath(001)?_Plastic|Cube001_|Front_detail|Cylinder_Metal|Cylinder021_|Cylinder028_|Cylinder029_|Plane002_|Side_main_lift_arm002_Nuts|Side_metal_bar)/;
  // Rams and rods: [names, fixed end, moving end, what the moving end is on], ends as [height, front-back]
  const RAMS = [
    [/^(Side_main_lift_arm002_Metal|Shovel_arm_wires002_)/, [0.39, -0.63], [0.55, -0.17], 'arm'],
    [/^Lift_cilinder_small_Metal/, [0.46, -0.29], [0.65, -0.27], 'arm'],
    [/^Shovel_pistolns_Metal/, [0.47, 0.24], [0.17, 0.43], 'bucket'],
  ];
  const shoulder = shop.at(0, 0.825, -0.67);
  const pin = shop.at(0, 0.16, 0.44);
  const arms = [];
  const buckets = [];
  const rams = [];

  return {
    desc: 'Lifts the front arms with the bucket level, then tips the bucket.',
    place(mesh, piece) {
      const name = mesh.name;
      const ram = RAMS.find(([names]) => names.test(name));
      if (ram) {
        const [, a, b, on] = ram;
        const A = shop.at(0, ...a);
        const B = shop.at(0, ...b);
        const angle = Math.atan2(B.z - A.z, B.y - A.y);
        const holder = shop.group(shop.stand(piece));
        holder.position.copy(A).negate();
        const upright = shop.group(holder);
        upright.rotation.x = -angle;
        const stretch = shop.group(upright);
        const turn = shop.group(stretch);
        turn.rotation.x = angle;
        const base = shop.group(turn);
        base.position.copy(A);
        rams.push({ A, B, on, base, turn, stretch, length: A.distanceTo(B) });
        return base;
      }
      const list = BUCKET.test(name) ? buckets : ARM.test(name) ? arms : null;
      if (!list) return shop.stand(piece);
      const pivot = shop.pivot(list === arms ? shoulder : pin, shop.stand(piece));
      list.push(pivot);
      return pivot;
    },
    animate(a, t) {
      const u = t % 7;
      const up = u < 0.4 ? 0 : u < 2.6 ? (u - 0.4) / 2.2 : u < 4.8 ? 1 : u < 6.6 ? 1 - (u - 4.8) / 1.8 : 0;
      const tip = u < 2.8 ? 0 : u < 3.6 ? (u - 2.8) / 0.8 : u < 4.0 ? 1 : u < 4.7 ? 1 - (u - 4.0) / 0.7 : 0;
      const lift = -0.55 * smooth(up) * a;
      const dump = 0.6 * smooth(tip) * a;
      const axis = new T.Vector3(1, 0, 0);
      // Where a point on the arm, and a point on the bucket, are now
      const onArm = (p) => p.clone().sub(shoulder).applyAxisAngle(axis, lift).add(shoulder);
      const pinNow = onArm(pin);
      const onBucket = (p) => p.clone().sub(pin).applyAxisAngle(axis, dump).add(pinNow);

      for (const p of arms) p.rotation.x = lift;
      for (const p of buckets) {
        p.position.copy(pinNow);
        p.rotation.x = dump;
      }
      for (const { A, B, on, base, turn, stretch, length } of rams) {
        const from = on === 'bucket' ? onArm(A) : A;
        const to = on === 'bucket' ? onBucket(B) : onArm(B);
        base.position.copy(from);
        turn.rotation.x = Math.atan2(to.z - from.z, to.y - from.y);
        stretch.scale.y = from.distanceTo(to) / length;
      }
    },
  };
}

/** Wardrobe made as one mesh: the two front doors are cut out and swing open. */
function wardrobe(shop) {
  const doors = [];
  return {
    desc: 'Opens both doors to show the inside.',
    place(mesh, piece) {
      const pos = mesh.geometry.attributes.position;
      const points = Array.from({ length: pos.count }, (_, i) =>
        shop.local(shop.toStage(mesh, new T.Vector3().fromBufferAttribute(pos, i)))
      );
      const inDoor = (p) => p.x > 0.15 && p.y > 0.085 && p.y < 1.58 && Math.abs(p.z) < 0.585;
      const rest = [];
      const sides = [[], []];
      const index = mesh.geometry.index.array;
      for (let i = 0; i < index.length; i += 3) {
        const tri = [index[i], index[i + 1], index[i + 2]];
        if (!tri.every((n) => inDoor(points[n]))) rest.push(...tri);
        else sides[tri.reduce((sum, n) => sum + points[n].z, 0) < 0 ? 0 : 1].push(...tri);
      }
      const all = shop.group(shop.stand(cut(piece, rest)));
      sides.forEach((list, side) => {
        const dir = side ? 1 : -1;
        const door = shop.pivot(shop.at(0.18, 0, dir * 0.575), shop.stand(cut(piece, list)));
        doors.push({ door, dir: -dir });
        all.add(door);
      });
      return all;
    },
    animate(a, t) {
      const open = 0.5 - 0.5 * Math.cos(t * 1.3);
      for (const { door, dir } of doors) door.rotation.y = dir * open * 1.7 * a;
    },
  };
}

/** Standing desk: everything above the lower leg tubes rises, and those tubes stretch. */
function standingDesk(shop) {
  const lifted = [];
  return {
    desc: 'Raises and lowers the desk top to sitting and standing height.',
    place(mesh, piece) {
      const geo = mesh.geometry.clone();
      const pos = geo.attributes.position;
      // The rise, written in the mesh's own directions
      const rise = new T.Vector3(0, 1, 0)
        .applyMatrix3(new T.Matrix3().setFromMatrix4(mesh.matrixWorld).invert())
        .divideScalar(shop.toStage(mesh, new T.Vector3(1, 0, 0)).sub(shop.toStage(mesh, new T.Vector3())).length() /
          new T.Vector3().setFromMatrixColumn(mesh.matrixWorld, 0).length())
        .multiplyScalar(0.3 * shop.k);
      const delta = new Float32Array(pos.count * 3);
      const v = new T.Vector3();
      for (let i = 0; i < pos.count; i++) {
        if (shop.local(shop.toStage(mesh, v.fromBufferAttribute(pos, i))).y > 0.2) {
          delta.set([rise.x, rise.y, rise.z], i * 3);
        }
      }
      geo.morphAttributes.position = [new T.BufferAttribute(delta, 3)];
      geo.morphTargetsRelative = true;
      piece.geometry = geo;
      piece.updateMorphTargets();
      lifted.push(piece);
      return shop.stand(piece);
    },
    animate(a, t) {
      const up = (0.5 - 0.5 * Math.cos(t * 1.1)) * a;
      for (const piece of lifted) piece.morphTargetInfluences[0] = up;
    },
  };
}

/**
 * Anything on wheels rolls back and forth. Wheels are found by their shape: thin round discs
 * standing on the floor. They may be meshes of their own or pieces of one big mesh.
 */
function rolling(shop, meshes) {
  const v = new T.Vector3();
  const measured = meshes.map((mesh) => {
    const pos = mesh.geometry.attributes.position;
    const pieces = islands(mesh.geometry).map((list) => {
      const box = new T.Box3();
      for (const n of list) box.expandByPoint(shop.local(shop.toStage(mesh, v.fromBufferAttribute(pos, n))));
      return { list, box };
    });
    return [mesh, pieces];
  });

  const discs = [];
  for (const [, pieces] of measured) {
    for (const { box } of pieces) {
      const size = box.getSize(new T.Vector3());
      for (const [axle, across] of [['x', 'z'], ['z', 'x']]) {
        const round = Math.abs(size.y - size[across]) < size.y * 0.2;
        if (box.min.y < 0.05 && size.y > 0.07 && size.y < 0.8 && size[axle] < size.y * 0.7 && round) {
          discs.push({ box, axle });
        }
      }
    }
  }
  // Tyres, rims and caps overlap: keep the largest of each, and only wheels that face the same way
  discs.sort((p, q) => q.box.max.y - q.box.min.y - (p.box.max.y - p.box.min.y));
  const found = [];
  for (const d of discs) if (!found.some((f) => f.box.intersectsBox(d.box))) found.push(d);
  const axle = found.filter((f) => f.axle === 'x').length >= found.length / 2 ? 'x' : 'z';
  const wheels = found.filter((f) => f.axle === axle);
  if (wheels.length < 2) return null;
  const forward = axle === 'x' ? 'z' : 'x';
  const reach = wheels.map((w) => w.box.clone().expandByScalar(0.025));

  const wholes = [];
  const turning = [];
  return {
    desc: 'Drives forward and back across the floor, with the wheels turning.',
    place(mesh, piece) {
      const [, pieces] = measured.find(([m]) => m === mesh);
      const lists = wheels.map(() => []);
      const body = [];
      for (const { list, box } of pieces) {
        const w = reach.findIndex((r) => r.containsBox(box));
        const to = w < 0 ? body : lists[w];
        for (const n of list) to.push(n);
      }
      const whole = shop.group();
      if (body.length) whole.add(shop.stand(lists.some((l) => l.length) ? cut(piece, body) : piece));
      lists.forEach((list, w) => {
        if (!list.length) return;
        const { box } = wheels[w];
        const c = box.getCenter(new T.Vector3());
        const wheel = shop.pivot(shop.at(c.x, c.y, c.z), shop.stand(cut(piece, list)));
        turning.push({ wheel, radius: ((box.max.y - box.min.y) / 2) * shop.k });
        whole.add(wheel);
      });
      wholes.push(whole);
      return whole;
    },
    animate(a, t) {
      const roll = 0.2 * shop.k * Math.sin(t * 1.6) * a;
      for (const whole of wholes) whole.position[forward] = roll;
      for (const { wheel, radius } of turning) {
        if (axle === 'x') wheel.rotation.x = roll / radius;
        else wheel.rotation.z = -roll / radius;
      }
    },
  };
}

/** Washing machine whose parts are named: the door opens and shuts, then the drum turns. */
function washer(shop, meshes) {
  const DOOR = /puerta|door/i;
  const DRUM = /tambor|drum/i;
  const boxOf = (list) => {
    const box = new T.Box3();
    const v = new T.Vector3();
    for (const mesh of list) {
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) box.expandByPoint(shop.local(shop.toStage(mesh, v.fromBufferAttribute(pos, i))));
    }
    return box;
  };
  const doorMeshes = meshes.filter((m) => DOOR.test(m.name));
  const drumMeshes = meshes.filter((m) => DRUM.test(m.name));
  if (!doorMeshes.length || !drumMeshes.length) return null;
  const door = boxOf(doorMeshes);
  const drum = boxOf(drumMeshes).getCenter(new T.Vector3());
  const front = door.getCenter(new T.Vector3()).z >= drum.z ? 1 : -1;
  const doors = [];
  const drums = [];
  return {
    desc: 'Opens and shuts the door, then spins the drum.',
    place(mesh, piece) {
      if (DOOR.test(mesh.name)) {
        const hinge = shop.at(door.min.x, 0, front > 0 ? door.max.z - 0.08 : door.min.z + 0.08);
        const pivot = shop.pivot(hinge, shop.stand(piece));
        doors.push(pivot);
        return pivot;
      }
      if (DRUM.test(mesh.name)) {
        const pivot = shop.pivot(shop.at(drum.x, drum.y, drum.z), shop.stand(piece));
        drums.push(pivot);
        return pivot;
      }
      return shop.stand(piece);
    },
    animate(a, t) {
      const u = t % 9;
      const open = u < 1.5 ? smooth(u / 1.5) : u < 3 ? 1 : u < 4.2 ? 1 - smooth((u - 3) / 1.2) : 0;
      for (const p of doors) p.rotation.y = -front * open * 1.9 * a;
      for (const p of drums) p.rotation.z = u > 4.4 ? (u - 4.4) * 7 * smooth((u - 4.4) / 1.5) * a : 0;
    },
  };
}

/** Drone: takes off and hovers. A flat sheet under it (a floor or a shadow) stays where it is. */
function drone(shop) {
  const flying = [];
  return {
    desc: 'Takes off, hovers and turns.',
    place(mesh, piece) {
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      const stood = shop.stand(piece);
      const flat = box.max.y - box.min.y < 1e-3 * (box.max.x - box.min.x);
      if (flat) return stood;
      const craft = shop.pivot(shop.at(0, 0, 0), stood);
      flying.push(craft);
      return craft;
    },
    animate(a, t) {
      const rise = smooth(t / 1.5);
      for (const craft of flying) {
        craft.position.y = shop.at(0, 0, 0).y + rise * (0.45 + 0.04 * Math.sin(t * 3)) * shop.k * a;
        craft.rotation.y = Math.sin(t * 0.7) * 0.5 * rise * a;
      }
    },
  };
}

/** 0 before `from`, 1 after `to`, eased between. */
const ramp = (u, from, to) => smooth((u - from) / (to - from));

/** Lights a mesh up in a colour, or puts it out. The stage reads this when it paints the mesh. */
function light(mesh, hex, strength) {
  for (const m of [].concat(mesh.material)) {
    m.userData.glow = strength;
    m.userData.glowHex = hex;
  }
}

/** Turns a mesh to glass by `amount` (0 solid, 1 nearly gone). */
function seeThrough(mesh, amount) {
  for (const m of [].concat(mesh.material)) {
    const u = m.userData;
    if (u.o === undefined) continue;
    u.solid ??= { o: u.o, t: u.t };
    u.o = u.solid.o * (1 - 0.78 * amount);
    u.t = u.solid.t || amount > 0.005;
  }
}

/** A soft round blob of light or smoke that always faces the camera. It can't be tapped. */
function puff(colour, additive = false) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.5, 'rgba(255,255,255,0.6)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 64, 64);
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map: new T.CanvasTexture(canvas),
      color: colour,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
    })
  );
  sprite.scale.setScalar(0);
  sprite.raycast = () => {};
  return sprite;
}

/** A ragged, uneven cloud, so smoke does not look like a row of soft balls. */
function smokePuff() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    const angle = rand() * Math.PI * 2;
    const far = Math.sqrt(rand()) * 40;
    const x = 64 + Math.cos(angle) * far;
    const y = 64 + Math.sin(angle) * far;
    const r = 8 + rand() * 16;
    const blob = ctx.createRadialGradient(x, y, 0, x, y, r);
    blob.addColorStop(0, 'rgba(255,255,255,0.22)');
    blob.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = blob;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const sprite = puff(0x222222);
  sprite.material.map.dispose();
  sprite.material.map = new T.CanvasTexture(canvas);
  return sprite;
}

/** Each connected piece of a mesh, with the box round it (in the studio's measurements). */
function pieces(shop, mesh) {
  const pos = mesh.geometry.attributes.position;
  const v = new T.Vector3();
  return islands(mesh.geometry).map((list) => {
    const box = new T.Box3();
    for (const n of list) box.expandByPoint(shop.local(shop.toStage(mesh, v.fromBufferAttribute(pos, n))));
    return { list, box, mid: box.getCenter(new T.Vector3()), size: box.getSize(new T.Vector3()) };
  });
}

/** Splits a mesh into the pieces `choose` picks and the rest. Either can be null. */
function split(shop, mesh, piece, choose) {
  const picked = [];
  const rest = [];
  for (const p of pieces(shop, mesh)) {
    const to = choose(p) ? picked : rest;
    for (const n of p.list) to.push(n);
  }
  return {
    picked: picked.length ? (rest.length ? cut(piece, picked) : piece) : null,
    rest: rest.length ? (picked.length ? cut(piece, rest) : piece) : null,
  };
}

/** A copy of the mesh whose chosen points can slide to new places, set by `move(point)`. */
function bendable(shop, mesh, piece, move) {
  const geo = piece.geometry.clone();
  const pos = geo.attributes.position;
  const back = new T.Matrix4().copy(mesh.matrixWorld).invert();
  const zero = shop.toStage(mesh, new T.Vector3());
  const scale =
    shop.toStage(mesh, new T.Vector3(1, 0, 0)).sub(zero).length() /
    new T.Vector3().setFromMatrixColumn(mesh.matrixWorld, 0).length();
  const turn = new T.Matrix3().setFromMatrix4(back);
  const delta = new Float32Array(pos.count * 3);
  const v = new T.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const p = shop.local(shop.toStage(mesh, v.fromBufferAttribute(pos, i)));
    const to = move(p.clone());
    if (!to) continue;
    to.sub(p).multiplyScalar(shop.k / scale).applyMatrix3(turn);
    delta.set([to.x, to.y, to.z], i * 3);
  }
  geo.morphAttributes.position = [new T.BufferAttribute(delta, 3)];
  geo.morphTargetsRelative = true;
  piece.geometry = geo;
  piece.updateMorphTargets();
  return piece;
}

/** Office chair: swivels once and stops, picks out the gas column, then goes up and down. */
function officeChair(shop) {
  const turning = [];
  const rising = [];
  const columns = [];
  const stretched = [];
  const RISE = 0.16;
  return {
    desc: 'Swivels round and stops, picks out the gas column, then raises and lowers the seat.',
    place(mesh, piece) {
      const all = pieces(shop, mesh);
      const low = Math.min(...all.map((p) => p.box.min.y));
      const high = Math.max(...all.map((p) => p.box.max.y));
      const mid = all[0].mid;
      const isColumn = low < 0.3 && high > 0.4 && Math.hypot(mid.x, mid.z) < 0.1;
      if (!isColumn && low <= 0.4) return shop.stand(piece);
      let shown = piece;
      if (isColumn) {
        shown = bendable(shop, mesh, piece, (p) => (p.y > 0.28 ? p.setY(p.y + RISE) : null));
        columns.push(shown);
        stretched.push(shown);
      }
      const lift = shop.group(shop.stand(shown));
      if (!isColumn) rising.push(lift);
      const spin = shop.pivot(shop.at(0, 0, 0), lift);
      turning.push(spin);
      return spin;
    },
    animate(a, t) {
      const u = t % 10;
      const turn = ramp(u, 0.2, 3) * Math.PI * 2 * a;
      const up = (ramp(u, 5.2, 6.8) - ramp(u, 7.8, 9.4)) * a;
      for (const p of turning) p.rotation.y = turn;
      for (const p of rising) p.position.y = up * RISE * shop.k;
      for (const p of stretched) p.morphTargetInfluences[0] = up;
      const chosen = u > 3.3 && u < 5.1 ? a : 0;
      for (const mesh of columns) light(mesh, 0xe8400a, chosen * 0.45);
    },
  };
}

/** Fridge made as one mesh: the front of the box is opened up, and both doors swing on the right. */
function fridge(shop) {
  const doors = [];
  return {
    desc: 'Opens both doors to show the shelves inside.',
    view: { az: -0.42 },
    place(mesh, piece) {
      const pos = mesh.geometry.attributes.position;
      const points = Array.from({ length: pos.count }, (_, i) =>
        shop.local(shop.toStage(mesh, new T.Vector3().fromBufferAttribute(pos, i)))
      );
      const body = [];
      const sides = [[], []];
      for (const p of pieces(shop, mesh)) {
        if (p.mid.z > 0.315 && p.mid.y > 0.05 && p.mid.y < 1.54) {
          sides[p.mid.y < 0.945 ? 0 : 1].push(...p.list);
          continue;
        }
        const big = p.size.z > 0.5 && p.size.y > 1;
        for (let i = 0; i < p.list.length; i += 3) {
          const tri = p.list.slice(i, i + 3);
          if (!big || !tri.every((n) => points[n].z > 0.31)) body.push(...tri);
        }
      }
      const all = shop.group(shop.stand(cut(piece, body)));
      for (const list of sides) {
        const door = shop.pivot(shop.at(0.355, 0, 0.34), shop.stand(cut(piece, list)));
        doors.push(door);
        all.add(door);
      }

      // The inside, which the file does not have
      const k = shop.k;
      const paint = (color, extra) => new T.MeshStandardMaterial({ color, roughness: 0.45, ...extra });
      const add = (geo, material, x, y, z) => {
        const m = new T.Mesh(geo, material);
        m.position.copy(shop.at(x, y, z));
        all.add(m);
        return m;
      };
      const box = (w, h, d) => new T.BoxGeometry(w * k, h * k, d * k);
      const wall = paint(0xeef3f6, { side: T.BackSide, emissive: 0x39424a });
      add(box(0.68, 1.48, 0.65), wall, 0, 0.78, 0);
      const shelf = paint(0xcfe0ea, { emissive: 0x222a30 });
      for (const y of [0.32, 0.62, 1.24]) add(box(0.66, 0.018, 0.6), shelf, 0, y, -0.01);
      add(box(0.68, 0.05, 0.64), paint(0xdde3e7), 0, 0.945, 0);
      const bottle = (x, y, color, h = 0.22) => {
        add(new T.CylinderGeometry(0.045 * k, 0.045 * k, h * k, 20), paint(color), x, y + h / 2, 0.08);
        add(new T.CylinderGeometry(0.018 * k, 0.018 * k, 0.05 * k, 12), paint(0xf2f2f2), x, y + h + 0.025, 0.08);
      };
      bottle(-0.22, 0.63, 0x3f8f4a);
      bottle(-0.1, 0.63, 0xd8892b, 0.18);
      add(box(0.2, 0.1, 0.18), paint(0xc8483c), 0.17, 0.68, 0.06);
      add(box(0.24, 0.08, 0.2), paint(0xe9c553), -0.12, 0.37, 0.05);
      for (const x of [0.1, 0.19, 0.27]) add(new T.SphereGeometry(0.042 * k, 18, 12), paint(0x9dbb3b), x, 0.37, 0.1);
      add(box(0.3, 0.14, 0.3), paint(0xdbe9f5), -0.14, 0.11, 0);
      add(box(0.3, 0.14, 0.3), paint(0xdbe9f5), 0.17, 0.11, 0);
      add(box(0.22, 0.12, 0.2), paint(0x6f9fd0), -0.15, 1.04, 0.04);
      add(box(0.18, 0.09, 0.2), paint(0xc86f8f), 0.14, 1.02, 0.04);
      bottle(0.18, 1.25, 0x4f7fc4, 0.16);
      return all;
    },
    animate(a, t) {
      const u = t % 8;
      const open = (ramp(u, 0.3, 1.8) - ramp(u, 5.8, 7.2)) * a;
      for (const door of doors) door.rotation.y = open * 1.75;
    },
  };
}

/**
 * Dental chair: the backrest and headrest lean back and the foot end lifts, the operating lamp
 * comes on, then it all returns.
 */
function dentalChair(shop, meshes) {
  const LAMP = /^Object_12$/;
  if (!meshes.some((m) => LAMP.test(m.name))) return null;
  const CHAIR = /^Object_(4|5|6|7)$/;
  const onBack = (p) => p.mid.x > 0.36 && p.mid.y > 0.36 && p.mid.y < 1.02 && Math.abs(p.mid.z - 0.09) < 0.3;
  const hinge = shop.at(0.34, 0.33, 0.09);
  const knee = new T.Vector3(-0.17, 0.31, 0);
  const backs = [];
  const legs = [];
  const lamps = [];
  const halos = [];
  return {
    desc: 'Leans the chair back, switches the lamp on, then returns upright with the lamp off.',
    place(mesh, piece) {
      const all = shop.group();
      if (LAMP.test(mesh.name)) {
        const { picked, rest } = split(shop, mesh, piece, (p) => p.mid.x > 0.25 && p.mid.y > 0.95);
        if (rest) all.add(shop.stand(rest));
        if (picked) {
          lamps.push(picked);
          all.add(shop.stand(picked));
          for (const [size, strength] of [[0.34, 0.85], [0.75, 0.3]]) {
            const halo = puff(0xfff0c0, true);
            halo.position.copy(shop.at(0.43, 1.08, 0.13));
            halos.push({ halo, size, strength });
            all.add(halo);
          }
        }
        return all;
      }
      if (!CHAIR.test(mesh.name)) return shop.stand(piece);
      const { picked, rest } = split(shop, mesh, piece, onBack);
      if (picked) {
        const pivot = shop.pivot(hinge, shop.stand(picked));
        backs.push(pivot);
        all.add(pivot);
      }
      if (rest) {
        // The foot end of the seat cushion and its frame lifts
        const flat = pieces(shop, mesh).some((p) => p.size.x > 0.6 && p.mid.y > 0.24 && p.mid.y < 0.4);
        const shown = flat
          ? bendable(shop, mesh, rest, (p) => {
              if (p.x > knee.x || p.y < 0.24 || p.y > 0.4 || Math.abs(p.z - 0.12) > 0.32) return null;
              return p.sub(knee).applyAxisAngle(new T.Vector3(0, 0, 1), -0.32).add(knee);
            })
          : rest;
        if (flat) legs.push(shown);
        all.add(shop.stand(shown));
      }
      return all;
    },
    animate(a, t) {
      const u = t % 10;
      const lean = (ramp(u, 0.3, 2.8) - ramp(u, 6.6, 9.1)) * a;
      for (const p of backs) p.rotation.z = -0.68 * lean;
      for (const p of legs) p.morphTargetInfluences[0] = lean;
      const on = u > 3.1 && u < 6.3 ? a : 0;
      for (const mesh of lamps) light(mesh, 0xfff2c4, on * 2.2);
      for (const { halo, size, strength } of halos) {
        halo.material.opacity = on * strength;
        halo.scale.setScalar(on ? size * shop.k : 0);
      }
    },
  };
}

/**
 * An upright exhaust for the generator, whose file has none: a flange on the yellow engine cover,
 * an elbow, a silencer bolted to the side panel and an open, turned-out tip.
 */
function exhaust(shop) {
  const steel = new T.MeshStandardMaterial({ color: 0x9a948c, metalness: 0.7, roughness: 0.5, side: T.DoubleSide });
  const can = new T.MeshStandardMaterial({ color: 0x45433f, metalness: 0.6, roughness: 0.6 });
  const soot = new T.MeshStandardMaterial({ color: 0x050505, roughness: 1 });
  const X = -0.6;
  const Z = -0.6;
  const all = shop.group();
  const add = (geo, material, x, y, z) => {
    const mesh = new T.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    all.add(mesh);
    return mesh;
  };
  const line = new T.CurvePath();
  const v = (x, y) => new T.Vector3(x, y, Z);
  line.add(new T.LineCurve3(v(-0.46, 0.46), v(X + 0.07, 0.46)));
  line.add(new T.QuadraticBezierCurve3(v(X + 0.07, 0.46), v(X, 0.46), v(X, 0.53)));
  line.add(new T.LineCurve3(v(X, 0.53), v(X, 1.12)));
  line.add(new T.QuadraticBezierCurve3(v(X, 1.12), v(X, 1.19), v(EXHAUST.x, EXHAUST.y)));
  add(new T.TubeGeometry(line, 90, 0.027, 20), steel, 0, 0, 0);
  // Flange and its two bolts
  add(new T.CylinderGeometry(0.05, 0.05, 0.016, 24), steel, -0.507, 0.46, Z).rotation.z = Math.PI / 2;
  for (const side of [-1, 1]) {
    add(new T.CylinderGeometry(0.009, 0.009, 0.014, 6), can, -0.52, 0.46, Z + side * 0.038).rotation.z = Math.PI / 2;
  }
  // Silencer: a can with sloping ends and two bands
  const profile = [[0.027, 0.6], [0.056, 0.63], [0.056, 0.96], [0.027, 0.99]].map(([r, y]) => new T.Vector2(r, y));
  add(new T.LatheGeometry(profile, 28), can, X, 0, Z);
  for (const y of [0.69, 0.9]) add(new T.CylinderGeometry(0.0585, 0.0585, 0.016, 28), steel, X, y, Z);
  // Bracket to the side panel
  add(new T.BoxGeometry(0.1, 0.016, 0.03), steel, -0.505, 0.69, Z);
  // Rolled lip and the black inside of the pipe
  const out = line.getTangent(1);
  const lip = add(new T.TorusGeometry(0.028, 0.005, 10, 24), steel, EXHAUST.x, EXHAUST.y, Z);
  const hole = add(new T.CircleGeometry(0.026, 24), soot, EXHAUST.x - out.x * 0.012, EXHAUST.y - out.y * 0.012, Z);
  for (const m of [lip, hole]) m.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), out);
  all.scale.setScalar(shop.k);
  all.position.copy(shop.at(0, 0, 0));
  return all;
}
const EXHAUST = new T.Vector3(-0.655, 1.215, -0.6);

/** Portable generator: the red knob turns, the engine catches, the frame shakes and the exhaust smokes. */
function generator(shop, meshes) {
  const KNOB = new T.Vector3(0, 0.7, -0.775);
  const isKnob = (p) => p.mid.distanceTo(KNOB) < 0.05 && p.size.x < 0.16;
  if (!meshes.some((m) => pieces(shop, m).some(isKnob))) return null;
  const knobs = [];
  const bodies = [];
  const smoke = [];
  const mouth = EXHAUST;
  return {
    desc: 'Turns the red knob, starts the engine and runs, with exhaust smoke.',
    look: 'exhaust-1',
    portrait: { at: [-0.1, 0.6, 0], d: 4.1 },
    view: { at: [-0.1, 0.82, 0], d: 5.2, az: Math.PI + 0.62, el: 0.24 },
    place(mesh, piece) {
      const { picked, rest } = split(shop, mesh, piece, isKnob);
      const body = shop.group();
      if (rest) body.add(shop.stand(rest));
      if (picked) {
        const knob = shop.pivot(shop.at(KNOB.x, KNOB.y, KNOB.z), shop.stand(picked));
        knobs.push(knob);
        body.add(knob);
      }
      bodies.push(body);
      const all = shop.group(body);
      if (!smoke.length) {
        body.add(exhaust(shop));
        for (let i = 0; i < 90; i++) {
          const cloud = smokePuff();
          smoke.push(cloud);
          all.add(cloud);
        }
      }
      return all;
    },
    animate(a, t) {
      for (const k of knobs) k.rotation.z = ramp(t, 0.3, 1.1) * 1.9 * a;
      // A hard shudder while the engine catches, then a steady tremble
      const shake = t < 2 ? 0 : (0.0035 + 0.006 * (1 - ramp(t, 2, 3.4))) * shop.k * a;
      for (const body of bodies) {
        body.position.set(Math.sin(t * 91) * shake, Math.abs(Math.sin(t * 77)) * shake, Math.sin(t * 63) * shake * 0.6);
      }
      const LIFE = 2.8;
      const soot = new T.Color(0x0d0d0e);
      const haze = new T.Color(0x77787c);
      smoke.forEach((cloud, i) => {
        const age = (((t / LIFE + i / smoke.length) % 1) + 1) % 1;
        const born = t - age * LIFE;
        const on = born > 2 ? a : 0;
        // Fixed differences from one puff to the next
        const r1 = (i * 0.6180339) % 1;
        const r2 = (i * 0.3819661 * 7) % 1;
        // Shot out of the exhaust, slowing, then rising on its own heat and curling
        const jet = 1 - Math.exp(-age * 6);
        const curl = age * age;
        const swirl = Math.sin(age * 9 + r1 * 6.28 + t * 1.3) * 0.11 * age;
        cloud.position.copy(
          shop.at(
            mouth.x + (r1 - 0.5) * 0.02 - jet * 0.07 + swirl - curl * 0.22,
            mouth.y + jet * 0.08 + Math.pow(age, 1.3) * 0.5 + (r2 - 0.5) * 0.12 * age,
            mouth.z + (r2 - 0.5) * 0.02 + Math.cos(age * 7 + r2 * 6.28) * 0.07 * age
          )
        );
        // The first cough after starting is thicker
        const cough = 1 + 0.6 * (1 - ramp(born, 2, 3.2));
        cloud.scale.setScalar(on ? (0.045 + Math.pow(age, 0.7) * 0.32 * (0.6 + r2 * 0.8)) * cough * shop.k : 0);
        cloud.material.rotation = r1 * 6.28 + age * (r2 - 0.5) * 3;
        cloud.material.color.copy(soot).lerp(haze, ramp(age, 0.05, 0.9));
        cloud.material.opacity = on * Math.min(1, age * 14) * Math.pow(1 - age, 1.4) * 0.44 * cough;
      });
    },
  };
}

/** Concrete mixer truck: the drum turns about its own sloping axis. The truck stays parked. */
function mixer(shop, meshes) {
  const DRUM = /^Object_(13|17|19|55)$/;
  const main = meshes.find((m) => m.name === 'Object_17');
  if (!main) return null;
  const onDrum = (p) => p.mid.x > -0.6 && p.mid.x < 0.15 && p.mid.y > 0.36 && Math.abs(p.mid.z) < 0.06 &&
    p.size.y > 0.08 && p.size.z > 0.08;
  // The round hatch and its rivets sit on the drum's side, so they go round with it
  const onHatch = (p) => p.mid.x > -0.24 && p.mid.x < -0.08 && p.mid.y > 0.5 && p.mid.y < 0.64 && p.mid.z < -0.1 &&
    p.size.x < 0.14;

  const pos = main.geometry.attributes.position;
  const points = [];
  for (const p of pieces(shop, main).filter(onDrum)) {
    for (const n of p.list) points.push(shop.local(shop.toStage(main, new T.Vector3().fromBufferAttribute(pos, n))));
  }
  if (!points.length) return null;
  // The drum's own centre line, fitted so that its rings turn as circles (it slopes 17.4 degrees)
  const slope = (17.4 * Math.PI) / 180;
  const axis = new T.Vector3(Math.cos(slope), -Math.sin(slope), 0);
  const onLine = new T.Vector3(-0.2, 0.45, 0.009);
  const middle = new T.Box3().setFromPoints(points).getCenter(new T.Vector3()).sub(onLine).dot(axis);
  const centre = onLine.clone().addScaledVector(axis, middle);
  const drums = [];
  let striped = false;

  /** Two spiral bands on the drum, without which a turning grey drum looks still. */
  const bands = () => {
    const shell = new T.BufferGeometry().setFromPoints(points);
    const target = new T.Mesh(shell, new T.MeshBasicMaterial({ side: T.DoubleSide }));
    const ray = new T.Raycaster();
    const side = new T.Vector3(0, 0, 1);
    const along = points.map((p) => p.clone().sub(centre).dot(axis));
    const from = Math.min(...along) + 0.07;
    const to = Math.max(...along) - 0.07;
    const group = shop.group();
    const paint = new T.MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.6, side: T.DoubleSide });
    for (const start of [0, Math.PI]) {
      const verts = [];
      const index = [];
      let count = 0;
      for (let i = 0; i <= 90; i++) {
        const f = i / 90;
        const pair = [-0.022, 0.022].map((width) => {
          const c = centre.clone().addScaledVector(axis, from + (to - from) * f + width);
          const dir = side.clone().applyAxisAngle(axis, start + f * Math.PI * 2.2);
          ray.set(c.clone().addScaledVector(dir, 2), dir.clone().negate());
          const hit = ray.intersectObject(target)[0];
          return hit && shop.at(...c.addScaledVector(dir, 2 - hit.distance + 0.004).toArray());
        });
        if (!pair[0] || !pair[1]) continue;
        verts.push(...pair[0].toArray(), ...pair[1].toArray());
        if (count) index.push(2 * count - 2, 2 * count - 1, 2 * count, 2 * count - 1, 2 * count + 1, 2 * count);
        count++;
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
      geo.setIndex(index);
      geo.computeVertexNormals();
      group.add(new T.Mesh(geo, paint));
    }
    return group;
  };

  /** A group that turns about the drum's axis. */
  const onAxis = (child) => {
    const p = shop.at(centre.x, centre.y, centre.z);
    const inner = shop.group(child);
    inner.position.copy(p).negate();
    const pivot = shop.group(inner);
    pivot.position.copy(p);
    drums.push(pivot);
    return pivot;
  };

  return {
    desc: 'Turns the drum to mix the concrete inside.',
    place(mesh, piece) {
      if (!DRUM.test(mesh.name)) return shop.stand(piece);
      const { picked, rest } = split(shop, mesh, piece, mesh.name === 'Object_13' ? onHatch : onDrum);
      const all = shop.group();
      if (rest) all.add(shop.stand(rest));
      if (picked) all.add(onAxis(shop.stand(picked)));
      if (mesh === main && !striped) {
        striped = true;
        all.add(onAxis(bands()));
      }
      return all;
    },
    animate(a, t) {
      for (const drum of drums) drum.setRotationFromAxisAngle(axis, ((t * Math.PI * 2) / 4) * a);
    },
  };
}

/**
 * Lawn mower, shown like the built-in one: the deck turns to glass so the blade can be seen
 * spinning under it, and the wheels turn.
 */
function mowing(shop, meshes) {
  const measured = new Map(meshes.map((m) => [m, pieces(shop, m)]));
  const discs = [...measured.values()]
    .flat()
    .filter((p) => p.box.min.y < 0.05 && p.size.y > 0.07 && p.size.y < 0.8 && p.size.x < p.size.y * 0.7 &&
      Math.abs(p.size.y - p.size.z) < p.size.y * 0.2)
    .sort((p, q) => q.size.y - p.size.y);
  const wheels = [];
  for (const d of discs) if (!wheels.some((w) => w.box.intersectsBox(d.box))) wheels.push(d);
  if (wheels.length < 2) return null;
  const xs = wheels.map((w) => w.mid.x);
  const zs = wheels.map((w) => w.mid.z);
  const radius = wheels[0].size.y / 2;
  const reach = wheels.map((w) => w.box.clone().expandByScalar(0.025));
  const bladeAt = new T.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, radius * 0.65, (Math.min(...zs) + Math.max(...zs)) / 2);
  const bladeLength = (Math.max(...xs) - Math.min(...xs)) * 0.8;

  const turning = [];
  const glass = [];
  const blades = [];
  return {
    desc: 'The deck turns to glass, so you see the blade spin under it.',
    place(mesh, piece) {
      const lists = wheels.map(() => []);
      const deck = [];
      const body = [];
      for (const p of measured.get(mesh)) {
        const w = reach.findIndex((r) => r.containsBox(p.box));
        const overBlade = p.mid.y < radius * 2 + 0.17 && Math.max(p.size.x, p.size.z) > 0.2 && p.size.y < 0.5;
        const to = w >= 0 ? lists[w] : overBlade ? deck : body;
        for (const n of p.list) to.push(n);
      }
      const whole = shop.group();
      if (body.length) whole.add(shop.stand(cut(piece, body)));
      if (deck.length) {
        const shell = cut(piece, deck);
        glass.push(shell);
        whole.add(shop.stand(shell));
      }
      lists.forEach((list, w) => {
        if (!list.length) return;
        const c = wheels[w].mid;
        const wheel = shop.pivot(shop.at(c.x, c.y, c.z), shop.stand(cut(piece, list)));
        turning.push(wheel);
        whole.add(wheel);
      });
      if (!blades.length) {
        const k = shop.k;
        const steel = new T.MeshStandardMaterial({ color: 0xc4c9ce, metalness: 0.85, roughness: 0.3 });
        const red = new T.MeshStandardMaterial({ color: 0xd4380d, roughness: 0.45 });
        const blade = new T.Group();
        blade.add(new T.Mesh(new T.BoxGeometry(bladeLength * k, 0.012 * k, 0.055 * k), steel));
        for (const end of [-1, 1]) {
          const tip = new T.Mesh(new T.BoxGeometry(0.075 * k, 0.026 * k, 0.062 * k), red);
          tip.position.x = end * (bladeLength / 2 - 0.035) * k;
          blade.add(tip);
        }
        blade.add(new T.Mesh(new T.CylinderGeometry(0.04 * k, 0.04 * k, 0.05 * k, 20), steel));
        blade.position.copy(shop.at(bladeAt.x, bladeAt.y, bladeAt.z));
        blades.push(blade);
        whole.add(blade);
      }
      return whole;
    },
    animate(a, t) {
      const travel = t * Math.min(1, t / 1.6);
      for (const blade of blades) blade.rotation.y = travel * 17 * a;
      for (const wheel of turning) wheel.rotation.x = travel * 3.2 * a;
      for (const mesh of glass) seeThrough(mesh, Math.min(1, t / 0.8) * a);
    },
  };
}

/**
 * Robot vacuum in its dock, made as one lump: the pieces that fit inside the robot's round
 * outline are the robot. It drives out, turns once round on the spot and backs in again.
 */
function robotVacuum(shop, meshes) {
  const v = new T.Vector3();
  const points = (mesh, list) => {
    const pos = mesh.geometry.attributes.position;
    return list.map((n) => shop.local(shop.toStage(mesh, v.fromBufferAttribute(pos, n))).clone());
  };
  const inRobot = (mesh) => (p) => {
    // Down to the brush arm and the caster ball, which reach almost to the floor
    if (p.box.min.y < 0.028 || p.box.max.y > 0.42) return false;
    // Ribs on the dock's ramp, and slivers of the dock's lip just above the robot
    if (p.size.y < 0.013 && p.size.z < 0.009 && p.mid.y < 0.07) return false;
    if (p.box.max.y > 0.33 && Math.max(p.size.x, p.size.z) < 0.08) return false;
    // Parts low down (mop pads, brush, rear contacts) reach a little further than the body
    const limit = p.box.max.y < 0.22 ? 0.53 : 0.49;
    return points(mesh, p.list).every((q) => Math.hypot(q.x, q.z) < limit);
  };

  // Gather the robot, and see how it leans: it rests nose down on the dock's ramp
  const all = [];
  const lean = new T.Vector3();
  const width = new T.Box3();
  for (const mesh of meshes) {
    for (const p of pieces(shop, mesh).filter(inRobot(mesh))) {
      width.union(p.box);
      const pts = points(mesh, p.list);
      all.push(...pts);
      for (let i = 0; i < pts.length; i += 3) {
        // Its flat top and bottom all point the same way; add up their directions, weighted by area
        const face = pts[i + 1].clone().sub(pts[i]).cross(pts[i + 2].clone().sub(pts[i]));
        const size = face.length();
        if (size && Math.abs(face.y) > 0.95 * size) lean.add(face.y < 0 ? face.negate() : face);
      }
    }
  }
  // There has to be something robot-sized there
  if (width.isEmpty() || width.max.x - width.min.x < 0.8) return null;

  const tilt = Math.atan2(lean.z, lean.y);
  const middle = new T.Vector3(0, 0.19, 0);
  // How far it sinks, once level, to stand on the floor
  const axisX = new T.Vector3(1, 0, 0);
  let lowest = Infinity;
  for (const p of all) lowest = Math.min(lowest, p.clone().sub(middle).applyAxisAngle(axisX, -tilt).y + middle.y);
  const drop = lowest - 0.004;

  const robots = [];
  const OUT = 1.25;
  return {
    desc: 'Drives down off the dock onto the floor, turns right round and parks again.',
    // Stand further back, so the dock and the driven-out robot both fit
    view: { at: [0, 0.55, 0.45], d: 4.5, az: 0.75, el: 0.4 },
    place(mesh, piece) {
      const { picked, rest } = split(shop, mesh, piece, inRobot(mesh));
      const group = shop.group();
      if (rest) group.add(shop.stand(rest));
      if (picked) {
        const level = shop.pivot(shop.at(middle.x, middle.y, middle.z), shop.stand(picked));
        const turn = shop.pivot(shop.at(0, 0, 0), level);
        const drive = shop.group(turn);
        robots.push({ drive, turn, level });
        group.add(drive);
      }
      return group;
    },
    animate(a, t) {
      const u = t % 11;
      const out = (ramp(u, 0.6, 3.4) - ramp(u, 7.6, 10.4)) * a;
      // It comes down and levels out as it leaves the ramp
      const down = smooth((out - 0.15) / 0.65);
      const spin = ramp(u, 3.8, 7.2) * Math.PI * 2 * a;
      for (const { drive, turn, level } of robots) {
        drive.position.z = out * OUT * shop.k;
        drive.position.y = -down * drop * shop.k;
        level.rotation.x = -down * tilt;
        turn.rotation.y = spin;
      }
    },
  };
}

/** Hammer drill: the scale rod slides out of the side handle, goes into the chuck and spins. */
function drill(shop, meshes) {
  const inRod = (p) => p.box.min.x > -0.83 && p.box.max.x < 0.21 && p.box.min.y > 0.64 && p.box.max.y < 0.7 &&
    p.box.min.z > 0.155 && p.box.max.z < 0.205;
  const found = new T.Box3();
  for (const mesh of meshes) for (const p of pieces(shop, mesh).filter(inRod)) found.union(p.box);
  if (found.isEmpty() || found.max.x - found.min.x < 0.6) return null;

  const home = found.getCenter(new T.Vector3());
  const half = (found.max.x - found.min.x) / 2;
  const NOSE = new T.Vector3(-0.805, 0.81, -0.04); // the middle of the chuck's mouth
  const clear = new T.Vector3(home.x - 0.75, home.y, home.z); // slid right out of its holder
  const ready = new T.Vector3(NOSE.x - half - 0.07, NOSE.y, NOSE.z);
  const fitted = new T.Vector3(NOSE.x - half + 0.14, NOSE.y, NOSE.z);
  const rods = [];
  return {
    desc: 'Takes the rod out of the side handle, fits it into the middle of the chuck and spins it.',
    view: { at: [-0.45, 0.62, 0], d: 4.3, az: 0.3, el: 0.16 },
    place(mesh, piece) {
      const { picked, rest } = split(shop, mesh, piece, inRod);
      const all = shop.group();
      if (rest) all.add(shop.stand(rest));
      if (picked) {
        const spin = shop.pivot(shop.at(home.x, home.y, home.z), shop.stand(picked));
        const carry = shop.group(spin);
        rods.push({ carry, spin });
        all.add(carry);
      }
      return all;
    },
    animate(a, t) {
      const u = t % 11;
      // Out of the holder, across to the chuck, in; then the same way back
      const where = home.clone()
        .lerp(clear, ramp(u, 0.3, 1.4) - ramp(u, 9.7, 10.8))
        .lerp(ready, ramp(u, 1.5, 2.9) - ramp(u, 8.5, 9.6))
        .lerp(fitted, ramp(u, 3, 3.6) - ramp(u, 7.8, 8.4));
      // Turns while running, gathering speed and slowing down
      const s = Math.max(0, Math.min(u - 3.9, 3.6));
      const turned = 22 * (s < 0.6 ? (s * s) / 1.2 : s < 3 ? s - 0.3 : 3 - 0.3 - ((3.6 - s) * (3.6 - s)) / 1.2 + 0.3);
      const running = ramp(u, 3.9, 4.5) - ramp(u, 6.9, 7.5);
      const hammer = Math.sin(t * 120) * 0.006 * running;
      for (const { carry, spin } of rods) {
        carry.position.copy(where).sub(home).multiplyScalar(shop.k * a);
        carry.position.x += hammer * shop.k * a;
        spin.rotation.x = turned * a;
      }
    },
  };
}

const RIGS = [

  { needs: ['Metal_yellow', 'I_NEED_GREASE_TO_LIVE'], make: skidSteer },
  { needs: ['m_wardrobe_dual'], make: wardrobe },
  { needs: ['WoodQuarteredChiffon001_4K'], make: standingDesk },
  // These apply to any model with a matching name
  { needs: [], name: /vacuum|robot cleaner/i, make: robotVacuum },
  { needs: [], name: /drill/i, make: drill },
  { needs: [], name: /office chair|swivel/i, make: officeChair },
  { needs: [], name: /fridge|refrigerator|freezer/i, make: fridge },
  { needs: [], name: /dental|dentist/i, make: dentalChair },
  { needs: [], name: /generator/i, make: generator, look: 'exhaust-1' },
  { needs: [], name: /mixer|concrete/i, make: mixer },
  { needs: [], name: /mower|trimmer/i, make: mowing },
  { needs: [], name: /wash|laundry|lavadora/i, make: washer },
  { needs: [], name: /drone|quadcopter|uav/i, make: drone },
  {
    needs: [],
    name: /truck|lorry|tractor|trailer|\bcar\b|\bvan\b|\bbus\b|jeep|vehicle|kart|cart|trolley|mobility|wheel ?chair/i,
    make: rolling,
  },
];

/**
 * A file that brings its own animation plays it. The file's own skeleton of moving nodes is kept
 * out of sight, and each visible mesh follows the node it came from, so parts stay separate.
 */
export function animationRig(gltf, root, offset, normScale) {
  // A clip of one still frame moves nothing
  const clips = (gltf.animations || []).filter((c) => c.tracks.some((track) => track.times.length > 1));
  if (!clips.length) return null;
  const mixer = new T.AnimationMixer(root);
  for (const clip of clips) mixer.clipAction(clip).play();
  const length = Math.max(...clips.map((c) => c.duration), 0.001);
  const followers = [];
  const shift = new T.Vector3(...offset);

  return {
    desc: "Plays the movement that comes with the model's file.",
    length,
    place(mesh, piece) {
      if (mesh.isSkinnedMesh) {
        // The bones live in the hidden copy, in the file's own measurements
        piece.bindMode = 'detached';
        piece.bind(mesh.skeleton, mesh.bindMatrix);
        piece.bindMatrixInverse.copy(mesh.matrixWorld).invert();
        // Keep that: three.js would otherwise replace it on every frame
        piece.updateMatrixWorld = T.Mesh.prototype.updateMatrixWorld;
        piece.frustumCulled = false;
      } else {
        followers.push({ mesh, piece });
      }
      const inner = new T.Group().add(piece);
      inner.position.copy(shift);
      const scaled = new T.Group().add(inner);
      scaled.scale.setScalar(normScale);
      return scaled;
    },
    animate(a, t) {
      // Stopped, every node goes back to where the animation starts
      mixer.setTime(a > 0.01 ? t % length : 0);
      root.updateMatrixWorld(true);
      for (const { mesh, piece } of followers) mesh.matrixWorld.decompose(piece.position, piece.quaternion, piece.scale);
    },
  };
}

/** Names the parts this app adds to a model with this name, so old pictures of it can be spotted. */
export const addedLook = (name) => RIGS.find((rig) => rig.look && rig.name.test(name))?.look;

export function findRig(meshes, name, offset, normScale) {
  const materials = new Set(meshes.map((m) => m.material?.name));
  for (const rig of RIGS) {
    if (!rig.needs.every((n) => materials.has(n)) || (rig.name && !rig.name.test(name))) continue;
    const made = rig.make(workshop(meshes, offset, normScale), meshes);
    if (made) return made;
  }
  return null;
}
