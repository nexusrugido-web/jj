/* O REGISTRO DO TREINO NO CELULAR (bugs 37 a 40)
   Com o banco ocupado, a folha não pode pedir a academia de novo; o treino
   seguinte já vem com a do último; toque duplo não cadastra duas; e nada
   vaza da folha. */
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const url = process.env.APP_TEST_URL || 'http://127.0.0.1:5173';
const pasta = process.env.APP_SCREENSHOTS || 'artifacts/registro';
await fs.mkdir(pasta, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const contexto = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, timezoneId: 'America/Sao_Paulo' });
  await contexto.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  const page = await contexto.newPage(); const erros = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => erros.push(e.message));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    const { getMeta, setMeta } = await import('/src/db/db.js');
    const { VERSAO_DOCS } = await import('/src/components/Aceite.jsx');
    await setMeta('settings', { ...(await getMeta('settings', {})), nome: 'Praticante de teste', anoNascimento: 1995, faixa: 'azul', onboardingFeito: 1, tourVisto: 1, celebrar: false, aceite: { versao: VERSAO_DOCS, em: new Date().toISOString() } });
  });
  await page.goto(`${url}/?go=treinos`, { waitUntil: 'networkidle' });
  const pede = page.getByText('Cadastrar sua academia');
  const marcada = page.locator('.chip.on', { hasText: 'Academia Teste' });
  const salvarTreino = page.getByRole('button', { name: 'Salvar treino' });

  /* primeiro treino: cadastra a academia com toque duplo */
  await page.getByRole('button', { name: 'Novo treino' }).click();
  await pede.click();
  await page.getByPlaceholder('Ex.: Gracie Barra Catu').fill('Academia Teste');
  await page.getByRole('button', { name: 'Salvar', exact: true }).evaluate((b) => { b.click(); b.click(); });
  await marcada.waitFor();
  assert.equal(await page.evaluate(async () => (await import('/src/db/db.js')).db.academies.count()), 1, 'toque duplo cadastrou duas');
  const sempre = page.getByRole('button', { name: /Usar sempre esta academia/ });
  await sempre.scrollIntoViewIfNeeded();
  const [b, folha] = [await sempre.boundingBox(), await page.locator('.bloco-cor.aula').boundingBox()];
  assert.ok(b.x + b.width <= folha.x + folha.width, `"Usar sempre" vaza da folha: ${b.x + b.width} > ${folha.x + folha.width}`);
  const icone = await page.getByRole('button', { name: 'Adicionar rola' }).locator('svg').boundingBox();
  assert.ok(icone.width >= 12, `ícone espremido: ${icone.width}`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${pasta}/folha.png` });
  await salvarTreino.click();
  await salvarTreino.waitFor({ state: 'hidden' });

  /* o seguinte abre com o banco ocupado, como na descida da nuvem */
  await page.goto(`${url}/?go=painel`, { waitUntil: 'networkidle' });
  await page.locator('.placar-ofa').waitFor();
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.js');
    db.transaction('rw', db.academies, async () => { const ate = Date.now() + 2500; while (Date.now() < ate) await db.academies.count(); });
  });
  await page.getByRole('button', { name: 'Registrar treino', exact: true }).first().click();
  await page.getByRole('button', { name: /Novo treino|Salvar treino/ }).first().waitFor();
  if (!await salvarTreino.count()) await page.getByRole('button', { name: 'Novo treino' }).click();
  await salvarTreino.waitFor();
  assert.equal(await page.getByText('Carregando suas academias').count(), 1, 'o banco devia estar ocupado neste ponto');
  assert.equal(await pede.count(), 0, 'pediu a academia de novo com o banco ocupado');
  await marcada.waitFor();
  assert.deepEqual(erros, []);
} finally { await browser.close(); }
console.log(`Registro do treino verificado. Capturas: ${pasta}`);
