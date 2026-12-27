import { register } from 'node:module';
import 'fake-indexeddb/auto';

/* ============================================================
   CADA CONTA COM OS SEUS TREINOS, NO MESMO APARELHO

   Entrou outra conta: o aparelho esvazia antes de sincronizar. O que
   a primeira não tinha conseguido mandar fica guardado e sobe quando
   ela voltar. Nada de uma aparece nem pontua na outra.
   ============================================================ */
globalThis.ENV_DE_TESTE = { VITE_SUPABASE_URL: 'https://falso.supabase.co', VITE_SUPABASE_ANON_KEY: 'chave-falsa' };
register('./como-vite.mjs', import.meta.url);
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

const nuvem = new Map();
const idas = [];
let rede = true;
let conta = 'A';
const resposta = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, op = {}) => {
  if (!rede) throw new TypeError('Failed to fetch');
  const u = new URL(typeof url === 'string' ? url : url.url);
  const grava = (op.method || 'GET') !== 'GET';
  if (!u.pathname.endsWith('/registros')) { idas.push([conta, u.pathname.split('/').pop(), op.body && JSON.parse(op.body)]); return resposta(grava ? null : []); }
  if (grava) {
    for (const l of [].concat(JSON.parse(op.body))) {
      const antes = nuvem.get(l.id);
      const agora = new Date().toISOString();
      nuvem.set(l.id, { ...l, created_at: antes?.created_at || agora, updated_at: antes ? agora : l.updated_at });
    }
    return resposta([], 201);
  }
  const minhas = [...nuvem.values()].filter((l) => l.user_id === conta);
  const ids = u.searchParams.get('id')?.replace(/^in\.\(|\)$/g, '').replaceAll('"', '').split(',');
  if (ids) return resposta(minhas.filter((l) => ids.includes(l.id)).map((l) => ({ id: l.id, updated_at: l.updated_at, editado: l.dados?.updatedAt ?? null })));
  const col = u.searchParams.get('order').split('.')[0];
  const gt = u.searchParams.get(col)?.replace('gt.', '');
  return resposta(minhas.filter((l) => !gt || Date.parse(l[col]) > Date.parse(gt)).sort((a, b) => Date.parse(a[col]) - Date.parse(b[col])));
};
const { supabase, sair } = await import('../src/lib/supabase.js');
const sessaoDeVerdade = supabase.auth.getSession.bind(supabase.auth);
supabase.auth.getSession = async () => ({ data: { session: { access_token: 'x', user: { id: conta } } } });
const { db, registrarSync, setMeta, getMeta, wipeAll, exportAll, importAll, DEFAULT_SETTINGS } = await import('../src/db/db.js');
const S = await import('../src/lib/sync.js');
const L = await import('../src/lib/liga.js');
const { subirPerfil } = await import('../src/lib/perfil.js');
const { semanaDe } = await import('../src/lib/xp.js');
registrarSync(S.enfileirar);

