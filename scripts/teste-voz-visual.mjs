import { chromium } from 'playwright';
import { createServer } from 'vite';
import path from 'node:path';

/* ============================================================
   FALAR O TREINO COM A IA SEM COTA

   No Chrome, com Supabase e IA de mentira e microfone falso. A
   pessoa vê o motivo, e o que ela falou vira anotação.
   Fotos: node scripts/teste-voz-visual.mjs C:/fotos
   ============================================================ */
process.env.VITE_SUPABASE_URL = 'https://falso.supabase.co';
process.env.VITE_SUPABASE_ANON_KEY = 'chave-falsa';
process.env.VITE_VAPID_PUBLICA = 'chave-falsa';
const pasta = process.argv[2];
const servidor = await createServer({ server: { port: 5198, strictPort: true }, logLevel: 'error' });
await servidor.listen();
const app = 'http://localhost:5198';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const vence = Math.floor(Date.now() / 1000) + 3600 * 5;
const uid = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const usuario = { id: uid(1), aud: 'authenticated', role: 'authenticated', email: 'teste@exemplo.com', app_metadata: {}, user_metadata: {}, identities: [], created_at: new Date().toISOString() };
const sessao = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: usuario.id, exp: vence, role: 'authenticated' })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 18000, expires_at: vence, user: usuario };

const navegador = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
let falhas = 0;
const ok = (nome, bom, veio = '') => { if (!bom) falhas++; console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `: veio ${JSON.stringify(veio)}`}`); };
const SEM_COTA = { erro: 'A IA do app chegou no limite de uso por hoje. Amanhã libera de novo.' };

const contexto = await navegador.newContext({ serviceWorkers: 'block', viewport: { width: 360, height: 800 }, hasTouch: true, permissions: ['microphone'] });
await contexto.route('**/*', async (rota) => {
  const req = rota.request(); const u = new URL(req.url());
  if (u.pathname === '/api/ia') return rota.fulfill({ status: 429, json: SEM_COTA });
  if (u.origin === app) return rota.continue();
  if (u.host !== 'falso.supabase.co') return rota.abort();
  const responde = (json) => rota.fulfill({ status: 200, headers: cors, json }).catch(() => {});
  if (req.method() === 'OPTIONS') return rota.fulfill({ status: 204, headers: cors });
  if (u.pathname.startsWith('/auth/')) return responde(u.pathname.endsWith('/token') ? sessao : usuario);
  if (u.pathname.endsWith('/chave')) return responde([{ id: 'voz', ligada: true, porcentagem: 100 }, { id: 'cobranca', ligada: false, porcentagem: 100 }]);
  return responde(u.pathname.includes('/rpc/') ? null : []);
});
await contexto.addInitScript((s) => localStorage.setItem('sb-falso-auth-token', JSON.stringify(s)), sessao);
const p = await contexto.newPage();
p.setDefaultTimeout(60000); // o Vite frio demora na primeira
await p.goto(app, { waitUntil: 'commit' });
await p.waitForFunction(() => !/carregando o tatame/i.test(document.querySelector('#root')?.innerText || 'carregando o tatame'));
await p.evaluate(async () => {
  const { DEFAULT_SETTINGS, setMeta } = await import('/src/db/db.js');
  const { VERSAO_DOCS } = await import('/src/components/Aceite.jsx');
  await setMeta('settings', { ...DEFAULT_SETTINGS, nome: 'Teste', anoNascimento: 1995, onboardingFeito: 1, tourVisto: 1, celebrar: false, aceite: { versao: VERSAO_DOCS, em: new Date().toISOString() } });
  await setMeta('viu_login', true);
});
await p.goto(`${app}/?go=treinos`, { waitUntil: 'commit' });
p.setDefaultTimeout(15000);
const foto = (nome) => (pasta ? p.screenshot({ path: path.join(pasta, `${nome}.png`) }) : null);
try {
  await p.getByRole('button', { name: 'Falar' }).first().click();
  await p.getByRole('button', { name: 'Gravar', exact: true }).click();
  await p.waitForTimeout(2500);
  await p.getByRole('button', { name: 'Parar de gravar' }).click();
  await p.getByText('limite de uso por hoje').waitFor();
  const tela = await p.locator('body').innerText();
  ok('gravou sem cota: diz o motivo e oferece o microfone do teclado', /microfone do teclado/.test(tela));
  ok('e o áudio continua guardado pra tentar de novo', await p.getByRole('button', { name: 'Tentar de novo' }).isVisible());
  await foto('voz-gravacao');

  const fala = 'Rolei com o Ismael, passei a guarda e bati de armlock.';
  await p.locator('textarea').first().fill(fala);
  await p.getByRole('button', { name: 'Montar treino' }).click();
  await p.locator('.toast.err').waitFor();
  const aviso = await p.locator('.toast.err').innerText();
  ok('leu sem cota: o aviso diz o motivo e onde ficou a fala', /limite de uso por hoje/.test(aviso) && /está na anotação/.test(aviso), aviso);
  await foto('voz-aviso');
  const notas = await p.locator('textarea').evaluateAll((l) => l.map((x) => x.value));
  ok('o que foi falado está na anotação do treino', notas.includes(fala) || (await p.locator('body').innerText()).includes(fala), notas);
} catch (e) { ok('o caminho inteiro', false, String(e).slice(0, 400)); await foto('voz-erro'); }

await navegador.close();
await servidor.close();
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
