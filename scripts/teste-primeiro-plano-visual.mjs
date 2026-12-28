/* PRIMEIRO PLANO: quem nunca usou vê um plano indicado; "Usar no próximo
   treino" deixa ele marcado no primeiro rola. Sem resposta não conta como
   uso e continua valendo pro próximo. Precisa do npm run dev. */
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const url = process.env.APP_TEST_URL || 'http://127.0.0.1:5173';
const pasta = process.env.APP_SCREENSHOTS || 'artifacts/primeiro-plano';
await fs.mkdir(pasta, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const contexto = await browser.newContext({ viewport: { width: 320, height: 800 }, isMobile: true, hasTouch: true, timezoneId: 'America/Sao_Paulo' });
  await contexto.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  const page = await contexto.newPage(); const erros = [];
  page.setDefaultTimeout(40000);
  page.on('pageerror', (e) => erros.push(e.message));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    const { getMeta, setMeta } = await import('/src/db/db.js');
    while (!(await getMeta('manutencao', null))) await new Promise((ok) => setTimeout(ok, 100));
    const { VERSAO_DOCS } = await import('/src/components/Aceite.jsx');
    await setMeta('settings', { ...(await getMeta('settings', {})), nome: 'Praticante de teste', anoNascimento: 1995, faixa: 'branca', onboardingFeito: 1, tourVisto: 1, celebrar: false, aceite: { versao: VERSAO_DOCS, em: new Date().toISOString() } });
  });
  const banco = () => page.evaluate(async () => {
    const { db, getMeta } = await import('/src/db/db.js');
    return { rolas: (await db.rolls.toArray()).sort((a, b) => a.id - b.id), marcado: (await getMeta('settings', {})).planoDoProximo ?? null };
  });
  const cartao = page.locator('.primeiro-plano');
  const passos = page.locator('.plano-passo');
  const novoRola = async () => {
    await page.goto(`${url}/?go=treinos&novo=1`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Adicionar rola/ }).first().click();
    await passos.first().waitFor();
  };
  const salvar = async () => {
    await page.getByRole('button', { name: 'Salvar treino' }).click();
    await page.getByRole('button', { name: 'Salvar treino' }).waitFor({ state: 'hidden' });
    await page.waitForTimeout(500);
  };

  await page.goto(`${url}/?go=planos`, { waitUntil: 'networkidle' });
  await cartao.getByRole('button', { name: 'Usar no próximo treino' }).click();
  await cartao.getByRole('button', { name: 'Já está marcado' }).waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${pasta}/planos.png` });
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.primeiro-plano, .primeiro-plano *')].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')), false, 'vaza pro lado');
  const { marcado } = await banco();
  assert.ok(marcado, 'a marca não gravou');

  /* não respondeu: não é uso, e a marca fica */
  await novoRola();
  await page.getByRole('button', { name: 'Adicionar rola' }).click();
  assert.equal(await page.locator('.plano-rola').count(), 0, 'o segundo rola não repete o plano');
  await salvar();
  let b = await banco();
  assert.deepEqual([b.rolas.map((r) => r.plano ?? null), b.marcado], [[null, null], marcado], 'plano sem resposta contou como usado');

  /* respondeu: conta, e a marca sai */
  await novoRola();
  await passos.nth(1).click();
  await page.locator('.plano-rola').getByRole('button', { name: 'Ele defendeu', exact: true }).click();
  await page.screenshot({ path: `${pasta}/rola.png` });
  await salvar();
  b = await banco();
  const p = b.rolas.at(-1).plano;
  assert.deepEqual([p.uid, p.parou, 'sugerido' in p, b.marcado], [marcado, 'defendeu', false, null]);
  await page.goto(`${url}/?go=planos`, { waitUntil: 'networkidle' });
  await page.getByText('Meus planos').first().waitFor();
  assert.equal(await cartao.count(), 0, 'já usou: o cartão sai');
  assert.deepEqual(erros, []);
  console.log('ok: primeiro plano');
} catch (e) {
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${pasta}/falhou.png` }).catch(() => {});
  throw e;
} finally { await browser.close(); }
