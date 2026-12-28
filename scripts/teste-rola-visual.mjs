/* O ROLA SEM EXCESSO: o parceiro é só o nome (o peso vem do cadastro e
   troca junto), "Novo" abre o cadastro completo por cima do treino, e o
   plano de ataque fica recolhido pra quem nunca usou; aberto, dois toques
   gravam até onde chegou e como acabou. Precisa do npm run dev. */
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const url = process.env.APP_TEST_URL || 'http://127.0.0.1:5173';
const pasta = process.env.APP_SCREENSHOTS || 'artifacts/rola';
await fs.mkdir(pasta, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const largura of [320, 393]) {
    const contexto = await browser.newContext({ viewport: { width: largura, height: 852 }, isMobile: true, hasTouch: true, timezoneId: 'America/Sao_Paulo' });
    await contexto.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
    const page = await contexto.newPage(); const erros = [];
    page.setDefaultTimeout(40000);
    page.on('pageerror', (e) => erros.push(e.message));
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      const { db, getMeta, setMeta } = await import('/src/db/db.js');
      while (!(await getMeta('manutencao', null))) await new Promise((ok) => setTimeout(ok, 100));
      const { VERSAO_DOCS } = await import('/src/components/Aceite.jsx');
      await setMeta('settings', { ...(await getMeta('settings', {})), nome: 'Praticante de teste', anoNascimento: 1995, faixa: 'branca', onboardingFeito: 1, tourVisto: 1, celebrar: false, aceite: { versao: VERSAO_DOCS, em: new Date().toISOString() } });
    });
    const rola = () => page.evaluate(async () => (await (await import('/src/db/db.js')).db.rolls.toArray()).sort((a, b) => a.id - b.id).at(-1));
    const foto = async (alvo, nome) => { await alvo.evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300); await page.screenshot({ path: `${pasta}/${nome}-${largura}.png` }); };
    const chip = (nome) => page.locator('.parceiro-chips').getByRole('button', { name: nome, exact: true });
    const nomeDele = page.getByPlaceholder('Nome ou apelido');
    const salvar = page.getByRole('button', { name: 'Salvar', exact: true });

    /* sem academia nenhuma: o cadastro começa por ela e segue pro parceiro */
    await page.goto(`${url}/?go=treinos&novo=1`, { waitUntil: 'networkidle' });
    await foto(page.locator('.bloco-cor.aula'), 'aula');
    await page.getByRole('button', { name: /Adicionar rola/ }).first().click();
    await page.getByRole('button', { name: /Adicionar parceiro/ }).click();
    await page.getByPlaceholder('Ex.: Gracie Barra Catu').fill('Academia Teste');
    await salvar.last().click();
    await nomeDele.fill('Pedro');
    await page.getByRole('button', { name: 'Mais pesado que eu' }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${pasta}/cadastro-${largura}.png` });
    await salvar.last().click();
    await chip('Pedro').waitFor();
    assert.equal(await chip('Pedro').getAttribute('aria-pressed'), 'true', 'o parceiro novo já fica escolhido');
    assert.equal(await page.locator('.rola-peso').count(), 0, 'o rola não pergunta o peso');

    /* segundo parceiro, mais leve; voltar pro primeiro troca o peso junto */
    await chip('Novo').click();
    await nomeDele.fill('Zé');
    await page.getByRole('button', { name: 'Mais leve que eu' }).click();
    await page.waitForTimeout(700); // passa da trava de toque duplo
    await salvar.last().click();
    await chip('Zé').waitFor();
    await foto(page.locator('.bloco-cor.parceiro'), 'parceiro');

    /* plano: recolhido, abre, dois toques */
    assert.equal(await page.locator('.plano-rola').count(), 0, 'quem nunca usou plano não vê o bloco aberto');
    await page.locator('.plano-convite').click();
    const plano = page.locator('.plano-rola');
    await foto(plano, 'plano-aberto');
    await plano.locator('.chip').first().click();
    const passos = plano.locator('.plano-passo');
    assert.ok(await passos.count() >= 2, 'o plano mostra os passos');
    await passos.nth(1).click();
    await plano.getByRole('button', { name: 'Ele defendeu', exact: true }).click();
    await foto(plano, 'plano-passos');
    const vaza = await page.evaluate(() => [...document.querySelectorAll('.bloco-cor, .plano-passo, .parceiro-chips')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className));
    assert.deepEqual(vaza, [], 'algo vaza pro lado');
    await page.getByRole('button', { name: 'Salvar treino' }).click();
    await page.getByRole('button', { name: 'Salvar treino' }).waitFor({ state: 'hidden' });
    const folha = page.locator('.sheet', { hasText: 'Pra treinar agora' });
    await folha.waitFor();
    assert.match(await folha.textContent(), /Pra treinar agora.*Ele defendeu: .*O plano segue por aqui/s);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${pasta}/depois-de-salvar-${largura}.png` });
    let r = await rola();
    assert.equal(r.pesoRel, 'leve', 'o peso é o do cadastro');
    assert.ok(r.plano.uid && r.plano.peca && r.plano.caminho.length, 'gravou o plano e a peça');
    assert.deepEqual([r.plano.parou, r.plano.encaixou, r.subsAplicadas], ['defendeu', false, []]);

    /* editar: troca o parceiro e encaixou; a finalização entra sozinha, e sai se desmarcar */
    await page.goto(`${url}/?go=treinos&abrir=${r.sessionId}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Editar', exact: true }).first().click();
    await chip('Pedro').click();
    const encaixou = plano.getByRole('button', { name: 'Encaixou', exact: true });
    await encaixou.click(); await encaixou.click(); await encaixou.click();
    await page.getByRole('button', { name: 'Salvar treino' }).click();
    await page.getByRole('button', { name: 'Salvar treino' }).waitFor({ state: 'hidden' });
    await page.waitForTimeout(500);
    r = await rola();
    assert.equal(r.pesoRel, 'pesado', 'trocar o parceiro troca o peso');
    assert.deepEqual([r.plano.encaixou, r.plano.parou, r.subsAplicadas.length], [true, '', 1], 'encaixou põe uma finalização só');

    /* já usou plano: o bloco vem aberto no próximo rola */
    await page.goto(`${url}/?go=treinos&novo=1`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Adicionar rola/ }).first().click();
    await page.locator('.plano-rola').waitFor();

    /* ponto pelo plano: um toque põe, outro tira, desmarcar o resultado tira; o da mão fica */
    await plano.getByRole('button', { name: 'Hip bump, kimura e guilhotina' }).click();
    await passos.first().click();
    const deuCerto = plano.locator('.plano-passos .chip').first();
    const ponto = plano.getByRole('button', { name: /^Raspagem \+2/ });
    const meus = page.locator('.o-que-rolou .subs-bloco').first().locator('.subs-titulo .num');
    assert.equal(await ponto.count(), 0, 'sem resultado não pergunta ponto');
    await deuCerto.click();
    assert.equal(await meus.textContent(), '0 pts', 'o ponto nunca entra sozinho');
    await ponto.click(); assert.equal(await meus.textContent(), '2 pts');
    await ponto.click(); assert.equal(await meus.textContent(), '0 pts', 'tocar de novo tira');
    await ponto.click(); await foto(plano, 'plano-ponto');
    await deuCerto.click(); assert.equal(await meus.textContent(), '0 pts', 'desmarcar o resultado tira o ponto');
    await deuCerto.click(); await ponto.click();
    /* contar a luta depois não duplica nem perde o ponto */
    await plano.getByRole('button', { name: 'Continuar a luta' }).click();
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await page.getByRole('button', { name: 'Voltar pro treino' }).click();
    assert.equal(await meus.textContent(), '0 pts', 'desfazer o resultado na luta deixou o ponto órfão');
    await plano.getByRole('button', { name: 'Continuar a luta' }).click();
    await page.locator('.fluxo-agora .fluxo-opcao').first().click();
    await page.locator('.fluxo-pontos').getByRole('button', { name: /Raspagem/ }).click();
    await page.getByRole('button', { name: 'Voltar pro treino' }).click();
    await page.getByRole('button', { name: 'Salvar treino' }).click();
    await page.getByRole('button', { name: 'Salvar treino' }).waitFor({ state: 'hidden' });
    await page.waitForTimeout(500);
    r = await rola();
    assert.deepEqual([r.ptsMeus, r.linha.pontuou.length], [['raspagem'], 1], 'o ponto entra uma vez só');
    assert.deepEqual(erros, []);
    console.log(`ok ${largura}px`);
    await contexto.close();
  }
} catch (e) {
  for (const [k, c] of browser.contexts().entries()) await c.pages()[0]?.screenshot({ path: `${pasta}/falhou-${k}.png` }).catch(() => {});
  throw e;
} finally { await browser.close(); }
