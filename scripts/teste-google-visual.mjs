import { chromium } from 'playwright';
import { createServer } from 'vite';

/* ============================================================
   A VOLTA DO GOOGLE NÃO ESPERA A NUVEM

   Aparelho novo, nuvem lenta (mais que os 15 s que a abertura
   espera): quem voltou do Google logado tem que sair da tela de
   login. Supabase de mentira, nada sai do computador.
   ============================================================ */
process.env.VITE_SUPABASE_URL = 'https://falso.supabase.co';
process.env.VITE_SUPABASE_ANON_KEY = 'chave-falsa';
const servidor = await createServer({ server: { port: 5199, strictPort: true }, logLevel: 'error' });
await servidor.listen();
const app = 'http://localhost:5199';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const vence = Math.floor(Date.now() / 1000) + 3600;
const usuario = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'teste@exemplo.com', app_metadata: {}, user_metadata: {}, identities: [], created_at: new Date().toISOString() };
const sessao = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: usuario.id, exp: vence, role: 'authenticated' })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: vence, user: usuario };

const navegador = await chromium.launch({ channel: 'chrome', headless: true });
let falhou = false;
try {
  const contexto = await navegador.newContext({ serviceWorkers: 'block' });
  let entrou = 0;
  await contexto.route('**/*', async (rota) => {
    const u = new URL(rota.request().url());
    if (u.origin === app) return rota.continue();
    if (u.host !== 'falso.supabase.co') return rota.abort();
    if (rota.request().method() === 'OPTIONS') return rota.fulfill({ status: 204, headers: cors });
    if (u.pathname === '/auth/v1/token') { entrou++; return rota.fulfill({ status: 200, headers: cors, json: sessao }); }
    if (u.pathname.startsWith('/auth/')) return rota.fulfill({ status: 200, headers: cors, json: usuario });
    await new Promise((r) => setTimeout(r, 20000));
    return rota.fulfill({ status: 200, headers: cors, json: [] }).catch(() => {});
  });
  await contexto.addInitScript(() => localStorage.setItem('google_nonce', 'n'));
  const pagina = await contexto.newPage();
  const pedido = pagina.waitForRequest(/auth\/v1\/token/, { timeout: 60000 });
  await pagina.goto(`${app}/#id_token=${b64({ alg: 'none' })}.${b64({ sub: 'g' })}.x`, { waitUntil: 'commit' });
  await pedido;
  await pagina.waitForTimeout(18000);
  const login = await pagina.locator('.login-google').count();
  const texto = (await pagina.locator('#root').innerText()).slice(0, 90).replace(/\s+/g, ' ');
  falhou = entrou !== 1 || login !== 0 || /carregando o tatame/i.test(texto) || !texto;
  console.log(`${falhou ? 'FALHA' : 'ok   '} entrou ${entrou}x, tela de login ${login ? 'aberta' : 'fechada'}, na tela: ${JSON.stringify(texto)}`);
} finally {
  await navegador.close();
  await servidor.close();
}
process.exit(falhou ? 1 : 0);
