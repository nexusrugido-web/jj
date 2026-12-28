/* A ABERTURA COM SINAL RUIM (bug 45)
   A rede não dá erro, só não responde. Quem já abriu o app uma vez tem de
   ver a tela mesmo assim, e a fonte do Google não pode segurar nada.
   Precisa do dist pronto (npm run build). */
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const dist = process.env.APP_DIST || 'dist';
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/json' };
let pendurada = false;
const servidor = http.createServer((q, r) => {
  if (pendurada) return;
  let f = path.join(dist, decodeURIComponent(q.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html');
  r.writeHead(200, { 'content-type': tipos[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
});
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${servidor.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const contexto = await browser.newContext({ viewport: { width: 393, height: 852 } });
  /* tudo de fora fica pendurado desde o começo, fonte inclusive */
  await contexto.route((u) => u.origin !== new URL(url).origin, () => {});
  const page = await contexto.newPage();
  page.setDefaultTimeout(15000);
  const abriu = () => page.waitForFunction(() => document.getElementById('root').innerText.length > 80 && !/carregando o tatame/i.test(document.getElementById('root').innerText));
  await page.goto(url, { waitUntil: 'commit' });
  await abriu();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  /* a segunda abertura passa pelo service worker e guarda o código do app */
  await page.goto(url, { waitUntil: 'commit' });
  await abriu();
  await page.waitForFunction(async () => (await caches.match(document.querySelector('script[type=module][src]').src)));
  pendurada = true;
  const t = Date.now();
  await page.goto(url, { waitUntil: 'commit' });
  await abriu();
  const levou = Date.now() - t;
  assert.ok(levou < 9000, `sem resposta da rede levou ${levou} ms`);
  console.log(`Abertura com a rede pendurada verificada: ${levou} ms`);
} finally {
  await browser.close();
  servidor.closeAllConnections();
  servidor.close();
}
