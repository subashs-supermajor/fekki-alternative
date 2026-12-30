import { createStage } from './stage/createStage.js';
import { hydrateProduct, parseGltfBuffer, readImportedRecords, updateImportedPhoto } from './importedProducts.js';
import { addedLook } from './rigs.js';

/** What the stage shows right now, on the studio backdrop, as a JPEG. */
export function studioPicture(stage) {
  const src = stage.canvas;
  const out = document.createElement('canvas');
  const w = (out.width = src.width || 1200);
  const h = (out.height = src.height || 900);
  const ctx = out.getContext('2d');
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.38, 0, w * 0.5, h * 0.38, Math.max(w, h) * 0.72);
  grad.addColorStop(0, '#f3f2ef');
  grad.addColorStop(0.52, '#e6e4e0');
  grad.addColorStop(1, '#d3d0ca');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(src, 0, 0, w, h);
  return out.toDataURL('image/jpeg', 0.9);
}

/**
 * Some models get parts the file does not have, such as the generator's exhaust. A picture saved
 * before that part existed is taken again, once. Returns the new pictures as { id: picture }.
 */
export async function refreshHomePictures() {
  const old = (await readImportedRecords()).filter((r) => {
    const look = addedLook(r.name || '');
    return look && r.photoLook !== look;
  });
  const fresh = {};
  if (!old.length) return fresh;

  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:675px;pointer-events:none';
  box.setAttribute('aria-hidden', 'true');
  document.body.append(box);
  const stage = createStage(box);
  try {
    stage.grid(false);
    for (const record of old) {
      try {
        const product = hydrateProduct(record, await parseGltfBuffer(record.buffer.slice(0)));
        product.view = { ...product.view };
        stage.open(product, true);
        const rig = product._rig;
        // Another model that only shares the name keeps its picture
        if (!rig?.look) continue;
        if (rig.portrait) Object.assign(product.view, rig.portrait);
        stage.home();
        stage.snap();
        stage.tick(0.016);
        stage.still(32);
        const photo = studioPicture(stage);
        await updateImportedPhoto(record.id, photo, rig.look);
        fresh[record.id] = photo;
      } catch (err) {
        console.warn('Could not refresh the picture of', record.id, err);
      }
    }
  } finally {
    stage.dispose();
    box.remove();
  }
  return fresh;
}
