import { chromium } from 'playwright';
import { createServer } from 'vite';

/* ============================================================
   COMPRA COM O APP ABERTO, TELAS DE ERRO E TOQUE DUPLO

   No Chrome, com Supabase de mentira: nada sai do computador e
   nenhuma compra é feita.
   ============================================================ */
process.env.VITE_SUPABASE_URL = 'https://falso.supabase.co';
process.env.VITE_SUPABASE_ANON_KEY = 'chave-falsa';
process.env.VITE_VAPID_PUBLICA = 'chave-falsa';
const servidor = await createServer({ server: { port: 5198, strictPort: true }, logLevel: 'error' });
await servidor.listen();
const app = 'http://localhost:5198';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const vence = Math.floor(Date.now() / 1000) + 3600 * 5;
const usuario = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'teste@exemplo.com', app_metadata: {}, user_metadata: {}, identities: [], created_at: new Date().toISOString() };
const sessao = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: usuario.id, exp: vence, role: 'authenticated' })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 18000, expires_at: vence, user: usuario };
const AULA = { id: 'p0123456789abcde', titulo: 'Aula paga de teste', duracao: 300, tipo: 'aula', temas: ['passagem'], posicoes: [], acesso: 'todos', ativo: true, atualizado_em: new Date().toISOString() };

