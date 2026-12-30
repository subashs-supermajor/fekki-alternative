/**
 * AR placement for phones whose browser can find the floor itself (WebXR: Android Chrome).
 * Scan the floor, see green or red, tap to place at real size, pinch to resize.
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

const ICONS = {
  Back: '<path d="M15 5l-7 7 7 7"/>',
  Next: '<path d="M9 5l7 7-7 7"/>',
  Pause: '<path d="M9 6v12M15 6v12"/>',
  Play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  Replay: '<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5"/>',
  Close: '<path d="M6 6l12 12M18 6L6 18"/>',
};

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
#xr{position:fixed;inset:0;z-index:10;display:none;touch-action:none;color:#151210;text-align:center;font:600 16px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
#xr.on{display:block}
#xr .top{position:absolute;top:16px;left:16px;right:70px}
#xr .bottom{position:absolute;left:12px;right:12px;bottom:24px}
#xr .pill{display:inline-block;background:rgba(255,255,255,.94);border-radius:18px;padding:9px 16px}
#xr .pill.green{background:#1f9d4c;color:#fff}
#xr .pill.red{background:#d93a2b;color:#fff}
#xr #xr-exit{position:absolute;top:12px;right:12px}
#xr small{display:block;font-weight:400;font-size:12px}
#xr #xr-card{margin-bottom:10px}
#xr .hidden{display:none !important}`;

function createFloorAR(info) {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  const ui = document.createElement('div');
  ui.id = 'xr';
  ui.innerHTML =
    '<div class="top"><div class="pill" id="xr-status" role="status"></div></div>' +
    '<button class="alt icon" id="xr-exit"></button>' +
    '<div class="bottom"><div class="pill hidden" id="xr-size"></div>' +
    '<div id="xr-steps" class="hidden"><div class="pill" id="xr-card" aria-live="polite"></div><div>' +
    '<button class="alt icon" id="xr-prev"></button> <button class="alt icon" id="xr-pause"></button> ' +
    '<button class="alt icon" id="xr-next"></button> <button class="alt icon" id="xr-done"></button></div></div>' +
    '<div><button class="alt hidden" id="xr-assemble">Assemble</button> <button class="alt hidden" id="xr-move">Move</button></div></div>';
  document.body.appendChild(ui);
  const el = (id) => ui.querySelector(`#xr-${id}`);
  const show = (id, on) => el(id).classList.toggle('hidden', !on);
  const label = (id, name) => {
    el(id).innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
    el(id).setAttribute('aria-label', name);
  };
  label('exit', 'Close');
  label('prev', 'Back');
  label('next', 'Next');
  label('done', 'Close');
  // A tap on a button must not also place the model
  for (const b of ui.querySelectorAll('button')) b.addEventListener('beforexrselect', (e) => e.preventDefault());

  const say = (text, tone) => {
    el('status').textContent = text;
    el('status').className = `pill ${tone || ''}`;
  };

  let renderer;
  let scene;
  let camera;
  let holder; // placed model
  let marker; // the footprint drawn on the floor
  let fill;
  let edge;
  let mixer;
  let action;
  let size;
  let session = null;
  let sources = [];
  let spot = null; // where the marker is, and whether the model fits there
  let placed = false;
  let scale = 1;
  let step = -1;
  let time = 0;
  let playing = false;
  let rest = 0;

  async function load() {
    const gltf = await new GLTFLoader().loadAsync(info.glb);
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera();
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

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
    holder = new THREE.Group();
    holder.add(model);
    holder.visible = false;
    const shade = new THREE.Mesh(new THREE.CircleGeometry(0.5, 40), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.22, depthWrite: false }));
    shade.rotation.x = -Math.PI / 2;
    shade.position.y = 0.002;
    shade.scale.set(size.x, size.z, 1);
    holder.add(shade);

    marker = new THREE.Group();
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    fill = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.38, depthWrite: false }));
    edge = new THREE.LineSegments(new THREE.EdgesGeometry(plane), new THREE.LineBasicMaterial());
    marker.add(fill, edge);
    marker.visible = false;
    scene.add(holder, marker);

    const clip = gltf.animations.find((a) => a.name === 'assembly');
    if (clip && info.steps && info.steps.length > 1) {
      mixer = new THREE.AnimationMixer(model);
      action = mixer.clipAction(clip);
      action.play();
    }
    renderer.setAnimationLoop(frame);
  }

  const pose = (t) => {
    if (!mixer) return;
    time = t;
    action.time = t;
    mixer.update(0);
  };
  const settled = (n) => info.intro + (n + 0.85) * info.seconds;

  function goStep(n, from) {
    step = n;
    playing = true;
    rest = 0;
    el('card').innerHTML = '<small></small><span></span>';
    el('card').firstChild.textContent = `Step ${n + 1} of ${info.steps.length}`;
    el('card').lastChild.textContent = info.steps[n];
    el('prev').disabled = n === 0;
    el('next').disabled = n === info.steps.length - 1;
    label('pause', 'Pause');
    pose(from === undefined ? info.intro + n * info.seconds + 0.01 : from);
  }

  function assembling(on) {
    show('steps', on);
    show('assemble', !on && placed && !!mixer);
    if (on) return goStep(0);
    playing = false;
    step = -1;
    pose(0);
  }

  function play(seconds) {
    if (!playing) return;
    if (time < settled(step)) return pose(Math.min(settled(step), time + seconds));
    rest += seconds;
    if (rest < 0.9) return;
    if (step < info.steps.length - 1) return goStep(step + 1);
    playing = false;
    label('pause', 'Replay');
  }

  function scanning() {
    placed = false;
    holder.visible = false;
    assembling(false);
    show('assemble', false);
    show('move', false);
    say('Point at the floor and move the phone slowly');
  }

  function place() {
    if (placed || !spot || !spot.ok) return;
    placed = true;
    scale = 1; // always starts at its real size
    holder.scale.setScalar(1);
    holder.position.copy(spot.at);
    holder.rotation.y = spot.yaw;
    holder.visible = true;
    marker.visible = false;
    show('assemble', !!mixer);
    show('move', true);
    say('Pinch to resize. Drag with one finger to turn');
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

  let pinch = 0;
  let dragX = null;
  const apart = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  ui.addEventListener('touchstart', (e) => {
    if (e.target.closest('button')) return;
    pinch = e.touches.length === 2 ? apart(e.touches) : 0;
    dragX = e.touches.length === 1 ? e.touches[0].clientX : null;
  });
  ui.addEventListener('touchmove', (e) => {
    if (!placed) return;
    e.preventDefault();
    if (e.touches.length === 2 && pinch) {
      const now = apart(e.touches);
      resize((scale * now) / pinch);
      pinch = now;
    } else if (e.touches.length === 1 && dragX !== null) {
      holder.rotation.y += (e.touches[0].clientX - dragX) * 0.01;
      dragX = e.touches[0].clientX;
    }
  }, { passive: false });
  ui.addEventListener('touchend', () => {
    pinch = 0;
    dragX = null;
  });

  let last = 0;
  const viewer = new THREE.Vector3();
  const up = new THREE.Vector3();
  const matrix = new THREE.Matrix4();

  function frame(now, xrFrame) {
    const seconds = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (!session || !xrFrame) return;
    play(seconds);
    const reference = renderer.xr.getReferenceSpace();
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
        if (RAYS[i][0] === 0 && RAYS[i][1] === 0) at = p;
      });
      if (at) {
        const yaw = Math.atan2(viewer.x - at.x, viewer.z - at.z); // faces the person
        const problem = fits(at, size.x, size.z, yaw);
        spot = { at, yaw, ok: !problem };
        marker.visible = true;
        marker.position.copy(at);
        marker.rotation.y = yaw;
        marker.scale.set(size.x, 1, size.z);
        fill.material.color.setHex(problem ? RED : GREEN);
        edge.material.color.setHex(problem ? RED : GREEN);
        say(problem || 'Good spot. Tap to place', problem ? 'red' : 'green');
      } else {
        spot = null;
        marker.visible = false;
        say('No floor found here. Point lower and move slowly', 'red');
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
    floor.clear();
    ui.classList.add('on');
    next.addEventListener('end', () => {
      sources = [];
      session = null;
      ui.classList.remove('on');
      scanning();
      marker.visible = false;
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
  el('move').onclick = scanning;
  el('assemble').onclick = () => assembling(true);
  el('done').onclick = () => assembling(false);
  el('prev').onclick = () => step > 0 && goStep(step - 1);
  el('next').onclick = () => step < info.steps.length - 1 && goStep(step + 1);
  el('pause').onclick = () => {
    if (playing) {
      playing = false;
      label('pause', 'Play');
    } else if (el('pause').getAttribute('aria-label') === 'Replay') goStep(0);
    else goStep(step, Math.min(time, settled(step)));
  };

  return { ready: load(), start };
}

window.createFloorAR = createFloorAR; // ar.html is plain old JavaScript, so no import there
