/**
 * AR placement for phones whose browser can find the floor itself (WebXR: Android Chrome).
 * Scan the floor, tap to place at real size, drag to move, pinch to zoom, twist to turn, Assemble.
 * iPhone browsers have no WebXR, so ar.html opens Apple's own AR viewer there instead.
 */
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.149.0/+esm';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.149.0/examples/jsm/loaders/GLTFLoader.js/+esm';
import { RoomEnvironment } from 'https://cdn.jsdelivr.net/npm/three@0.149.0/examples/jsm/environments/RoomEnvironment.js/+esm';

const CELL = 0.1; // metres: how finely the scanned floor is remembered
const BELOW = 0.5; // a surface less than this far under the phone is a table or a seat, not the floor
const LEVEL = 0.06; // height difference still counted as the same flat floor
const RAYS = [-0.35, 0, 0.35].flatMap((x) => [-0.35, 0, 0.35].map((y) => [x, y]));
const GREEN = 0x1f9d4c;
const RED = 0xd93a2b;

const floor = new Map(); // "x,z" -> scanned point of an upward-facing surface

function remember(p) {
  floor.set(`${Math.round(p.x / CELL)},${Math.round(p.z / CELL)}`, p);
  if (floor.size > 4000) floor.delete(floor.keys().next().value);
}

/** Has a flat floor big enough for the footprint been seen around `at`? */
function fits(at, width, depth, yaw) {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const hw = width / 2;
  const hd = depth / 2;
  const reach = Math.max(2, Math.round(0.2 / CELL));
  // The centre, the corners and the middle of each side must all be floor at the same height
  for (const [u, v] of [[0, 0], [-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd], [0, -hd], [0, hd], [-hw, 0], [hw, 0]]) {
    const cx = Math.round((at.x + u * cos + v * sin) / CELL);
    const cz = Math.round((at.z - u * sin + v * cos) / CELL);
    let found = false;
    for (let dx = -reach; dx <= reach && !found; dx++)
      for (let dz = -reach; dz <= reach && !found; dz++) {
        const p = floor.get(`${cx + dx},${cz + dz}`);
        if (p && Math.abs(p.y - at.y) < LEVEL) found = true;
      }
    if (!found) return 'Not enough clear floor seen here. Keep scanning around this spot';
  }
  // Nothing already seen inside the footprint may stick up from the floor
  for (const p of floor.values()) {
    const x = p.x - at.x;
    const z = p.z - at.z;
    if (Math.abs(x * cos - z * sin) < hw && Math.abs(x * sin + z * cos) < hd && p.y - at.y > LEVEL)
      return 'Something is in the way here';
  }
  return '';
}

const STYLE = `
#xr{position:fixed;inset:0;z-index:10;display:none;touch-action:none;color:#fff;text-align:center;font:600 16px Figtree,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
#xr.on{display:block}
#xr #xr-exit{position:absolute;top:16px;left:16px;width:48px;min-height:48px;padding:0;border-radius:50%;background:rgba(21,18,16,.55)}
#xr .pill{display:inline-block;border-radius:22px;padding:10px 18px;background:rgba(21,18,16,.7)}
#xr .pill.green{background:#1f9d4c}
#xr .pill.red{background:#d93a2b}
#xr .top{position:absolute;top:20px;left:72px;right:72px}
#xr #xr-guide{position:absolute;left:0;right:0;top:44%;pointer-events:none;text-shadow:0 1px 6px rgba(0,0,0,.7)}
#xr #xr-square{display:block;margin:0 auto;width:64%;max-width:300px;fill:none;stroke:#fff;stroke-width:3;filter:drop-shadow(0 1px 4px rgba(0,0,0,.5))}
#xr #xr-phone{display:block;margin:-46px auto 14px;width:44px;height:80px;animation:sweep 1.8s ease-in-out infinite alternate}
#xr p{margin:0;padding:0 20px}
@keyframes sweep{from{transform:translateX(-46px) rotate(-7deg)}to{transform:translateX(46px) rotate(7deg)}}
#xr .bottom{position:absolute;left:12px;right:12px;bottom:20px;display:flex;flex-direction:column;align-items:center;gap:10px}
#xr .bottom .assemble{min-width:180px;background:#fff}
#xr .hidden{display:none !important}`;

const PHONE = `<svg id="xr-phone" viewBox="0 0 44 80" aria-hidden="true"><rect x="2" y="2" width="40" height="76" rx="8" fill="#151210" stroke="#fff" stroke-width="3"/><path d="M22 30l9 5v10l-9 5-9-5V35zM13 35l9 5 9-5M22 40v10" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`;
const DOTS = 3000;

