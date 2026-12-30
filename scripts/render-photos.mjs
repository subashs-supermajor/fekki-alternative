// Re-renders public/photos from the 3D models.
// 1. npm run dev   2. npm i -D playwright && npx playwright install chromium   3. node scripts/render-photos.mjs
import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const id of ['ebike', 'skid', 'mower', 'grill']) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto(`${url}#${id}`);
  await page.waitForSelector('#bar', { timeout: 180000 });
  await page.addStyleTag({ content: '#top,#card,#bar,#hint,#tag,.ghost{display:none!important}' });
  await page.evaluate(() => { const s = window.__stage; s.pad(0, 0, 0, 0); s.snap(); s.tick(0.016); });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__stage.still(64));
  await page.screenshot({ path: new URL(`../public/photos/${id}.jpg`, import.meta.url).pathname, type: 'jpeg', quality: 90, timeout: 180000 });
  await page.close();
  console.log('rendered', id);
}
await browser.close();
