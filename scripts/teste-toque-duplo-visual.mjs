/* TOQUE DUPLO NO SALVAR (bug 48) E "VAZIO" ENQUANTO LÊ (bug 49)
   Dois toques seguidos gravam um só; com o banco ocupado a tela não diz
   que a pessoa não tem nada. Precisa do app rodando (APP_TEST_URL). */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const url = process.env.APP_TEST_URL || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const falhas = [];
try {
  const contexto = await browser.newContext({ viewport: { width: 393, height: 852 } });
  await contexto.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  const page = await contexto.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    const { db, getMeta, setMeta } = await import('/src/db/db.js');
    const { VERSAO_DOCS } = await import('/src/components/Aceite.jsx');
    while (!(await getMeta('manutencao', null))) await new Promise((ok) => setTimeout(ok, 100));
    await setMeta('settings', { ...(await getMeta('settings', {})), nome: 'Praticante de teste', anoNascimento: 1995, faixa: 'azul', pesoKg: 80, onboardingFeito: 1, tourVisto: 1, celebrar: false, aceite: { versao: VERSAO_DOCS, em: new Date().toISOString() } });
    await setMeta('viu_login', true);
    await setMeta('chaves', { cobranca: false }); // Nutrição é Premium: sem cobrança, abre
    await db.academies.add({ nome: 'Academia Teste', arquivada: 0, criadoEm: Date.now() });
  });
  const conta = (t) => page.evaluate(async (x) => (await import('/src/db/db.js')).db[x].count(), t);
  const caso = async (nome, rota, tabela, salvar, preparar) => {
    try {
      await page.goto(`${url}/?go=${rota}`, { waitUntil: 'networkidle' });
      const antes = await conta(tabela);
      await preparar();
      await page.getByRole('button', { name: salvar, exact: true }).last().evaluate((b) => { b.click(); b.click(); });
      await page.waitForTimeout(900);
      assert.equal(await conta(tabela) - antes, 1);
      console.log('ok   ', nome);
    } catch (e) { falhas.push(nome); console.log('FALHA', nome, e.message.split('\n').slice(0, 6).join(' ')); }
  };
  await caso('lesão', 'lesoes', 'injuries', 'Salvar', async () => { await page.getByRole('button', { name: /registrar/i }).first().click(); });
  await caso('parceiro', 'parceiros', 'partners', 'Salvar', async () => {
    await page.getByRole('tab', { name: 'Parceiros' }).click();
    await page.getByRole('button', { name: 'Novo parceiro' }).click();
    await page.locator('[role=dialog] input').first().fill('Fulano');
  });
  await caso('alimento', 'nutricao', 'foods', 'Salvar', async () => {
    await page.getByRole('button', { name: 'Adicionar comida' }).click();
    await page.getByRole('button', { name: /Criar alimento/ }).click();
    await page.getByPlaceholder('Iogurte proteico').fill('Iogurte de teste');
    await page.locator('[role=dialog] input').nth(2).fill('10');
  });

  await caso('rotina', 'nutricao', 'dietPlans', 'Salvar rotina', async () => {
    await page.getByRole('button', { name: 'Nova rotina' }).click();
    await page.locator('[role=dialog] input').first().fill('Rotina de teste');
    await page.locator('[role=dialog]').getByRole('button', { name: /^Mais / }).first().click();
  });

  const vazio = async (nome, rota, texto, tabela) => {
    /* a tela já está aberta em outra rota; a tabela trava e só então ela entra */
    await page.goto(`${url}/?go=ajustes`, { waitUntil: 'networkidle' });
    await page.evaluate(async (t) => {
      const { db } = await import('/src/db/db.js');
      window.solta = false;
      db.transaction('rw', db[t], async () => { while (!window.solta) await db[t].count(); });
    }, tabela);
    await page.evaluate((r) => { history.pushState({}, '', `/?go=${r}`); dispatchEvent(new PopStateEvent('popstate')); }, rota);
    await page.waitForTimeout(1500);
    const disse = await page.getByText(texto).count();
    const lendo = await page.getByText('Carregando…').count();
    await page.evaluate(() => { window.solta = true; });
    if (disse || !lendo) { falhas.push(nome); console.log('FALHA', nome, { disse, lendo }); } else console.log('ok   ', nome);
  };
  await vazio('lesões: não diz "Nada machucado" enquanto lê', 'lesoes', 'Nada machucado', 'injuries');
  await vazio('marcos: não diz "Nenhum marco" enquanto lê', 'conquistas', 'Nenhum marco ainda', 'milestones');
} finally { await browser.close(); }
console.log(falhas.length ? `\n${falhas.length} falha(s)` : '\ntudo certo');
process.exit(falhas.length ? 1 : 0);