let falhas = 0;
const ok = (nome, real, esperado) => {
  const bom = JSON.stringify(real) === JSON.stringify(esperado);
  if (!bom) falhas++;
  console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `\n      veio ${JSON.stringify(real)}, esperava ${JSON.stringify(esperado)}`}`);
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const sincronizar = async () => { await espera(30); return S.sincronizar({ forcar: true }); };
const vivos = (c, t = 'sessions') => [...nuvem.values()].filter((l) => l.user_id === c && l.tabela === t && !l.deleted_at).length;

/* conta A: um treino na nuvem; depois sem internet, um treino com rola que não subiu */
await setMeta('settings', { ...DEFAULT_SETTINGS, nome: 'Ana', faixa: 'roxa', onboardingFeito: 1 });
await S.enfileirarAjustes(await getMeta('settings'));
await db.sessions.add({ uid: 'a1', data: '2026-10-01' });
await db.pontos.add({ evento: 'treino', xp: 10, refId: 'treino:1', data: '2026-10-01', semana: semanaDe(), criadoEm: 1 });
await S.garantirNuvem();
await setMeta('acesso', { premium: true });
await setMeta('codigo_ativacao', 'ABC');
const a2 = await db.sessions.add({ uid: 'a2', data: '2026-10-02' });
await db.rolls.add({ uid: 'ra', sessionId: a2, data: '2026-10-02' });
await espera(30);
const copiaDaAna = await exportAll();

/* entra a conta B */
conta = 'B';
idas.length = 0;
await L.subirPraLiga(); await subirPerfil(await getMeta('settings'));
ok('antes de esvaziar, ponto e perfil da A não sobem como B', idas.filter((i) => ['subir_pontos', 'perfil'].includes(i[1])).length, 0);
await S.garantirNuvem(); await sincronizar(); await L.subirPraLiga();
ok('a B não vê treino, rola, ponto, nome nem Premium da A',
  [await db.sessions.count(), await db.rolls.count(), await db.pontos.count(), (await getMeta('settings'))?.nome, await getMeta('acesso')], [0, 0, 0, undefined, null]);
ok('nada da A subiu como B', [vivos('B'), idas.filter((i) => i[1] === 'subir_pontos').length], [0, 0]);
ok('o código de ativação que veio no link continua valendo', await getMeta('codigo_ativacao'), 'ABC');
await db.sessions.add({ uid: 'b1', data: '2026-10-03' });
await sincronizar();

/* a B restaura um backup feito na conta A: é dela, e o aparelho continua dela */
await importAll(copiaDaAna, { substituir: true });
ok('backup não troca o dono do aparelho', await getMeta('dono'), 'B');

/* a A volta */
conta = 'A';
await sincronizar(); await sincronizar();
const treinos = await db.sessions.toArray();
const rola = (await db.rolls.toArray())[0];
ok('a A volta e acha tudo, inclusive o que não tinha subido', [treinos.map((s) => s.uid).sort(), vivos('A'), vivos('A', 'rolls'), (await getMeta('settings'))?.nome], [['a1', 'a2'], 2, 1, 'Ana']);
ok('e o rola está no treino certo', treinos.find((s) => s.id === rola?.sessionId)?.uid, 'a2');

await wipeAll();
const vazio = await db.sessions.count();
await sincronizar(); await sincronizar();
ok('"Apagar os dados deste aparelho" não apaga na nuvem', [vazio, vivos('A'), vivos('A', 'rolls')], [0, 2, 1]);

/* perfil de aparelho novo */
idas.length = 0;
await subirPerfil(DEFAULT_SETTINGS);
await subirPerfil({ ...DEFAULT_SETTINGS, nome: 'Ana', onboardingFeito: 1 });
ok('aparelho novo não manda o perfil em branco', idas.filter((i) => i[1] === 'perfil').map((i) => i[2].nome), ['Ana']);

/* o SIGNED_IN repete a cada volta pra aba */
let ouvintes = 0; let relogios = 0;
globalThis.window = { addEventListener: () => { ouvintes++; } };
globalThis.document = { addEventListener: () => { ouvintes++; }, visibilityState: 'visible' };
const relogio = globalThis.setInterval;
globalThis.setInterval = () => { relogios++; return 0; };
for (let i = 0; i < 5; i++) S.iniciarSync();
globalThis.setInterval = relogio;
delete globalThis.window; delete globalThis.document;
ok('cinco avisos de login: um relógio e dois ouvintes', [ouvintes, relogios], [2, 1]);

/* sair sem internet */
supabase.auth.getSession = sessaoDeVerdade;
await supabase.auth.initializePromise;
const { storage, storageKey } = supabase.auth;
await storage.setItem(storageKey, JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'A' } }));
rede = false;
await sair();
ok('sair sem internet tira a conta do aparelho', await storage.getItem(storageKey), null);

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
