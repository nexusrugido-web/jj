import { register } from 'node:module';
import 'fake-indexeddb/auto';

/* ============================================================
   A SINCRONIZAÇÃO NÃO PERDE NEM DOBRA TREINO

   Nuvem de mentira com as regras do schema.sql: na linha nova, a
   hora de criação é do servidor e a de alteração é a que o aparelho
   mandou; na linha que já existe, a de alteração é do servidor.
   Em todo caso, o aparelho e a nuvem terminam com a mesma contagem.
   ============================================================ */
globalThis.ENV_DE_TESTE = { VITE_SUPABASE_URL: 'https://falso.supabase.co', VITE_SUPABASE_ANON_KEY: 'chave-falsa' };
register('./como-vite.mjs', import.meta.url);
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

const nuvem = new Map();
let pontosNuvem = [];
let ligaFora = false;
const enviados = [];
let quedaEm = 0; // derruba as leituras de registros da N-ésima em diante
let leituras = 0;
const resposta = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.fetch = async (url, op = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  const p = u.searchParams;
  await espera(5);
  if (u.pathname.endsWith('/pontos')) {
    if (ligaFora) return resposta({ message: 'fora do ar' }, 500);
    const de = Number(p.get('offset') || 0);
    return resposta(pontosNuvem.slice(de, de + Math.min(1000, Number(p.get('limit') || 1000))));
  }
  if (u.pathname.endsWith('/subir_pontos')) enviados.push(JSON.parse(op.body).p_linhas);
  if (!u.pathname.endsWith('/registros')) return resposta([]);
  if ((op.method || 'GET') !== 'GET') {
    const agora = new Date().toISOString();
    for (const l of [].concat(JSON.parse(op.body))) {
      const antes = nuvem.get(l.id);
      nuvem.set(l.id, { ...l, created_at: antes?.created_at || agora, updated_at: antes ? agora : l.updated_at });
    }
    return resposta([], 201);
  }
  leituras++;
  if (quedaEm && leituras >= quedaEm) throw new TypeError('Failed to fetch');
  let linhas = [...nuvem.values()];
  if (p.get('id')) {
    const ids = p.get('id').replace(/^in\.\(|\)$/g, '').replaceAll('"', '').split(',');
    return resposta(linhas.filter((l) => ids.includes(l.id)).map((l) => ({ id: l.id, updated_at: l.updated_at, editado: l.dados?.updatedAt ?? null })));
  }
  const col = (p.get('order') || 'updated_at').split('.')[0];
  const t = (l) => Date.parse(l[col]);
  const gt = p.get(col)?.replace('gt.', '');
  if (gt) linhas = linhas.filter((l) => t(l) > Date.parse(gt));
  const or = p.get('or')?.match(/gt\."([^"]+)".*id\.gt\."?([^")]+)/);
  if (or) linhas = linhas.filter((l) => t(l) > Date.parse(or[1]) || (t(l) === Date.parse(or[1]) && l.id > or[2]));
  linhas.sort((a, b) => t(a) - t(b) || (a.id < b.id ? -1 : 1));
  return resposta(linhas.slice(0, Number(p.get('limit') || 1000)));
};

const { supabase } = await import('../src/lib/supabase.js');
supabase.auth.getSession = async () => ({ data: { session: { access_token: 'x', user: { id: 'u1' } } } });
const banco = await import('../src/db/db.js');
const { db, registrarSync, limparTreinosRepetidos, importAll, exportAll, migrarCompeticoes, migrarGameplans } = banco;
const S = await import('../src/lib/sync.js');
const outraAba = await import('../src/lib/sync.js?aba=2');
registrarSync(S.enfileirar);

let falhas = 0;
const ok = (nome, real, esperado) => {
  const bom = JSON.stringify(real) === JSON.stringify(esperado);
  if (!bom) falhas++;
  console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `\n      veio ${JSON.stringify(real)}, esperava ${JSON.stringify(esperado)}`}`);
};
const caso = async (nome, fn) => {
  await db.transaction('rw', db.tables, async (tx) => { tx.semFila = true; for (const t of db.tables) await t.clear(); });
  await espera(20);
  await db.outbox.clear();
  nuvem.clear(); pontosNuvem = []; leituras = 0; quedaEm = 0;
  try { await fn(); } catch (e) { falhas++; console.log(`FALHA ${nome}: ${e?.stack || e}`); }
};
const sincronizar = async (m = S) => { await espera(30); return m.sincronizar({ forcar: true }); };
const vivos = (tabela = 'sessions') => [...nuvem.values()].filter((l) => l.tabela === tabela && !l.deleted_at).length;
const contagem = async () => [vivos(), await db.sessions.count(), vivos('rolls'), await db.rolls.count()];
const em = (h, m = 0) => new Date(Date.UTC(2026, 9, 1, h, m)).toISOString();
const linha = (id, extra = {}, tabela = 'sessions', quando = em(10), criada = quando) => ({
  id, user_id: 'u1', tabela, dados: { uid: id, updatedAt: Date.parse(quando), ...extra }, created_at: criada, updated_at: quando, deleted_at: null,
});
const N = 28;
const encher = (comRola) => {
  for (let i = 0; i < N; i++) {
    nuvem.set(`t${i}`, linha(`t${i}`, { data: '2026-10-01', nota: `n${i}`, criadoEm: 1000 + i * 1e7 }, 'sessions', em(10, i)));
    if (comRola) nuvem.set(`r${i}`, linha(`r${i}`, { data: '2026-10-01', refs: { sessionId: `t${i}` } }, 'rolls', em(11, i)));
  }
};

/* ---------- nº 1: as cópias que o bug antigo deixou no aparelho ---------- */
for (const copias of [2, 3]) for (const comRola of [false, true]) {
  await caso('cópias', async () => {
    encher(comRola);
    await sincronizar();
    /* como o bug deixava: a mesma identificação, e os rolas todos no primeiro treino */
    for (const t of comRola ? ['sessions', 'rolls'] : ['sessions']) {
      const l = await db[t].toArray();
      for (let k = 1; k < copias; k++) for (const { id, ...r } of l) await db[t].add({ ...r, __local: Math.random() });
    }
    const nome = `${copias} cópias, ${comRola ? 'com' : 'sem'} rola`;
    /* só a limpeza antiga, sem juntar: a nuvem não pode perder nada */
    const guardado = await exportAll();
    await limparTreinosRepetidos();
    await sincronizar(); await sincronizar();
    ok(`${nome}: a limpeza da abertura não apaga na nuvem`, [vivos(), new Set((await db.sessions.toArray()).map((s) => s.uid)).size], [N, N]);
    /* a abertura inteira */
    await db.transaction('rw', db.sessions, db.rolls, async (tx) => {
      tx.semFila = true;
      for (const t of ['sessions', 'rolls']) { await db[t].clear(); await db[t].bulkAdd(guardado.dados[t].map((r) => ({ ...r, __local: Math.random() }))); }
    });
    await S.juntarCopias?.(); await limparTreinosRepetidos();
    await sincronizar(); await sincronizar();
    ok(`${nome}: aparelho e nuvem com ${N}`, await contagem(), [N, N, comRola ? N : 0, comRola ? N : 0]);
  });
}

await caso('juntar', async () => {
  await db.sessions.bulkAdd([
    { id: 1, uid: 'a', nota: 'velha', updatedAt: 10, __local: 1 }, { id: 2, uid: 'a', nota: 'nova', updatedAt: 20, __local: 1 }, { id: 3, uid: 'b', updatedAt: 5, __local: 1 }]);
  await db.rolls.add({ uid: 'r1', sessionId: 2, updatedAt: 1, __local: 1 });
  await db.pontos.add({ uid: 'p1', evento: 'rola', refId: 'rola:2:0', updatedAt: 1, __local: 1 });
  await db.outbox.clear();
  await S.juntarCopias?.();
  await espera(30);
  ok('juntar: fica a edição mais nova, e rola e ponto apontam pra ela',
    [(await db.sessions.toArray()).map((s) => [s.id, s.nota, s.updatedAt]), (await db.rolls.toArray())[0].sessionId, (await db.pontos.toArray())[0].refId, await db.outbox.count()],
    [[[1, 'nova', 20], [3, undefined, 5]], 1, 'rola:1:0', 0]);
});

await caso('apagar', async () => {
  encher(true); await sincronizar();
  const s = await db.sessions.where('uid').equals('t3').first();
  await db.rolls.where('sessionId').equals(s.id).delete(); await db.sessions.delete(s.id);
  await sincronizar(); await sincronizar();
  ok('apagar de verdade continua apagando na nuvem', await contagem(), [N - 1, N - 1, N - 1, N - 1]);
  nuvem.set('t4', { ...nuvem.get('t4'), dados: { uid: 't4' }, deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  await sincronizar(); await espera(30);
  ok('apagado no outro aparelho some aqui e não volta pra fila', [await db.sessions.count(), await db.outbox.count()], [N - 2, 0]);
});

/* ---------- nº 2: duas abas ---------- */
await caso('duas abas', async () => {
  encher(true);
  const r = await Promise.all([S.sincronizar({ forcar: true }), outraAba.sincronizar({ forcar: true })]);
  ok('duas abas juntas não dobram, e as duas terminam sem erro', [r.map((x) => String(x.erro || 'ok')), ...(await contagem())], [['ok', 'ok'], N, N, N, N]);
});

/* ---------- nº 3: o que foi feito sem internet chega no outro aparelho ---------- */
await caso('cursor', async () => {
  nuvem.set('t1', linha('t1', {}, 'sessions', em(12)));
  await sincronizar();
  nuvem.set('t2', linha('t2', {}, 'sessions', em(10), em(13)));
  await sincronizar();
  ok('treino das 10h enviado às 13h chega em quem sincronizou às 12h', await contagem(), [2, 2, 0, 0]);
});
await caso('relógio adiantado', async () => {
  nuvem.set('t1', linha('t1', {}, 'sessions', new Date(Date.now() + 864e5).toISOString(), em(12)));
  nuvem.set('t2', linha('t2', { nota: 'velha' }, 'sessions', em(12)));
  await sincronizar(); await espera(5);
  nuvem.set('t2', { ...nuvem.get('t2'), dados: { uid: 't2', nota: 'nova' }, updated_at: new Date().toISOString() });
  await sincronizar();
  ok('aparelho com relógio adiantado não esconde as edições seguintes', (await db.sessions.where('uid').equals('t2').first()).nota, 'nova');
});
await caso('mesma hora', async () => {
  for (let i = 0; i < 1203; i++) nuvem.set(`x${i}`, linha(`x${i}`, {}, 'sessions', em(12)));
  await sincronizar();
  ok('1203 registros com a mesma hora descem todos', await db.sessions.count(), 1203);
});
await caso('queda', async () => {
  for (let i = 0; i < 700; i++) nuvem.set(`x${i}`, linha(`x${i}`, {}, 'sessions', em(12, i % 60)));
  quedaEm = 2;
  const r = await sincronizar();
  quedaEm = 0;
  await db.sessions.add({ data: '2026-10-02' });
  await sincronizar(); await sincronizar();
  ok('internet cai no meio da descida: o próximo ciclo completa sem dobrar', [r.motivo, ...(await contagem()).slice(0, 2)], ['erro', 701, 701]);
});

/* ---------- nº 4: vence a edição mais nova, não a última a chegar ---------- */
await caso('edição', async () => {
  nuvem.set('t1', linha('t1', { nota: 'original' }, 'sessions', em(9)));
  await sincronizar();
  const s = await db.sessions.toCollection().first();
  await db.sessions.update(s.id, { nota: 'offline, antiga' }); await espera(30);
  nuvem.set('t1', { ...nuvem.get('t1'), dados: { uid: 't1', nota: 'nova', updatedAt: Date.now() + 50 }, updated_at: new Date(Date.now() + 60).toISOString() });
  await sincronizar(); await sincronizar();
  ok('edição antiga feita offline não desfaz a nova', [nuvem.get('t1').dados.nota, (await db.sessions.toCollection().first()).nota, await db.outbox.count()], ['nova', 'nova', 0]);
});
await caso('relógio atrasado', async () => {
  const futuro = Date.now() + 36e5; // pro aparelho, a nuvem está uma hora à frente
  nuvem.set('t1', linha('t1', { nota: 'original', updatedAt: futuro }, 'sessions', new Date(futuro).toISOString(), em(9)));
  await sincronizar();
  await db.sessions.update((await db.sessions.toCollection().first()).id, { nota: 'editei depois' });
  await sincronizar();
  ok('aparelho com relógio atrasado: a edição feita em cima da versão da nuvem sobe', nuvem.get('t1').dados.nota, 'editei depois');
  await db.sessions.toCollection().delete();
  await sincronizar();
  ok('e apagar também', vivos(), 0);
});
await caso('backup', async () => {
  encher(false); await sincronizar();
  const copia = await exportAll();
  await db.sessions.toCollection().delete(); await sincronizar(); await sincronizar();
  const apagou = vivos();
  await importAll(copia, { substituir: true });
  await sincronizar(); await sincronizar();
  ok('backup restaurado depois de apagar volta pro aparelho e pra nuvem', [apagou, ...(await contagem()).slice(0, 2)], [0, N, N]);
});

/* ---------- nº 7: falhou ao entrar na fila ---------- */
await caso('fila', async () => {
  const add = db.outbox.add;
  db.outbox.add = () => Promise.reject(new Error('disco cheio'));
  await db.sessions.add({ uid: 't1', data: '2026-10-01' }); await espera(30);
  const pendentes = await S.contarPendentes();
  db.outbox.add = add;
  await sincronizar();
  ok('fila cheia: aparece como pendente e sobe no próximo ciclo', [pendentes, vivos(), await S.contarPendentes()], [1, 1, 0]);
});

/* ---------- nº 17: pontos ---------- */
const { restaurarPontos } = await import('../src/lib/liga.js');
const ponto = (i, extra = {}) => ({ evento: 'treino', xp: 10, ref_id: `treino:${i}`, data: '2026-10-01', semana: '2026-09-28', mes: '2026-10', criado_em: em(10), ...extra });
await caso('pontos', async () => {
  pontosNuvem = Array.from({ length: 1500 }, (_, i) => ponto(i));
  await Promise.all([restaurarPontos(), restaurarPontos()]);
  ok('duas restaurações juntas: 1500 pontos, nem dobra nem para em 1000', await db.pontos.count(), 1500);
});
await caso('pontos, celular novo', async () => {
  /* o mesmo treino tem outro número em cada aparelho */
  await db.pontos.add({ uid: 'p1', evento: 'treino', xp: 10, refId: 'treino:5', data: '2026-10-01', semana: '2026-09-28' });
  pontosNuvem = [ponto(12), ponto(13, { data: '2026-10-02' })];
  await restaurarPontos();
  ok('ponto que já desceu com outro número não entra de novo', (await db.pontos.toArray()).map((p) => p.data), ['2026-10-01', '2026-10-02']);
});

await caso('liga', async () => {
  const { subirPraLiga } = await import('../src/lib/liga.js');
  const { semanaDe } = await import('../src/lib/xp.js');
  const semana = semanaDe();
  await db.meta.put({ key: 'dono', value: 'u1' });
  /* celular novo: os dois rolas já pontuaram no antigo, com outro número; o treino de hoje é novo e
     caiu no número 12, que no antigo era outro treino */
  await db.sessions.bulkAdd([{ id: 5, uid: 'velho', data: semana, __local: 1 }, { id: 12, uid: 'novo', data: '2099-01-01', __local: 1 }]);
  await db.pontos.bulkAdd([['rola', 'rola:5:0', semana], ['rola', 'rola:5:1', semana], ['rola', 'rola:12:0', '2099-01-01'], ['quizAcerto', 'quiz:1', semana]]
    .map(([evento, refId, data]) => ({ evento, refId, data, semana, xp: 5, criadoEm: 1 })));
  pontosNuvem = [ponto(0, { evento: 'rola', ref_id: 'rola:12:0', data: semana, semana }), ponto(0, { evento: 'rola', ref_id: 'rola:12:1', data: semana, semana })];
  enviados.length = 0;
  await subirPraLiga();
  ok('celular novo: só o que é novo sobe pra liga, com o id permanente', enviados.flat().map((l) => l.refId), ['rola:novo:0', 'quiz:1']);
  pontosNuvem.push(ponto(0, { evento: 'rola', ref_id: 'rola:novo:0', data: '2099-01-01', semana }), ponto(0, { evento: 'quizAcerto', ref_id: 'quiz:1', data: semana, semana }));
  await restaurarPontos();
  ok('e nada volta em dobro', await db.pontos.count(), 4);
  await db.pontos.clear();
  await restaurarPontos();
  ok('ponto recuperado aponta pro treino deste aparelho', (await db.pontos.toArray()).map((p) => p.refId).includes('rola:12:0'), true);
});

/* ---------- o ponto que a liga já tem não ocupa o banco duas vezes ---------- */
await caso('ponto uma vez só', async () => {
  const { semanaDe } = await import('../src/lib/xp.js');
  const { hoje } = await import('../src/lib/utils.js');
  const [d, semana] = [hoje(), semanaDe()];
  await db.meta.put({ key: 'dono', value: 'u1' });
  /* no aparelho novo o treino terá outro número */
  await db.sessions.add({ id: 7, uid: 't7', data: d });
  const p = (evento, refId, xp, data = d, sem = semana) => ({ evento, refId, xp, data, semana: sem, mes: data.slice(0, 7), criadoEm: Date.now() });
  await db.pontos.bulkAdd([
    p('treino', 'treino:7', 20), p('rola', 'rola:7:0', 12), p('rola', 'rola:7:1', 12),
    p('aula', 'aula:v1', 15), // a liga vai recusar
    p('quizAcerto', 'quiz:1', 10), // na liga com outro valor
    p('treino', 'treino:antigo', 20, '2026-01-05', '2026-01-05'), // velho demais pra liga
  ]);
  const total = async () => (await db.pontos.toArray()).reduce((a, x) => a + x.xp, 0);
  const antes = await total();
  const naLiga = (evento, ref_id, xp) => ponto(0, { evento, ref_id, xp, data: d, semana, mes: d.slice(0, 7) });
  pontosNuvem = [naLiga('treino', 'treino:t7', 20), naLiga('rola', 'rola:t7:0', 12), naLiga('rola', 'rola:t7:1', 12), naLiga('quizAcerto', 'quiz:1', 3)];
  await sincronizar(); await sincronizar();
  ok('só sobe pros registros o ponto que a liga não tem igual',
    [[...nuvem.values()].filter((l) => l.tabela === 'pontos').map((l) => l.dados.refId).sort(), await db.outbox.count()],
    [['aula:v1', 'quiz:1', 'treino:antigo'], 0]);

  /* aparelho novo */
  await db.transaction('rw', db.tables, async (tx) => { tx.semFila = true; for (const t of db.tables) await t.clear(); });
  await db.sessions.add({ uid: 'outro', data: '2026-01-01', __local: 1 });
  await sincronizar(); await restaurarPontos(); await sincronizar(); await restaurarPontos();
  const t7 = await db.sessions.where('uid').equals('t7').first();
  ok('aparelho novo recupera o mesmo total, ligado no treino certo',
    [await total(), await db.pontos.count(), !!(await db.pontos.where('refId').equals(`rola:${t7?.id}:1`).first())], [antes, 6, true]);
  ok('e o que ele recuperou não volta a subir', vivos('pontos'), 3);

  /* outro aparelho, com o app antigo, sobe o ponto recuperado com outra identificação */
  const agora = new Date().toISOString();
  nuvem.set('px', linha('px', { ...p('rola', 'rola:1:0', 12), refs: { refId: 't7' } }, 'pontos', agora));
  await sincronizar();
  ok('o mesmo ponto vindo de um app antigo não dobra', [await total(), await db.pontos.count()], [antes, 6]);
});
await caso('liga fora do ar', async () => {
  const { semanaDe } = await import('../src/lib/xp.js');
  await db.meta.put({ key: 'dono', value: 'u1' });
  await db.pontos.add({ evento: 'short', refId: 'short:1', xp: 1, data: semanaDe(), semana: semanaDe(), criadoEm: 1 });
  ligaFora = true;
  await sincronizar();
  ligaFora = false;
  ok('liga fora do ar: o ponto sobe pros registros', [vivos('pontos'), await db.outbox.count()], [1, 0]);
});

/* ---------- duas chamadas juntas de quem cria registro ---------- */
const juntas = async (fn) => { const r = await Promise.all([fn(), fn()]); await espera(30); return r; };
await caso('criadores', async () => {
  const { darXp } = await import('../src/lib/xp.js');
  await juntas(() => darXp('treino', { refId: 'treino:1' }));
  ok('ponto do mesmo treino, duas vezes juntas: um só', await db.pontos.count(), 1);

  const { sincronizarMarcos, definirMarcos } = await import('../src/lib/milestones.js');
  const dados = { matHoras: 100, rolas: 50, sessoes: 5 };
  const n = definirMarcos(dados).length;
  await juntas(() => sincronizarMarcos(dados));
  ok(`marcos: ${n} conquistas, uma de cada`, [n > 0, await db.milestones.count()], [true, n]);

  const { criarTecnicaPropria } = await import('../src/lib/proprias.js');
  const r = await juntas(() => criarTecnicaPropria({ nome: 'Raspagem do teste' }));
  ok('técnica criada com toque duplo: uma só', [await db.techniques.count(), r.filter((x) => x.erro).length], [1, 1]);

  const { registrarAulaVista } = await import('../src/lib/aulas.js');
  await juntas(() => registrarAulaVista({ id: 'v1', t: 'Aula', d: 60, k: 'aula' }, 60));
  ok('aula marcada como vista duas vezes juntas: um registro, vista 2 vezes', (await db.aulasVistas.toArray()).map((a) => a.vezes), [2]);

  await db.competitions.add({ uid: 'c1', data: '2026-10-01', evento: 'Copa' });
  await juntas(migrarCompeticoes);
  ok('campeonato antigo vira um treino só', [await db.sessions.count(), await db.competitions.count()], [1, 0]);

  await db.gameplans.add({ uid: 'g1', nome: 'Meu plano', ramos: [] });
  await juntas(migrarGameplans);
  ok('game plan antigo vira um plano só', [await db.attackPlans.count(), await db.gameplans.count()], [1, 0]);
});

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
