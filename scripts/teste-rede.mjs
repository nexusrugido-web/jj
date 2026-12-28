import { register } from 'node:module';
import fs from 'node:fs';
import { mock } from 'node:test';
import 'fake-indexeddb/auto';

/* ============================================================
   SERVIDOR QUE NUNCA RESPONDE NÃO PRENDE O APP

   Um servidor mudo segurava a sincronização e o botão Sair até a
   pessoa reabrir. E todo fetch do app e da api tem que ter limite.
   ============================================================ */
globalThis.ENV_DE_TESTE = { VITE_SUPABASE_URL: 'https://falso.supabase.co', VITE_SUPABASE_ANON_KEY: 'chave-falsa' };
register('./como-vite.mjs', import.meta.url);
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

let falhas = 0;
const ok = (nome, bom, veio = '') => {
  if (!bom) falhas++;
  console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `\n      veio ${JSON.stringify(veio)}`}`);
};

/* ---------- nenhum fetch sem limite ---------- */
const semLimite = (texto) => texto.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').split(/(?<![\w.$])fetch\(/).slice(1)
  .filter((resto) => {
    /* só os argumentos desta chamada: até fechar o parêntese dela */
    let aberto = 1;
    let i = 0;
    for (; i < resto.length && aberto; i++) aberto += { '(': 1, ')': -1 }[resto[i]] || 0;
    return !/signal\s*:/.test(resto.slice(0, i));
  }).length;
ok('a verificação reprova um fetch sem limite', semLimite("const r = await fetch('/x', { method: 'POST' });") === 1);
ok('e aprova um com limite', semLimite("const r = await fetch('/x', { signal: AbortSignal.timeout(1) });") === 0);
const arquivos = ['src', 'api'].flatMap((d) => fs.readdirSync(d, { recursive: true }).map((f) => `${d}/${String(f).replaceAll('\\', '/')}`)).filter((f) => /\.jsx?$/.test(f));
const ruins = arquivos.filter((f) => semLimite(fs.readFileSync(f, 'utf8')));
ok(`nenhum fetch sem limite em ${arquivos.length} arquivos`, arquivos.length > 100 && !ruins.length, ruins);

/* ---------- nada de esperar a nuvem dentro do aviso de login ---------- */
const presoNoAviso = (texto) => /onAuthStateChange\([\s\S]*?\n {4}\}\);/.exec(texto)?.[0].match(/await (garantirNuvem|sincronizar\w*|restaurarPontos|subir\w+|souAdmin)\(/) || null;
ok('a verificação reprova um await de sincronização no aviso de login', !!presoNoAviso('x.onAuthStateChange(async () => {\n      await garantirNuvem();\n    });'));
const app = fs.readFileSync('src/App.jsx', 'utf8').replaceAll('\r\n', '\n');
ok('App.jsx não espera a nuvem no aviso de login', /onAuthStateChange\([\s\S]*?\n {4}\}\);/.test(app) && !presoNoAviso(app));

/* ---------- servidor mudo ---------- */
const { supabase, sair } = await import('../src/lib/supabase.js');
await supabase.auth.initializePromise;
const { storage, storageKey } = supabase.auth;
const { db } = await import('../src/db/db.js');
const S = await import('../src/lib/sync.js');
await db.open();
const sessao = { access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1' } };
await storage.setItem(storageKey, JSON.stringify(sessao));

let mudo = true;
globalThis.fetch = (url, op = {}) => (mudo
  ? new Promise((_, no) => { op.signal?.addEventListener('abort', () => no(op.signal.reason)); })
  : Promise.resolve(new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })));
mock.timers.enable({ apis: ['setTimeout'] });
/* anda o relógio até terminar, no máximo o tempo dado */
const emAte = async (promessa, segundos) => {
  let fim = null;
  promessa.then((v) => { fim = { v }; }, (e) => { fim = { e }; });
  for (let s = 0; s <= segundos && !fim; s++) {
    for (let i = 0; i < 20 && !fim; i++) await new Promise((r) => setImmediate(r));
    if (!fim) mock.timers.tick(1000);
  }
  return fim;
};
const presa = await emAte(S.sincronizar({ forcar: true }), 60);
ok('sincronização com servidor mudo termina com erro', presa?.v?.motivo === 'erro', presa);
/* bug 41: um tropeço só não acende a bolinha vermelha; dois seguidos, sim; voltou, apaga */
let st = null;
S.onSync((x) => { st = x; });
ok('uma falha da internet não acende a bolinha vermelha', st.erro === null && !st.rodando, st);
await emAte(S.sincronizar({ forcar: true }), 60);
ok('duas seguidas acendem', !!st.erro, st);
ok('e tenta de novo em segundos, não em 5 minutos', [1, 2, 3, 20].map(S.esperaDoCiclo).join() === '15000,30000,60000,300000');
mudo = false;
const depois = await emAte(S.sincronizar({ forcar: true }), 20);
ok('voltou a responder: a próxima sincroniza', depois?.v?.ok === true, depois);
ok('e a bolinha apaga', st.erro === null, st);
mudo = true;
const saiu = await emAte(sair(), 12);
ok('Sair com servidor mudo termina em segundos e tira a conta', !!saiu && !saiu.e && (await storage.getItem(storageKey)) === null, saiu);

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