const navegador = await chromium.launch({ channel: 'chrome', headless: true });
let falhas = 0;
const ok = (nome, bom, veio = '') => { if (!bom) falhas++; console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `: veio ${JSON.stringify(veio)}`}`); };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/* abre o app já logado, com o primeiro acesso feito */
async function abrir(nuvem, { rota = 'painel', ajustes = {}, antes = null } = {}) {
  const contexto = await navegador.newContext({ serviceWorkers: 'block', viewport: { width: 393, height: 852 }, hasTouch: true });
  await contexto.route('**/*', async (rotaDeRede) => {
    const req = rotaDeRede.request();
    const u = new URL(req.url());
    if (u.origin === app) return rotaDeRede.continue();
    if (u.host !== 'falso.supabase.co') return rotaDeRede.abort();
    const responde = (json, status = 200) => rotaDeRede.fulfill({ status, headers: cors, json }).catch(() => {});
    if (req.method() === 'OPTIONS') return rotaDeRede.fulfill({ status: 204, headers: cors });
    if (u.pathname.startsWith('/auth/')) return responde(u.pathname.endsWith('/token') ? sessao : usuario);
    if (u.pathname.endsWith('/chave')) return responde([{ id: 'cobranca', ligada: true, porcentagem: 100 }]);
    if (u.pathname.endsWith('/link')) return responde([{ chave: 'assinatura_anual', url: 'https://pay.cakto.com.br/teste' }]);
    if (u.pathname.endsWith('/rpc/acervo_desde')) return responde([AULA]);
    if (u.pathname.endsWith('/rpc/abrir_aula')) return nuvem.aula === 'erro' ? responde({ message: 'falhou' }, 500) : responde(nuvem.aula ?? null);
    if (u.pathname.endsWith('/rpc/meu_acesso')) {
      nuvem.consultas = (nuvem.consultas || 0) + 1;
      const premium = !!nuvem.premium;
      if (nuvem.acessoFora) return responde({ message: 'fora' }, 500);
      const demora = nuvem.demora || 0;
      nuvem.demora = 0; // só a próxima consulta demora
      await espera(demora);
      return responde([{ premium, status: premium ? 'ativa' : 'sem_assinatura', vence_em: premium ? new Date(Date.now() + 3e10).toISOString() : null }]);
    }
    if (u.pathname.includes('/rpc/')) return responde(null);
    return responde([]);
  });
  await contexto.addInitScript((s) => {
    localStorage.setItem('sb-falso-auth-token', JSON.stringify(s));
    window.abertos = [];
    window.open = (url) => { window.abertos.push(url); return null; };
  }, sessao);
  if (antes) await contexto.addInitScript(antes);
  const p = await contexto.newPage();
  p.setDefaultTimeout(20000);
  await p.goto(app);
  await p.waitForFunction(() => !/carregando o tatame/i.test(document.querySelector('#root')?.innerText || 'carregando o tatame'), null, { timeout: 60000 });
  await p.evaluate(async (extra) => {
    const { DEFAULT_SETTINGS, setMeta } = await import('/src/db/db.js');
    const { VERSAO_DOCS } = await import('/src/components/Aceite.jsx');
    await setMeta('settings', { ...DEFAULT_SETTINGS, nome: 'Teste', anoNascimento: 1995, onboardingFeito: 1, tourVisto: 1, celebrar: false, aceite: { versao: VERSAO_DOCS, em: new Date().toISOString() }, ...extra });
    await setMeta('viu_login', true);
  }, ajustes);
  await p.goto(`${app}/?go=${rota}`);
  await p.locator('.page').first().waitFor();
  await espera(2500);
  return p;
}
const acesso = (p) => p.evaluate(async () => (await (await import('/src/db/db.js')).getMeta('acesso', null))?.premium);
const liberou = (p, ms = 25000) => p.getByText('Premium liberado').waitFor({ timeout: ms }).then(() => true, () => false);
const voltarProApp = (p) => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
async function assinar(p) {
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('abrir-oferta', { detail: {} })));
  await p.getByRole('button', { name: 'Assinar o Premium' }).click();
}
/* dois toques no mesmo lugar, como o dedo faz */
async function toqueDuplo(p, alvo, intervalo) {
  await alvo.scrollIntoViewIfNeeded();
  await espera(400);
  const c = await alvo.boundingBox();
  const x = c.x + c.width / 2; const y = c.y + c.height / 2;
  await p.mouse.click(x, y);
  if (intervalo) await espera(intervalo);
  await p.mouse.click(x, y);
  await espera(1200);
}
const linhas = (p, tabela) => p.evaluate(async (t) => (await import('/src/db/db.js')).db[t].toArray(), tabela);

const casos = {
  async 'compra com o app aberto'() {
    const nuvem = {};
    const p = await abrir(nuvem);
    await assinar(p);
    ok('Assinar abre o pagamento', /cakto/.test((await p.evaluate(() => window.abertos))[0] || ''), await p.evaluate(() => window.abertos));
    nuvem.acessoFora = true;
    await voltarProApp(p); await espera(1500);
    ok('servidor fora na volta: não libera quem não pagou', !(await acesso(p)));
    nuvem.acessoFora = false; nuvem.premium = true;
    ok('pagamento caiu com o app aberto: libera sozinho', await liberou(p));
    nuvem.acessoFora = true;
    await voltarProApp(p); await espera(1500);
    ok('servidor fora depois: não tira o Premium de quem pagou', await acesso(p));
    return p;
  },
  async 'app recarregou durante o pagamento'() {
    const nuvem = {};
    const p = await abrir(nuvem);
    await assinar(p);
    await p.reload(); await p.locator('.page').first().waitFor(); await espera(4000);
    nuvem.premium = true;
    ok('o celular fechou o app no meio e o pagamento caiu depois: libera sozinho', await liberou(p));
    return p;
  },
  async 'resposta atrasada'() {
    const nuvem = {};
    const p = await abrir(nuvem);
    await assinar(p);
    nuvem.demora = 6000;
    await voltarProApp(p); await espera(500);
    nuvem.premium = true;
    await voltarProApp(p);
    await liberou(p);
    await espera(7000);
    ok('resposta antiga chegando depois não tira o Premium', await acesso(p));
    return p;
  },
  async 'pagamento horas depois'() {
    const nuvem = {};
    const p = await abrir(nuvem);
    nuvem.premium = true;
    await voltarProApp(p);
    ok('pagou horas depois (boleto) e voltou pro app: libera', await liberou(p, 8000));
    return p;
  },
  async 'avisos'() {
    const permissao = (inicial, resposta) => `(() => { let p = '${inicial}';
      Object.defineProperty(Notification, 'permission', { configurable: true, get: () => p });
      Notification.requestPermission = async () => { window.pedidos = (window.pedidos || 0) + 1; await new Promise((r) => setTimeout(r, 300)); p = '${resposta}'; return p; }; })()`;
    let p = await abrir({}, { rota: 'ajustes', antes: permissao('denied', 'denied') });
    await p.getByText('Avisos', { exact: true }).first().click();
    ok('já bloqueado: explica como liberar', await p.getByText('Você bloqueou os avisos').waitFor({ timeout: 5000 }).then(() => true, () => false));
    await p.context().close();
    p = await abrir({}, { rota: 'ajustes', antes: permissao('default', 'denied') });
    await p.getByText('Avisos', { exact: true }).first().click();
    await toqueDuplo(p, p.getByRole('button', { name: 'Ligar avisos' }), 100);
    ok('negou na hora: um pedido só', (await p.evaluate(() => window.pedidos)) === 1, await p.evaluate(() => window.pedidos));
    ok('negou na hora: explica como liberar', await p.getByText('Você bloqueou os avisos').isVisible());
    await p.context().close();
    p = await abrir({}, { rota: 'ajustes', antes: permissao('default', 'default') });
    await p.getByText('Avisos', { exact: true }).first().click();
    await p.getByRole('button', { name: 'Ligar avisos' }).click();
    ok('fechou o pedido sem responder: avisa', await p.getByText('O pedido fechou sem resposta').waitFor({ timeout: 5000 }).then(() => true, () => false));
    ok('e o botão volta', await p.getByRole('button', { name: 'Ligar avisos' }).isEnabled());
    return p;
  },
  async 'aula paga'() {
    const nuvem = { premium: true, aula: 'erro' };
    const p = await abrir(nuvem, { rota: 'estudo&tema=passagem' });
    await p.getByText('Aula paga de teste').first().click();
    ok('servidor falhou: avisa, sem dizer que está trancada', await p.getByText('Não consegui abrir a aula agora').waitFor({ timeout: 8000 }).then(() => true, () => false) && !(await p.getByText('Esta aula é do Premium').count()));
    nuvem.aula = 'dQw4w9WgXcQ';
    await p.getByRole('button', { name: 'Tentar de novo' }).click();
    await espera(1500);
    ok('Tentar de novo abre a aula', !(await p.getByText('Não consegui abrir a aula agora').count()) && !(await p.getByText('Esta aula é do Premium').count()));
    return p;
  },
  async 'configurações'() {
    const p = await abrir({}, { rota: 'ajustes' });
    const antes = await p.evaluate(() => new Promise((resolver) => {
      window.addEventListener('avisar-erro', (e) => { window.avisou = e.detail; });
      import('/src/db/db.js').then(({ db }) => { const P = db.Table.prototype; const put = P.put; P.put = function (...x) { return this.name === 'meta' && x[0].key === 'settings' ? Promise.reject(new Error('disco cheio')) : put.apply(this, x); }; resolver(true); });
    }));
    await p.getByText('Aparência', { exact: true }).first().click();
    await p.locator('[role=dialog] [role=switch], [role=dialog] .switch').first().click();
    ok('não gravou: a pessoa é avisada na tela', antes && await p.locator('.toast.err').getByText('Não consegui guardar essa mudança').waitFor({ timeout: 5000 }).then(() => true, () => false), await p.locator('#root').innerText().then((t) => t.slice(0, 600)));
    return p;
  },
  async 'toque duplo no quiz'() {
    const p = await abrir({ premium: true }, { rota: 'estudo' });
    await p.getByText('Quiz', { exact: true }).first().click();
    for (const intervalo of [0, 150]) {
      const antes = (await linhas(p, 'quizRespostas')).length;
      await toqueDuplo(p, p.locator('.quiz-op').first(), intervalo);
      const [r, pontos] = [await linhas(p, 'quizRespostas'), (await linhas(p, 'pontos')).filter((x) => /^quiz/.test(x.evento))];
      ok(`quiz, ${intervalo} ms: uma resposta e um ponto`, r.length === antes + 1 && r.every((x) => x.vezes === 1) && pontos.length === antes + 1, { r: r.length, pontos: pontos.length });
      await toqueDuplo(p, p.getByRole('button', { name: 'Próxima' }), intervalo);
      ok(`quiz, ${intervalo} ms: Próxima não responde a pergunta seguinte`, (await linhas(p, 'quizRespostas')).length === antes + 1 && !(await p.getByRole('button', { name: 'Próxima' }).count()));
    }
    return p;
  },
  async 'toque duplo na meta sugerida'() {
    for (const intervalo of [0, 150]) {
      const p = await abrir({ premium: true }, { rota: 'metas', ajustes: { frequenciaTipica: 3, objetivo: 'competicao' } });
      await p.getByText(/^Sugestões \(/).first().click();
      const cartoes = await p.getByRole('button', { name: 'Aceitar como minha meta' }).count();
      await toqueDuplo(p, p.getByRole('button', { name: 'Aceitar como minha meta' }).first(), intervalo);
      const metas = (await linhas(p, 'goals')).map((g) => g.titulo);
      ok(`meta sugerida, ${intervalo} ms: ${cartoes} sugestões, aceita uma só`, cartoes >= 2 && metas.length === 1, metas);
      await p.context().close();
    }
  },
  async 'toque duplo na graduação'() {
    for (const intervalo of [0, 150]) {
      const p = await abrir({ premium: true }, { rota: 'conquistas' });
      await p.locator('.page-head .btn.primary').click();
      await toqueDuplo(p, p.getByRole('button', { name: 'Registrar', exact: true }), intervalo);
      const g = await linhas(p, 'gradings');
      ok(`graduação, ${intervalo} ms: registra uma só`, g.length === 1, g.length);
      ok(`graduação, ${intervalo} ms: a comemoração continua na tela`, await p.locator('.celebra, [role=dialog]').count() > 0);
      await p.context().close();
    }
  },
};

const so = process.argv[2];
try {
  /* a primeira montagem do Vite é lenta: uma página aquece antes */
  const quente = await navegador.newPage();
  await quente.goto(app, { timeout: 90000 });
  await quente.close();
  const fila = Object.entries(casos).filter(([nome]) => !so || nome.includes(so));
  const roda = async () => {
    while (fila.length) {
      const [nome, caso] = fila.shift();
      try { await (await caso())?.context().close(); } catch (e) { ok(nome, false, e.message.slice(0, 400)); }
    }
  };
  await Promise.all([roda(), roda(), roda(), roda()]);
} finally {
  await navegador.close();
  await servidor.close();
}
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
