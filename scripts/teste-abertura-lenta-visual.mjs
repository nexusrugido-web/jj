/* ABERTURA LENTA: passou de 4,5 s, o socorro aparece; o app terminou de
   abrir, o socorro sai da frente. Precisa do npm run dev. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const url = process.env.APP_TEST_URL || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 393, height: 852 } });
  let soltar; const espera = new Promise((ok) => { soltar = ok; });
  await page.route('**/src/main.jsx*', async (r) => { await espera; await r.continue(); });
  await page.goto(url, { waitUntil: 'commit' });
  const socorro = page.locator('#socorro');
  await socorro.waitFor({ state: 'visible', timeout: 15000 });
  soltar();
  await page.locator('#root > *').first().waitFor({ state: 'attached', timeout: 45000 });
  await page.waitForTimeout(1500);
  assert.equal(await socorro.isVisible(), false, 'o app abriu e o socorro continuou por cima');
  console.log('ok: o socorro some quando o app abre');
} finally { await browser.close(); }
