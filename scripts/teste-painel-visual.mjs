/* O Painel no computador fica em duas colunas; no celular, uma só, com a
   ordem de sempre. E o subtítulo "jiu-jitsu" não volta pra marca. */
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const url = process.env.APP_TEST_URL || 'http://127.0.0.1:5173';
const pasta = process.env.APP_SCREENSHOTS || 'artifacts/painel';
await fs.mkdir(pasta, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const larguras = [
    ['celular-estreito', { width: 320, height: 700 }, 1], ['celular-360', { width: 360, height: 780 }, 1],
    ['celular', { width: 393, height: 852 }, 1], ['tablet', { width: 1024, height: 800 }, 1],
    ['limite', { width: 1200, height: 800 }, 2], ['notebook', { width: 1534, height: 730 }, 2], ['monitor', { width: 1920, height: 1000 }, 2],
  ];
  /* duas larguras por vez: com todas juntas o boot demora e o app mostra o socorro */
  await Promise.all([1, 2].map(async () => { for (let l; (l = larguras.shift());) {
    const [nome, viewport, colunas] = l;
    const contexto = await browser.newContext({ viewport, timezoneId: 'America/Sao_Paulo' });
    await contexto.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
    const page = await contexto.newPage(); const erros = [];
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => erros.push(e.message));
    await page.goto(url, { waitUntil: 'networkidle' });
    /* a mesma aba nos três históricos: abrir do zero é o que demora */
    for (const treinos of [0, 2, 12]) {
    const caso = `${nome}-${treinos}`;
    await page.evaluate(async (n) => {
      const { db, getMeta, setMeta } = await import('/src/db/db.js');
      const { VERSAO_DOCS } = await import('/src/components/Aceite.jsx');
      await setMeta('settings', { ...(await getMeta('settings', {})), nome: 'Praticante de teste', anoNascimento: 1995, faixa: 'branca', metaSemanal: 3, onboardingFeito: 1, tourVisto: 1, celebrar: false, aceite: { versao: VERSAO_DOCS, em: new Date().toISOString() } });
      localStorage.removeItem('painelVerMais');
      await db.sessions.clear(); await db.rolls.clear();
      for (let i = 0; i < n; i++) {
        const d = new Date(Date.now() - (i * 3 + 7) * 864e5).toISOString().slice(0, 10);
        const sid = await db.sessions.add({ data: d, tipo: 'gi', duracao: 60, criadoEm: Date.now() });
        await db.rolls.add({ sessionId: sid, data: d, subsAplicadas: ['Armlock'], subsSofridas: ['Triângulo'], tecMeus: {}, tecDele: {}, criadoEm: Date.now() });
      }
    }, treinos);
    await page.goto(`${url}/?go=painel`, { waitUntil: 'networkidle' });
    await page.locator('.placar-ofa').waitFor();
    await page.waitForTimeout(900);
    const [a, b] = await page.locator('.painel-cols > div').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().toJSON()));
    assert.equal(Math.abs(a.top - b.top) < 2 ? 2 : 1, colunas, `${caso}: número de colunas`);
    console.log(caso, 'alturas', Math.round(a.height), Math.round(b.height));
    await page.screenshot({ path: `${pasta}/${caso}.png`, fullPage: true });
    if (treinos) {
      const ritmo = page.getByRole('button', { name: /mudar o ritmo|ver a meta/ });
      assert.equal(await ritmo.count(), colunas === 2 ? 1 : 0, `${caso}: o ritmo fora do Ver mais só no computador`);
      await page.locator('.ver-mais-painel').click();
      assert.equal(await ritmo.count(), 1, `${caso}: o ritmo não pode sumir nem repetir`);
    }
    assert.equal(await page.locator('.brand-sub').count(), 0, `${caso}: subtítulo na marca`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${caso}: vaza na largura`);
    /* a página esconde a sobra, então o vazamento não aparece na conta de cima */
    const cortados = await page.locator('.page-head .btn').evaluateAll((l) => l.filter((e) => e.getBoundingClientRect().right > innerWidth).map((e) => e.textContent));
    assert.deepEqual(cortados, [], `${caso}: botão cortado no topo`);
    assert.deepEqual(erros, [], `${caso}: erros`);
    }
    await contexto.close();
  } }));
} finally { await browser.close(); }
console.log(`Painel verificado em 7 larguras e 3 históricos. Capturas: ${pasta}`);