function createFloorAR(info, colours) {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  const ui = document.createElement('div');
  ui.id = 'xr';
  ui.innerHTML =
    '<div id="xr-guide"><svg id="xr-square" viewBox="0 0 200 90" aria-hidden="true"><path d="M48 4h104l44 82H4z"/></svg>' +
    PHONE + '<p id="xr-status" role="status"></p></div>' +
    `<button id="xr-exit" aria-label="Close">${window.iconSVG('Close')}</button>` +
    '<div class="top"><div class="pill hidden" id="xr-note"></div></div>' +
    '<div class="bottom" id="xr-bottom"><div class="pill hidden" id="xr-size"></div></div>';
  document.body.appendChild(ui);
  const el = (id) => ui.querySelector(`#xr-${id}`);
  const show = (id, on) => el(id).classList.toggle('hidden', !on);
  // A tap on a control must not also place or move the model
  ui.addEventListener('beforexrselect', (e) => {
    if (e.target.closest && e.target.closest('button,.card,.bar,.colours')) e.preventDefault();
  });

  let noteTimer = 0;
  // A short message at the top; with no time it stays until replaced
  function note(text, tone, time) {
    clearTimeout(noteTimer);
    show('note', !!text);
    el('note').textContent = text;
    el('note').className = `pill ${tone || ''}${text ? '' : ' hidden'}`;
    if (time) noteTimer = setTimeout(() => show('note', false), time);
  }

  let renderer;
  let scene;
  let camera;
  let holder; // placed model
  let mixer;
  let action;
  let steps = null;
  let dots; // little circles over the floor found so far
  const dotted = new Set();
  let size;
  let session = null;
  let sources = [];
  let spot = null; // the floor in front, and whether the model fits there
  let placed = false;
  let scale = 1;

  let wanted = info.glb;

  async function load() {
    const gltf = await new GLTFLoader().loadAsync(wanted);
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera();
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

    holder = new THREE.Group();
    holder.visible = false;
    dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.011, 10).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: GREEN, transparent: true, opacity: 0.9, depthWrite: false }), DOTS);
    dots.count = 0;
    dots.frustumCulled = false;
    scene.add(dots, holder);

    wear(gltf);
    renderer.setAnimationLoop(frame);
  }

  /** Puts a loaded file on the marked spot, in place of any other colour. */
  function wear(gltf) {
    const model = gltf.scene;
    // The footprint comes from what can be seen: a piece collapsed to a point would stretch it
    model.updateMatrixWorld(true);
    const box = new THREE.Box3();
    model.traverse((o) => {
      if (!o.isMesh) return;
      const part = new THREE.Box3().setFromObject(o);
      if (part.getSize(new THREE.Vector3()).length() > 0.002) box.union(part);
    });
    size = box.getSize(new THREE.Vector3());
    const middle = box.getCenter(new THREE.Vector3());
    model.position.x -= middle.x; // stands centred on the marked spot
    model.position.z -= middle.z;
    holder.clear();
    holder.add(model);
    mixer = null;
    const clip = gltf.animations.find((a) => a.name === 'assembly');
    if (clip && info.steps && info.steps.length) {
      mixer = new THREE.AnimationMixer(model);
      action = mixer.clipAction(clip);
      action.play();
    }
  }

  async function setModel(url) {
    wanted = url;
    await ready;
    const gltf = await new GLTFLoader().loadAsync(url);
    if (wanted !== url) return; // another colour was picked meanwhile
    if (steps) steps.close();
    wear(gltf);
  }

  const pose = (t) => {
    if (!mixer) return;
    action.time = t;
    mixer.update(0);
  };

  function dot(p) {
    for (let dx = -2; dx <= 2; dx++)
      for (let dz = -2; dz <= 2; dz++) {
        const x = Math.round(p.x / CELL) + dx;
        const z = Math.round(p.z / CELL) + dz;
        const key = `${x},${z}`;
        if (dotted.has(key) || dots.count >= DOTS) continue;
        dotted.add(key);
        dots.setMatrixAt(dots.count++, new THREE.Matrix4().setPosition(x * CELL, p.y + 0.001, z * CELL));
        dots.instanceMatrix.needsUpdate = true;
      }
  }

  function scanning() {
    placed = false;
    spot = null;
    holder.visible = false;
    if (steps) {
      steps.close();
      steps.button.classList.add('hidden');
    }
    floor.clear();
    dotted.clear();
    dots.count = 0;
    dots.visible = true;
    show('guide', true);
    show('square', true);
    show('phone', true);
    el('status').textContent = 'Move your device to start';
    note('');
  }

  function place() {
    if (placed || !spot || !spot.ok) return;
    placed = true;
    scale = 1; // always starts at its real size
    holder.scale.setScalar(1);
    holder.position.copy(spot.at);
    holder.rotation.y = spot.yaw;
    holder.visible = true;
    dots.visible = false;
    show('guide', false);
    if (steps) steps.button.classList.remove('hidden');
    note('Drag to move', '', 2500);
  }

  let sizeTimer = 0;
  function resize(next) {
    scale = Math.min(3, Math.max(0.25, next));
    const shown = Math.abs(scale - 1) < 0.04 ? 1 : scale;
    holder.scale.setScalar(shown);
    el('size').textContent = `${Math.round(shown * 100)}%`;
    show('size', true);
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => show('size', false), 1200);
  }

  // Fingers are read from the AR session itself: screen touch events do not reliably arrive in AR.
  // One finger slides the model over the floor; two fingers zoom it and, twisted, turn it
  let pinch = 0;
  let twist = null;
  let grab = null;

  /** The point of the floor under a finger. */
  function under(finger, xrFrame, reference) {
    const pose = xrFrame.getPose(finger.targetRaySpace, reference);
    if (!pose) return null;
    const m = pose.transform.matrix;
    if (m[9] < 0.05) return null; // the finger is above the horizon
    const far = (holder.position.y - m[13]) / -m[9];
    if (far < 0 || far > 8) return null;
    return new THREE.Vector3(m[12] - m[8] * far, holder.position.y, m[14] - m[10] * far);
  }

  function gestures(xrFrame, reference) {
    const fingers = placed ? Array.from(session.inputSources).filter((s) => s.targetRayMode === 'screen' && s.gamepad) : [];
    if (fingers.length !== 1) grab = null;
    if (fingers.length !== 2) {
      pinch = 0;
      twist = null;
    }
    if (fingers.length === 1) {
      const at = under(fingers[0], xrFrame, reference);
      if (!at) return;
      if (grab) holder.position.copy(at).add(grab);
      else grab = holder.position.clone().sub(at);
    } else if (fingers.length === 2) {
      const [a, b] = fingers.map((s) => [(s.gamepad.axes[0] * window.innerWidth) / 2, (s.gamepad.axes[1] * window.innerHeight) / 2]);
      const apart = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (pinch) resize((scale * apart) / pinch);
      if (twist !== null) holder.rotation.y -= Math.atan2(Math.sin(angle - twist), Math.cos(angle - twist));
      pinch = apart;
      twist = angle;
    }
  }

  const viewer = new THREE.Vector3();
  const up = new THREE.Vector3();
  const matrix = new THREE.Matrix4();

  function frame(now, xrFrame) {
    if (!session || !xrFrame) return;
    const reference = renderer.xr.getReferenceSpace();
    gestures(xrFrame, reference);
    const eye = xrFrame.getViewerPose(reference);
    if (eye && !placed) {
      viewer.copy(eye.transform.position);
      let at = null;
      sources.forEach((source, i) => {
        const hit = xrFrame.getHitTestResults(source)[0];
        const where = hit && hit.getPose(reference);
        if (!where) return;
        matrix.fromArray(where.transform.matrix);
        up.setFromMatrixColumn(matrix, 1);
        if (up.y < 0.95) return; // a wall or a slope
        const p = new THREE.Vector3().setFromMatrixPosition(matrix);
        if (viewer.y - p.y < BELOW) return;
        remember(p);
        dot(p);
        if (RAYS[i][0] === 0 && RAYS[i][1] === 0) at = p;
      });
      if (at) {
        const yaw = Math.atan2(viewer.x - at.x, viewer.z - at.z); // faces the person
        const problem = fits(at, size.x, size.z, yaw);
        spot = { at, yaw, ok: !problem };
        // The dots say it all: green where the model fits, red where it does not
        const blocked = problem.startsWith('Something');
        dots.material.color.setHex(problem ? RED : GREEN);
        show('guide', !!problem);
        show('square', false);
        show('phone', !blocked);
        el('status').textContent = blocked ? '' : 'Keep moving';
        note(blocked ? 'Space blocked' : '', 'red');
      } else {
        spot = null;
        show('guide', true);
        show('square', true);
        show('phone', true);
        el('status').textContent = 'Move your device to start';
        note('');
      }
    }
    renderer.render(scene, camera);
  }

  /** Must be called straight from a tap, which is why the model is loaded beforehand. */
  async function start() {
    const next = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test', 'dom-overlay'],
      domOverlay: { root: ui },
    });
    ui.classList.add('on');
    next.addEventListener('end', () => {
      sources = [];
      session = null;
      ui.classList.remove('on');
      scanning();
    });
    next.addEventListener('select', place);
    await renderer.xr.setSession(next);
    const space = await next.requestReferenceSpace('viewer');
    sources = await Promise.all(RAYS.map(([x, y]) =>
      next.requestHitTestSource({ space, offsetRay: new XRRay({ x: 0, y: 0, z: 0 }, { x, y, z: -1, w: 0 }) })));
    session = next;
    scanning();
  }

  el('exit').onclick = () => session && session.end();

  if (colours) el('bottom').append(colours);
  const ready = load().then(() => {
    if (!mixer) return;
    steps = window.createSteps(pose, (on) => {
      steps.button.classList.toggle('hidden', on || !placed);
      if (colours) colours.classList.toggle('hidden', on);
    });
    steps.button.classList.add('hidden');
    el('bottom').append(steps.box, steps.button);
  });

  return { ready, start, setModel };
}

window.createFloorAR = createFloorAR; // ar.html is plain old JavaScript, so no import there
