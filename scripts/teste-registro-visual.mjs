/* O REGISTRO DO TREINO NO CELULAR (bugs 37 a 43)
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
    /* a carga inicial grava as configurações padrão: antes dela, seriam trocadas */
    while (!(await getMeta('manutencao', null))) await new Promise((ok) => setTimeout(ok, 100));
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

  /* 38: mexer na folha não redesenha os cartões da lista atrás dela */
  const cdp = await contexto.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
  await page.waitForTimeout(500);
  await cdp.send('Profiler.takePreciseCoverage'); // zera a conta
  await page.getByPlaceholder('Escreve livre').fill('travei na guarda');
  await page.getByRole('button', { name: 'Adicionar rola' }).click();
  await page.waitForTimeout(300);
  const { result } = await cdp.send('Profiler.takePreciseCoverage');
  const conta = (nome) => result.filter((f) => /pages\/Treinos/.test(f.url)).flatMap((f) => f.functions).filter((f) => f.functionName === nome).reduce((a, f) => a + f.ranges[0].count, 0);
  assert.ok(conta('EditorTreino') > 0, 'a medida não viu a folha redesenhar');
  assert.equal(conta('cartao'), 0, 'mexer na folha redesenhou a lista de treinos');

  /* 42: recarregou sozinho no meio (saiu versão nova): o treino volta */
  await page.reload({ waitUntil: 'networkidle' });
  await salvarTreino.waitFor();
  assert.equal(await page.getByPlaceholder('Escreve livre').inputValue(), 'travei na guarda', 'o treino aberto se perdeu no recarregamento');
  assert.equal(await page.getByText('Nenhum rola adicionado').count(), 0, 'o rola se perdeu no recarregamento');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await salvarTreino.waitFor({ state: 'hidden' });
  await page.goto(`${url}/?go=treinos`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Novo treino' }).waitFor();
  assert.equal(await salvarTreino.count(), 0, 'cancelado não volta');

  /* 43: Parceiros com o banco ocupado não diz que não há academia */
  await page.goto(`${url}/?go=parceiros`, { waitUntil: 'networkidle' });
  for (const [aba, vazio] of [['Academias', 'Nenhuma academia'], ['Professores', 'Cadastre uma academia primeiro']]) {
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.js');
      db.transaction('rw', db.academies, async () => { const ate = Date.now() + 1500; while (Date.now() < ate) await db.academies.count(); });
    });
    await page.getByRole('button', { name: aba }).or(page.getByRole('tab', { name: aba })).first().click();
    await page.getByText('Carregando…').waitFor({ timeout: 1200 });
    assert.equal(await page.getByText(vazio).count(), 0, `${aba}: disse que não há academia com o banco ocupado`);
    await page.getByText('Carregando…').waitFor({ state: 'hidden' });
    await page.waitForTimeout(200);
  }

  /* 45: banco ocupado na abertura (outra aba segurando): espera, nunca mostra vazio */
  const outra = await contexto.newPage();
  await outra.goto(`${url}/?go=termos`, { waitUntil: 'networkidle' });
  await outra.evaluate(async () => {
    const { db } = await import('/src/db/db.js');
    db.transaction('rw', db.sessions, db.rolls, async () => { const ate = Date.now() + 15000; while (Date.now() < ate) await db.sessions.count(); });
  });
  await page.goto(`${url}/?go=painel`);
  await page.getByText('Tentar de novo').waitFor({ timeout: 16000 });
  assert.equal(await page.getByText('Tatame vazio').count(), 0, 'mostrou o tatame vazio com o banco ocupado');
  await page.screenshot({ path: `${pasta}/demorou.png` });
  await page.locator('.placar-ofa').waitFor({ timeout: 20000 });
  assert.equal(await page.getByText('Tatame vazio').count(), 0, 'abriu sem os treinos');
  assert.deepEqual(erros, []);
} catch (e) {
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${pasta}/falhou.png` }).catch(() => {});
  throw e;
} finally { await browser.close(); }
console.log(`Registro do treino verificado. Capturas: ${pasta}`);
