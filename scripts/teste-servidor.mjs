/* O servidor.mjs responde como o da Vercel. Usa o dist pronto; o banco e
   um fetch de mentira, nada sai pra internet. */
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.VITE_SUPABASE_URL = 'http://banco.local';
process.env.VITE_SUPABASE_ANON_KEY = 'publica';
process.env.GROQ_API_KEY = 'x';
const { servidor } = await import('../servidor.mjs');
globalThis.fetch = async (url, op) => {
  if (String(url).endsWith('/link_destino')) return Response.json('https://exemplo.com/compra');
  if (String(url).endsWith('/ler_card')) return Response.json([{ tipo: 'ofensiva', dados: { versao: 2, semanas: 3, nome: 'Ana' } }]);
  if (String(url).endsWith('/webhook_cakto')) {
    const { secret } = JSON.parse(op.body).p_corpo;
    if (secret === 'certo') return Response.json([{ feito: 'assinatura' }]);
    return Response.json({ code: secret === 'errado' ? '28000' : 'XX000' }, { status: 500 });
  }
  return new Response('{}', { status: 401 });
};
await new Promise((ok) => servidor.listen(0, ok));
const pedir = (path, { method = 'GET', headers = {}, corpo } = {}) => new Promise((ok, erro) => {
  const req = http.request({ port: servidor.address().port, path, method, headers }, (res) => {
    const partes = [];
    res.on('data', (p) => partes.push(p));
    res.on('end', () => ok({ status: res.statusCode, h: res.headers, texto: Buffer.concat(partes).toString() }));
  });
  req.on('error', erro);
  req.end(corpo);
});

let x = await pedir('/');
assert.equal(x.status, 200);
const js = x.texto.match(/\/assets\/[^"]+\.js/)[0];
assert.match((await pedir('/?go=metas')).texto, /<div id="root"/);
for (const [rota, trecho] of [['/sobre', /caderno de treino/], ['/privacidade', /Lei Geral de Prote/], ['/termos', /Assinatura/]]) {
  const { texto } = await pedir(rota);
  assert.match(texto, trecho, `${rota} se le sem login`);
  assert.match(texto, /<title>[^<]*Neuro Jitsu/);
  assert.doesNotMatch(texto, /<script|id="root"/, `${rota} nao depende de JavaScript`);
}
assert.match((await pedir('/qualquer/tela')).texto, /<div id="root"/, 'tela do app cai no index');
x = await pedir(js, { headers: { 'accept-encoding': 'gzip' } });
assert.equal(x.h['content-encoding'], 'gzip');
assert.match(x.h['cache-control'], /immutable/);
assert.equal((await pedir('/assets/sumiu.js')).status, 404, 'arquivo que sumiu nao vira HTML');
x = await pedir('/sw.js');
assert.match(x.h['cache-control'], /no-store/);
assert.equal(x.h['service-worker-allowed'], '/');
assert.match((await pedir('/manifest.webmanifest')).h['content-type'], /manifest\+json/);
for (const fuga of ['/..%2fpackage.json', '/..%5cpackage.json', '/%2e%2e/.env.local', '/..%2f.env.local']) {
  assert.ok(!/VAPID|"scripts"/.test((await pedir(fuga)).texto), `nada fora do dist: ${fuga}`);
}
assert.equal((await pedir('/%E0%A4%A')).status, 400);
x = await pedir('/r/bio');
assert.deepEqual([x.status, x.h.location], [302, 'https://exemplo.com/compra']);
x = await pedir('/c/abcd12');
assert.equal(x.status, 200);
assert.match(x.texto, /3 semanas de ofensiva/);
const json = { 'content-type': 'application/json' };
assert.equal((await pedir('/api/ia')).status, 405);
assert.equal((await pedir('/api/ia', { method: 'POST', headers: json, corpo: '{"acao":"analisar"}' })).status, 401, 'IA so com conta');
assert.equal((await pedir('/api/ia', { method: 'POST', headers: json, corpo: '{quebrado' })).status, 400);
assert.equal((await pedir('/api/ia', { method: 'POST', headers: json, corpo: 'a'.repeat(7 * 1024 * 1024 + 1) })).status, 413);
assert.equal((await pedir('/api/r')).status, 404);
const cakto = (secret) => pedir('/api/cakto', { method: 'POST', headers: json, corpo: JSON.stringify({ secret, event: 'x', data: {} }) });
assert.equal((await cakto('certo')).status, 200);
assert.equal((await cakto('errado')).status, 401);
await assert.rejects(cakto('banco caiu'), 'banco com erro derruba a conexao, pra Cakto reenviar');
console.log('ok    servidor: site, links curtos, card, IA e nada fora do dist');
process.exit(0);
