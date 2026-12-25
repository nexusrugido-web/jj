/* O site fora da Vercel (hospedagem com Node): entrega o dist e chama as mesmas
   funcoes de api/. As rotas sao as do vercel.json. */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import ia from './api/ia.js';
import r from './api/r.js';
import c from './api/c.js';
import cakto from './api/cakto.js';

const comprimir = promisify(gzip);
const DIST = fileURLToPath(new URL('./dist', import.meta.url));
/* o audio do treino falado chega em base64: o ia.js aceita ate 6 MB */
const MAX_CORPO = 7 * 1024 * 1024;
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

async function lerCorpo(req) {
  const partes = [];
  let total = 0;
  for await (const p of req) {
    total += p.length;
    if (total > MAX_CORPO) throw Object.assign(new Error('Corpo grande demais.'), { status: 413 });
    partes.push(p);
  }
  if (!total) return {};
  try { return JSON.parse(Buffer.concat(partes).toString('utf8')); }
  catch { throw Object.assign(new Error('JSON inválido.'), { status: 400 }); }
}

/* o que as funcoes usam da Vercel: req.query, req.body, res.status/json/send */
async function chamar(funcao, req, res, query) {
  req.query = query;
  res.status = (n) => { res.statusCode = n; return res; };
  res.send = (t) => res.end(t);
  res.json = (o) => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); };
  if (req.method === 'POST') req.body = await lerCorpo(req);
  await funcao(req, res);
}

async function arquivo(req, res, rota) {
  let alvo = path.join(DIST, rota);
  /* nada fora do dist */
  if (alvo !== DIST && !alvo.startsWith(DIST + path.sep)) { res.statusCode = 404; return res.end(); }
  let dados = rota === '/' ? null : await fs.readFile(alvo).catch(() => null);
  if (!dados) {
    /* arquivo que nao existe e 404, senao o app velho receberia HTML no
       lugar de um .js; o resto e tela do app */
    if (path.extname(rota)) { res.statusCode = 404; return res.end(); }
    alvo = path.join(DIST, 'index.html');
    dados = await fs.readFile(alvo);
  }
  const ext = path.extname(alvo);
  res.setHeader('Content-Type', TIPOS[ext] || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  /* so o que tem hash no nome pode ficar guardado */
  res.setHeader('Cache-Control', rota.startsWith('/assets/') ? 'public, max-age=31536000, immutable'
    : rota === '/sw.js' ? 'no-cache, no-store, must-revalidate' : 'no-cache');
  if (rota === '/sw.js') res.setHeader('Service-Worker-Allowed', '/');
  if (/^(text|application)\/|svg/.test(TIPOS[ext] || '')) {
    res.setHeader('Vary', 'Accept-Encoding');
    if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      res.setHeader('Content-Encoding', 'gzip');
      dados = await comprimir(dados);
    }
  }
  res.end(req.method === 'HEAD' ? undefined : dados);
}

export const servidor = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://local');
    const rota = decodeURIComponent(url.pathname);
    const curto = rota.match(/^\/(r|c)\/([^/]+)$/);
    if (rota === '/api/ia') return await chamar(ia, req, res, {});
    if (rota === '/api/cakto') return await chamar(cakto, req, res, {});
    if (curto) return await chamar(curto[1] === 'r' ? r : c, req, res, { c: curto[2] });
    if (rota.startsWith('/api/')) { res.statusCode = 404; return res.end(); }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
    /* paginas em HTML puro, feitas por scripts/paginas-publicas.mjs */
    await arquivo(req, res, /^\/(sobre|privacidade|termos)$/.test(rota) ? `${rota}.html` : rota);
  } catch (e) {
    const status = e.status || (e instanceof URIError || e.code === 'ERR_INVALID_URL' ? 400 : 500);
    if (status === 500) console.error('[servidor]', e);
    if (res.headersSent) return res.destroy();
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ erro: status === 500 ? 'Erro no servidor.' : e.message }));
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const porta = Number(process.env.PORT) || 3000;
  servidor.listen(porta, () => console.log(`NeuroJitsu na porta ${porta}`));
  process.on('SIGTERM', () => servidor.close(() => process.exit(0)));
}
