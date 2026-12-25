/* Abrir o app confirma o aviso e refaz a inscrição do aparelho, sem
   religar quem desligou. Usa o cliente de verdade do Supabase: o bug que
   calava os avisos era um .catch que o rpc dele não tem. */
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

let chamadas = [];
let notificar = true;
globalThis.__sb = createClient('http://teste.local', 'chave', {
  auth: { persistSession: false },
  global: { fetch: async (url, op = {}) => {
    const metodo = op.method || 'GET';
    chamadas.push(`${metodo} ${new URL(url).pathname.replace('/rest/v1/', '')}`);
    if (metodo === 'GET') return Response.json([{ notificar }]);
    return new Response(null, { status: 204 });
  } },
});

const sub = { toJSON: () => ({ endpoint: 'https://push/1', keys: { p256dh: 'p', auth: 'a' } }) };
const reg = { pushManager: { getSubscription: async () => null, subscribe: async () => sub } };
globalThis.window = { Notification: 1, PushManager: 1 };
let pediu = 0;
globalThis.Notification = { permission: 'granted', requestPermission: async () => { pediu++; return 'granted'; } };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
  serviceWorker: { register: async () => reg, ready: Promise.resolve(reg) },
} });

const fonte = (await fs.readFile(new URL('../src/lib/push.js', import.meta.url), 'utf8'))
  .replace(/import .* from '.\/supabase';/, 'const supabase = globalThis.__sb;')
  .replace(/import .* from '.\/pwa';/, 'const ehStandalone = () => true; const detectarPlataforma = () => ({ iOS: false });')
  .replaceAll('import.meta.env', "({ VITE_VAPID_PUBLICA: 'AAAA' })");
const { abriuOApp } = await import(`data:text/javascript;base64,${Buffer.from(fonte).toString('base64')}`);

await abriuOApp('u1');
assert.ok(chamadas.includes('POST rpc/notificacao_respondida'), 'abrir o app avisa o servidor');
assert.ok(chamadas.includes('POST push_inscricao'), 'e refaz a inscrição que sumiu');

chamadas = []; notificar = false;
await abriuOApp('u1');
assert.ok(chamadas.includes('POST rpc/notificacao_respondida'));
assert.ok(!chamadas.includes('POST push_inscricao'), 'quem desligou continua desligado');

chamadas = []; notificar = true; Notification.permission = 'default';
await abriuOApp('u1');
assert.ok(!chamadas.includes('POST push_inscricao'), 'sem permissão não inscreve');
assert.equal(pediu, 0, 'nunca pede permissão sozinho');

console.log('ok    avisos: abrir confirma, renova e respeita quem desligou');
process.exit(0);
