import { chromium } from 'playwright';
import { createServer } from 'vite';
import path from 'node:path';

/* ============================================================
   A TELA DA LIGA, NO CELULAR

   No Chrome, com Supabase de mentira. Confere que nada passa da
   largura da tela e que a zona de subir bate com a regra. Passe uma
   pasta pra guardar as fotos: node scripts/teste-liga-visual.mjs C:/fotos
   ============================================================ */
process.env.VITE_SUPABASE_URL = 'https://falso.supabase.co';
process.env.VITE_SUPABASE_ANON_KEY = 'chave-falsa';
process.env.VITE_VAPID_PUBLICA = 'chave-falsa';
const pasta = process.argv[2];
const servidor = await createServer({ server: { port: 5199, strictPort: true }, logLevel: 'error' });
await servidor.listen();
const app = 'http://localhost:5199';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const vence = Math.floor(Date.now() / 1000) + 3600 * 5;
const uid = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const usuario = { id: uid(1), aud: 'authenticated', role: 'authenticated', email: 'teste@exemplo.com', app_metadata: {}, user_metadata: {}, identities: [], created_at: new Date().toISOString() };
const sessao = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: usuario.id, exp: vence, role: 'authenticated' })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 18000, expires_at: vence, user: usuario };

/* cada pessoa: [nome, pontos, divisão] ; a primeira com "eu" sou eu */
const grupo = (pessoas, eu) => pessoas.map(([nome, xp, div], i) => ({
  posicao: i + 1, user_id: i === eu ? uid(1) : uid(i + 2), nome, faixa: 'azul', graus: 1, xp_semana: xp, sou_eu: i === eu,
  divisao: 'branca', total: pessoas.length, divisao_pessoa: div, sequencia: i * 2, treinos_semana: 3,
  comecou: pessoas.length >= 2, saindo: false, foto: null, em_sala: false,
}));
const CASOS = {
  seis: { liga: grupo([['Rafael M.', 214, 'azul'], ['Teste', 151, 'azul'], ['Maria Fernanda de A.', 96, 'azul'], ['João P.', 60, 'azul'], ['Bia', 32, 'azul'], ['Anônimo', 12, 'azul']], 1), divisao: 'azul' },
  mundial: { liga: grupo([['Rafael M.', 300, 'preta'], ['Teste', 151, 'azul'], ['Bia', 32, 'azul'], ['João P.', 12, 'azul']], 1), divisao: 'azul' },
  sozinho: { liga: grupo([['Teste', 32, 'branca']], 0), divisao: 'branca' },
  semgrupo: { liga: [], divisao: 'branca', passada: { semana: '2026-12-14', fechada: true, posicao: 1, total: 5, xp: 180, resultado: 'subiu', divisao_antes: 'branca', divisao_depois: 'azul', em_sala: false, podio: [{ nome: 'Teste', xp: 180, posicao: 1, sou_eu: true }, { nome: 'Rafael M.', xp: 120, posicao: 2 }, { nome: 'Bia', xp: 80, posicao: 3 }] } },
};

