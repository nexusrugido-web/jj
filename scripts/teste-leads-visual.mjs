import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/* ============================================================
   NOVIDADES E LEADS NA TELA

   No Chrome, com Supabase de mentira: a pergunta vem desmarcada na
   entrada, o número errado não passa, Ajustes liga e desliga, e o
   Admin mostra as etapas e baixa a planilha.
   Fotos: node scripts/teste-leads-visual.mjs C:/fotos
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

const navegador = await chromium.launch({ channel: 'chrome', headless: true });
let falhas = 0;
const ok = (nome, bom, veio = '') => { if (!bom) falhas++; console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `: veio ${JSON.stringify(veio)}`}`); };

let lead = null; const pedidos = [];
const PAINEL = {
  etapas: { criou_conta: { contas: 3, aceitaram: 0 }, treinou: { contas: 4, aceitaram: 1 }, parou: { contas: 2, aceitaram: 1 } },
  leads: [
    { user_id: uid(2), nome: 'Ana', email: 'ana@exemplo.com', whatsapp: '5511912345678', etapa: 'treinou', aceitou_em: '2026-12-27T12:00:00Z', criou_em: '2026-12-01T12:00:00Z', ultimo_treino: '2026-12-26' },
    { user_id: uid(3), nome: null, email: 'bia@exemplo.com', whatsapp: null, etapa: 'parou', aceitou_em: '2026-12-20T12:00:00Z', criou_em: '2026-11-01T12:00:00Z', ultimo_treino: '2026-11-20' },
  ],
};
const contexto = await navegador.newContext({ serviceWorkers: 'block', viewport: { width: 360, height: 800 }, hasTouch: true, acceptDownloads: true });
await contexto.route('**/*', async (rota) => {
  const req = rota.request(); const u = new URL(req.url());
  if (u.pathname === '/api/ia') return rota.fulfill({ json: { modelos: [{ modelo: 'openai/gpt-oss-120b', limite: 100, restam: 88 }] } });
  if (u.origin === app) return rota.continue();
  if (u.host !== 'falso.supabase.co') return rota.abort();
  const responde = (json) => rota.fulfill({ status: 200, headers: cors, json }).catch(() => {});
  if (req.method() === 'OPTIONS') return rota.fulfill({ status: 204, headers: cors });
  if (u.pathname.startsWith('/auth/')) return responde(u.pathname.endsWith('/token') ? sessao : usuario);
  if (u.pathname.endsWith('/rpc/guardar_lead')) {
    const c = req.postDataJSON(); pedidos.push(c);
    lead = c.p_quero ? { whatsapp: c.p_whatsapp === null ? lead?.whatsapp ?? null : c.p_whatsapp || null, aceitou_em: '2026-12-27T12:00:00Z' } : null;
    return responde(null);
  }
  if (u.pathname.endsWith('/rest/v1/lead')) return responde(lead ? [lead] : []);
  if (u.pathname.endsWith('/rpc/leads_do_app')) return responde(PAINEL);
  if (u.pathname.endsWith('/rpc/limites_do_app')) return responde({ banco: 370 * 1048576, dos_alunos: 90 * 1048576, ativos: 60, cresceu_30d: 13 * 1048576 });
  if (u.pathname.endsWith('/rpc/sou_admin')) return responde(true);
  return responde(u.pathname.includes('/rpc/') ? null : []);
});
await contexto.addInitScript((s) => localStorage.setItem('sb-falso-auth-token', JSON.stringify(s)), sessao);
const p = await contexto.newPage();
p.setDefaultTimeout(60000); // o Vite frio demora na primeira
const foto = (nome) => (pasta ? p.screenshot({ path: path.join(pasta, `${nome}.png`) }) : null);
const ajustes = (ano) => p.evaluate(async (anoNascimento) => {
  const { DEFAULT_SETTINGS, setMeta } = await import('/src/db/db.js');
  await setMeta('settings', { ...DEFAULT_SETTINGS, nome: 'Teste', anoNascimento, onboardingFeito: 1, tourVisto: 1, celebrar: false, aceite: { versao: 'velha' } });
  await setMeta('viu_login', true);
}, ano);
try {
  await p.goto(app, { waitUntil: 'commit' });
  await p.waitForFunction(() => !/carregando o tatame/i.test(document.querySelector('#root')?.innerText || 'carregando o tatame'));
  await ajustes(new Date().getFullYear() - 15);
  await p.goto(app, { waitUntil: 'commit' });
  await p.getByText('Li e aceito os').waitFor();
  p.setDefaultTimeout(15000);
  ok('menor de 18 não vê a pergunta', !(await p.getByText('quero receber novidades').count()));

  await ajustes(1995);
  await p.goto(app, { waitUntil: 'commit' });
  const caixa = p.getByRole('button', { name: /quero receber novidades/ });
  await caixa.waitFor();
  ok('a pergunta vem desmarcada', await caixa.getAttribute('aria-pressed') === 'false');
  await p.getByText('Li e aceito os').click({ position: { x: 5, y: 5 } });
  await p.getByText('Entendo que o Neuro Jitsu').click();
  const entrar = p.getByRole('button', { name: 'Aceitar e continuar' });
  ok('dá pra entrar sem marcar', await entrar.isEnabled());
  await caixa.click();
  await p.locator('input[type=tel]').fill('1234');
  await foto('leads-entrada');
  await entrar.click();
  await p.getByText('Confira o WhatsApp').waitFor();
  ok('número errado não passa', pedidos.length === 0, pedidos);
  await p.locator('input[type=tel]').fill('(11) 91234-5678');
  await entrar.click();
  await caixa.waitFor({ state: 'detached' });
  await p.waitForTimeout(500);
  ok('aceitou: grava com o número limpo', JSON.stringify(pedidos) === JSON.stringify([{ p_quero: true, p_whatsapp: '5511912345678' }]), pedidos);

  await p.goto(`${app}/?go=ajustes`, { waitUntil: 'commit' });
  await p.locator('.ajuste-linha', { hasText: 'Novidades' }).click();
  await p.getByRole('button', { name: 'Parar de receber' }).waitFor();
  ok('Ajustes mostra o número guardado', await p.locator('input[type=tel]').inputValue() === '+5511912345678');
  await foto('leads-ajustes');
  await p.getByRole('button', { name: 'Parar de receber' }).click();
  await p.getByRole('button', { name: /quero receber/ }).waitFor();
  ok('parar tira da lista', lead === null, lead);
  await p.getByRole('button', { name: /quero receber/ }).click();
  await p.getByRole('button', { name: 'Parar de receber' }).waitFor();
  ok('e dá pra voltar', !!lead);

  await p.setViewportSize({ width: 1200, height: 800 });
  await p.goto(`${app}/?go=admin`, { waitUntil: 'commit' });
  await p.getByText('370 MB').waitFor();
  const limites = await p.locator('.card', { hasText: 'Limites do plano grátis' }).innerText();
  ok('limites: avisa aos 70%, por aluno, meses e IA', /passou de 70%/.test(limites) && /1,5 MB/.test(limites) && /10 meses/.test(limites) && /12 de 100/.test(limites), limites);
  await foto('limites-admin');
  await p.getByRole('button', { name: 'Leads' }).first().click();
  await p.getByText('ana@exemplo.com').waitFor();
  await foto('leads-admin');
  await p.locator('.chip', { hasText: 'Parou' }).first().click();
  ok('o filtro por etapa funciona', !(await p.getByText('ana@exemplo.com').count()) && await p.getByText('bia@exemplo.com').isVisible());
  await p.locator('.chip', { hasText: 'Todas' }).click();
  const [baixou] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Baixar planilha' }).click()]);
  const linhas = fs.readFileSync(await baixou.path(), 'utf8').split('\r\n');
  ok('a planilha tem o topo e os dois leads', linhas.length === 3 && linhas[1].startsWith('Ana;ana@exemplo.com;5511912345678;Treinou'), linhas);
} catch (e) { ok('o caminho inteiro', false, String(e).slice(0, 400)); await foto('leads-erro'); }

await navegador.close();
await servidor.close();
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