const navegador = await chromium.launch({ channel: 'chrome', headless: true });
let falhas = 0;
const ok = (nome, bom, veio = '') => { if (!bom) falhas++; console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `: veio ${JSON.stringify(veio)}`}`); };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrir(caso, largura) {
  const contexto = await navegador.newContext({ serviceWorkers: 'block', viewport: { width: largura, height: 852 }, hasTouch: true });
  await contexto.route('**/*', async (rota) => {
    const req = rota.request(); const u = new URL(req.url());
    if (u.origin === app) return rota.continue();
    if (u.host !== 'falso.supabase.co') return rota.abort();
    const responde = (json) => rota.fulfill({ status: 200, headers: cors, json }).catch(() => {});
    if (req.method() === 'OPTIONS') return rota.fulfill({ status: 204, headers: cors });
    if (u.pathname.startsWith('/auth/')) return responde(u.pathname.endsWith('/token') ? sessao : usuario);
    if (u.pathname.endsWith('/chave')) return responde([{ id: 'liga', ligada: true, porcentagem: 100 }]);
    if (u.pathname.endsWith('/ajuste')) return responde([{ id: 'liga_tamanho', valor: 4 }, { id: 'liga_corte', valor: 1 }]);
    if (u.pathname.endsWith('/perfil')) return responde({ participa_liga: true, anonimo: false, apelido: null, avatar_url: null });
    if (u.pathname.endsWith('/rpc/minha_liga_semanal')) return responde(caso.liga);
    if (u.pathname.endsWith('/rpc/minha_semana_passada')) return responde(caso.passada ? [caso.passada] : []);
    if (u.pathname.endsWith('/rpc/minha_divisao')) return responde([{ divisao: caso.divisao, melhor_divisao: caso.divisao }]);
    if (u.pathname.includes('/rpc/')) return responde(null);
    return responde([]);
  });
  await contexto.addInitScript((s) => localStorage.setItem('sb-falso-auth-token', JSON.stringify(s)), sessao);
  const p = await contexto.newPage();
  p.setDefaultTimeout(60000); // o Vite frio demora na primeira
  await p.goto(app, { waitUntil: 'commit' });
  await p.waitForFunction(() => !/carregando o tatame/i.test(document.querySelector('#root')?.innerText || 'carregando o tatame'), null, { timeout: 60000 });
  await p.evaluate(async () => {
    const { DEFAULT_SETTINGS, setMeta, db } = await import('/src/db/db.js');
    const { VERSAO_DOCS } = await import('/src/components/Aceite.jsx');
    const { semanaDe } = await import('/src/lib/xp.js');
    const { hoje } = await import('/src/lib/utils.js');
    await setMeta('settings', { ...DEFAULT_SETTINGS, nome: 'Teste', anoNascimento: 1995, onboardingFeito: 1, tourVisto: 1, celebrar: false, aceite: { versao: VERSAO_DOCS, em: new Date().toISOString() } });
    await setMeta('viu_login', true);
    await db.pontos.add({ evento: 'treino', xp: 20, refId: 'treino:x', data: hoje(), semana: semanaDe(), criadoEm: Date.now() });
  });
  await p.goto(`${app}/?go=liga`, { waitUntil: 'commit' });
  await p.locator('.page').first().waitFor();
  await espera(3500);
  return p;
}
const foto = (p, nome) => (pasta ? p.screenshot({ path: path.join(pasta, `${nome}.png`), fullPage: true }) : null);
const passa = (p) => p.evaluate(() => [...document.querySelectorAll('.page *, .sheet *')].filter((e) => {
  const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1);
}).map((e) => e.className).slice(0, 3));

async function conferir(nome, caso, largura) {
  const p = await abrir(caso, largura);
  const sobra = await passa(p);
  ok(`${nome} em ${largura}px: nada passa da tela`, !sobra.length, sobra);
  await foto(p, `${nome}-${largura}`);
  if (nome === 'seis' && largura === 393) {
    ok('seis pessoas com corte 1: só o 1º tem a marca de subir', (await p.getByText('sobe', { exact: true }).count()) === 1, await p.getByText('sobe', { exact: true }).count());
    ok('e só o último a de descer', (await p.getByText('desce', { exact: true }).count()) === 1, await p.getByText('desce', { exact: true }).count());
    await p.getByRole('button', { name: 'As divisões' }).first().click(); await espera(900);
    await foto(p, 'divisoes');
    const s = await passa(p);
    ok('a escada das divisões cabe na tela', !s.length, s);
  }
  if (nome === 'mundial') {
    ok(`mundial em ${largura}px: a vaga é minha, em 2º`, await p.getByText('na vaga de subir').isVisible() && (await p.getByText('sobe', { exact: true }).count()) === 1);
  }
  await p.context().close();
}
/* o primeiro espera o Vite compilar; os outros vão juntos */
const [primeiro, ...resto] = Object.entries(CASOS).flatMap(([nome, caso]) => [393, 320].map((l) => [nome, caso, l]));
await conferir(...primeiro);
await Promise.all(resto.map((x) => conferir(...x)));
/* ---------- salvar um treino mostra o que entrou e o que faltou ---------- */
{
  const p = await abrir(CASOS.sozinho, 320);
  ok('a Liga mostra o total de pontos', await p.getByText('seu total').isVisible());
  await p.evaluate(async () => { const { db } = await import('/src/db/db.js'); await db.pontos.clear(); });
  await p.goto(`${app}/?go=treinos&novo=1`, { waitUntil: 'commit' });
  const folha = p.getByRole('dialog').filter({ hasText: 'Treino salvo' });
  await p.getByRole('button', { name: 'Salvar treino' }).click();
  await folha.getByText('Escreva uma frase sobre o treino').waitFor({ timeout: 15000 }).catch(() => {});
  ok('sem anotação: diz o que falta', await folha.getByText('Escreva uma frase sobre o treino').isVisible());
  await espera(700); await foto(p, 'treino-falta');
  await folha.getByRole('button', { name: 'Completar' }).click();
  await p.getByPlaceholder('Escreve livre').fill('segurei a base na meia-guarda');
  await p.getByRole('button', { name: 'Salvar treino' }).click();
  await folha.getByText('Treino com anotação').waitFor({ timeout: 15000 }).catch(() => {});
  ok('completou: mostra os 20 pontos', await folha.getByText('+20', { exact: true }).isVisible());
  await espera(700); await foto(p, 'treino-ganho');
  const s = await folha.evaluate((f) => [...f.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className)) /* só a folha: os filtros de trás rolam de lado */;
  ok('o resumo cabe em 320px', !s.length, s);
  ok('e continua um treino só', await p.evaluate(async () => { const { db } = await import('/src/db/db.js'); return db.sessions.count(); }) === 1);
  await p.context().close();
}
/* sem esperar o Vite fechar: ele segura o processo */
await Promise.race([navegador.close(), espera(3000)]);
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
