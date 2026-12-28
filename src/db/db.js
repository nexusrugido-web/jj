import Dexie from 'dexie';
import { SEED } from './seed';
import { PLANOS_ATAQUE } from './attackPlans';
import { planoDoRolaAntigo, removidosAoSalvar } from '../lib/planos';
import { uidEstavel, chaveNome } from '../lib/uid';
import { resultadoDoTexto } from '../lib/competicao';
import { dataLocal } from '../lib/utils';
import { nomeAtual } from './renomeios';

export const db = new Dexie('tatame_os');

/* tabelas que sincronizam com a nuvem */
export const TABELAS_SYNC = [
  'positions', 'categories', 'techniques', 'partners', 'sessions', 'rolls',
  'goals', 'reviews', 'gameplans',
  'injuries', 'competitions',
  'attackPlans', 'gradings', 'milestones', 'media',
  'academies', 'professors',
  'aulasVistas', 'quizRespostas', 'pontos',
  'recFeitas', 'videoEventos',
  /* a comida da Nutrição: os alimentos da pessoa, o dia a dia e as refeições salvas */
  'foods', 'meals', 'dietPlans',
];

/* v1, original */
db.version(1).stores({
  meta: 'key',
  positions: '++id, nome, familia, ordem, arquivada',
  categories: '++id, nome, ordem, arquivada',
  techniques: '++id, nome, categoriaId, origemId, destinoId, status, favorita, arquivada',
  partners: '++id, nome, faixa, arquivada',
  sessions: '++id, data, tipo, arquivada',
  rolls: '++id, sessionId, partnerId, data',
  goals: '++id, status, tipo, prazo, ordem',
  reviews: '++id, techniqueId, proxima, box',
  gameplans: '++id, nome, posicaoId, ordem, arquivada',
  breathProtocols: '++id, nome, ordem, arquivada',
  breathLogs: '++id, data, protocoloId',
  exercises: '++id, nome, grupo, arquivada',
  physical: '++id, data, tipo',
  injuries: '++id, data, regiao, status',
  competitions: '++id, data',
  notes: '++id, data, pin',
  customFields: '++id, entidade, ordem',
});

/* v2, nuvem, mídia, nutrição, academia, graduação, marcos */
db.version(2).stores({
  meta: 'key',
  outbox: '++id, uid, tabela, criadoEm',

  positions: '++id, uid, nome, familia, ordem, arquivada, updatedAt',
  categories: '++id, uid, nome, ordem, arquivada, updatedAt',
  techniques: '++id, uid, nome, categoriaId, origemId, destinoId, status, favorita, arquivada, updatedAt',
  partners: '++id, uid, nome, faixa, arquivada, updatedAt',
  sessions: '++id, uid, data, tipo, arquivada, updatedAt',
  rolls: '++id, uid, sessionId, partnerId, data, updatedAt',
  goals: '++id, uid, status, tipo, escopo, prazo, ordem, updatedAt',
  reviews: '++id, uid, techniqueId, proxima, box, updatedAt',
  gameplans: '++id, uid, nome, posicaoId, ordem, arquivada, updatedAt',
  breathProtocols: '++id, uid, nome, ordem, arquivada, updatedAt',
  breathLogs: '++id, uid, data, protocoloId, updatedAt',
  exercises: '++id, uid, nome, grupo, arquivada, updatedAt',
  physical: '++id, uid, data, tipo, updatedAt',
  injuries: '++id, uid, data, regiao, status, updatedAt',
  competitions: '++id, uid, data, updatedAt',
  notes: '++id, uid, data, pin, updatedAt',
  customFields: '++id, uid, entidade, ordem, updatedAt',

  attackPlans: '++id, uid, nome, faixa, posicao, modo, favorito, arquivada, updatedAt',
  gradings: '++id, uid, data, tipo, faixa, updatedAt',
  milestones: '++id, uid, chave, data, updatedAt',
  media: '++id, uid, tipo, vinculoTipo, vinculoId, data, updatedAt',
  foods: '++id, uid, nome, grupo, arquivada, updatedAt',
  meals: '++id, uid, data, refeicao, updatedAt',
  dietPlans: '++id, uid, nome, ativo, arquivada, updatedAt',
  gymPrograms: '++id, uid, nome, ativo, arquivada, updatedAt',
  gymLogs: '++id, uid, data, programaId, updatedAt',
  supplements: '++id, uid, nome, ativo, updatedAt',
});

/* v3, academias e professores */
db.version(3).stores({
  academies: '++id, uid, nome, arquivada, updatedAt',
  professors: '++id, uid, nome, academiaId, arquivada, updatedAt',
});

/* v4: estudo, quiz e pontos */
db.version(4).stores({
  aulasVistas: '++id, uid, videoId, data, tipo, updatedAt',
  quizRespostas: '++id, uid, perguntaId, acertou, data, caixa, proxima, updatedAt',
  pontos: '++id, uid, evento, xp, refId, data, semana, updatedAt',
});

/* v5: musculação. As tabelas ficam declaradas porque apagar
   uma versão antiga quebraria a migração de quem instalou nessa
   época. Ninguém escreve nelas desde que o registro de treino
   de academia saiu, e por isso também não sincronizam. */
db.version(5).stores({
  mscTreinos: '++id, uid, data, updatedAt',
  mscSeries: '++id, uid, treinoId, exercicioId, data, updatedAt',
});

/* v6: fechar o laço da recomendação */
db.version(6).stores({
  recFeitas: '++id, uid, chave, intencao, alvo, data, resultado, updatedAt',
});

/* ============================================================
   DUAS ABAS ABERTAS

   Toda vez que o app ganha uma tabela nova, o banco do aparelho
   sobe de versão. E subir de versão exige que nenhuma outra aba
   esteja segurando a versão antiga.

   No celular isso quase nunca acontece, porque o app fica numa
   tela só. No computador acontece o tempo todo: a pessoa deixa
   o app aberto numa aba, abre outra, e a aba nova fica esperando
   pra sempre por um banco que a aba velha não solta. A tela não
   carrega e não aparece erro nenhum.

   A resposta é a aba velha soltar o banco quando a nova pede.
   Ela perde o acesso e avisa, em vez de travar as duas.
   ============================================================ */
db.on('versionchange', () => {
  console.warn('[banco] outra aba está atualizando, soltando esta');
  db.close();
});

db.on('blocked', () => {
  console.warn('[banco] outra aba está segurando a versão antiga');
});

/* v7: o acervo de aulas saiu do código e virou tabela no servidor.
   Aqui fica a cópia local, pra o Estudo abrir sem rede. Não entra
   em TABELAS_SYNC de propósito: é conteúdo do app, igual pra todo
   mundo, e não registro de ninguém. */
db.version(7).stores({
  acervo: 'id, k, atualizadoEm',
});

/* v8: o que acontece com cada vídeo. Até aqui o app só sabia que
   uma aula foi concluída, e só quando a pessoa apertava o botão.
   Abrir é o que conta pro limite do dia, e é o começo de saber se
   uma recomendação foi aberta ou ignorada. */
db.version(8).stores({
  videoEventos: '++id, uid, videoId, evento, data, updatedAt',
});

/* ---------- hooks: carimba uid/updatedAt e alimenta a fila de sync ---------- */
let enfileirarRef = null;
export function registrarSync(fn) { enfileirarRef = fn; }
/* a mudança é sempre mais nova que a versão em cima da qual foi feita,
   mesmo num aparelho com o relógio atrasado */
export const depoisDe = (obj) => Math.max(Date.now(), (obj?.updatedAt || 0) + 1);

for (const nome of TABELAS_SYNC) {
  const tabela = db.table(nome);

  tabela.hook('creating', function (pk, obj) {
    if (!obj.uid) obj.uid = crypto.randomUUID();
    if (!obj.updatedAt) obj.updatedAt = Date.now();
    /* __local: veio da nuvem, ou é a biblioteca que todo aparelho cria
       igual. Grava sem voltar pra fila, e a marca não fica no registro. */
    if (obj.__local) { delete obj.__local; return; }
    const snap = { ...obj };
    this.onsuccess = (chave) => enfileirarRef?.(nome, 'upsert', { ...snap, id: chave });
  });

  tabela.hook('updating', function (mods, pk, obj) {
    /* a marca muda a cada gravação que vem da nuvem: quem edita copiando o
       registro inteiro leva a marca velha junto, e aí a edição sobe */
    if (mods.__local && mods.__local !== obj.__local) return;
    const uid = obj.uid || crypto.randomUUID();
    const updatedAt = depoisDe(obj);
    const novo = { ...obj, ...mods, uid, updatedAt };
    /* transação que grava a própria fila (a passada de identidade): a fila
       entra dentro dela, não por fora, senão não seria tudo-ou-nada */
    if (!Dexie.currentTransaction?.semFila) this.onsuccess = () => enfileirarRef?.(nome, 'upsert', novo);
    return { ...mods, uid, updatedAt };
  });

  tabela.hook('deleting', function (pk, obj) {
    const uid = obj?.uid;
    if (uid && !Dexie.currentTransaction?.semFila) this.onsuccess = () => enfileirarRef?.(nome, 'delete', { uid, updatedAt: depoisDe(obj) });
  });
}

/* ---------- meta ---------- */
export async function getMeta(key, fallback = null) {
  const row = await db.meta.get(key);
  return row === undefined ? fallback : row.value;
}
export async function setMeta(key, value) {
  await db.meta.put({ key, value });
  return value;
}

export const DEFAULT_SETTINGS = {
  nome: '', faixa: 'branca', graus: 0, academia: '', professor: '',
  academiaPadraoId: null, professorPadraoId: null, estiloDeclarado: null, quizDispensado: 0,
  dificuldades: [],
  objetivo: 'lazer', sugestoesDispensadas: [], tourVisto: 0, onboardingFeito: 0,
  pesoKg: '',
  inicioTreino: '', acento: 'blood', fundo: 'preto',
  metaSemanal: 4, metaAnualHoras: 200, duracaoRolaPadrao: 5, duracaoTreinoPadrao: 90, posInicialPadrao: 'em_pe',
  mostrarNoDash: {
    escada: true, heat: true, metas: true, revisao: true,
    finalizacoes: true, parceiros: true, dominio: true,
  },
  iaLigada: true, celebrar: true,
};

/* ============================================================
   OS NOMES NOVOS DAS TÉCNICAS, NO QUE JÁ ESTÁ GRAVADO

   Uma vez por aparelho: troca o nome antigo pelo novo (ver
   renomeios.js) na biblioteca, nos treinos, nos rolas e nas metas.
   O uid da técnica não muda, então a nuvem e as aulas continuam
   ligadas. Duas técnicas que viraram o mesmo nome são juntadas logo
   depois, pelo limparDuplicados.
   ============================================================ */
export async function renomearTecnicas() {
  /* v2: a v1 não conhecia os nomes da lista antiga (RENOMEAR, mais
     abaixo), e o "Katagatame (braço-cabeça)" dos rolas ficou pra trás.
     v3: "100kg (side control)" virou "Controle lateral, 100kg".
     v4: o "Katagatame (triângulo de braço)" servia pra montada e pro
     100kg; virou "Katagatame dos 100kg".
     v5: todo armlock com o mesmo nome ("Armlock da montada"...).
     v6: Short choke e Estrangulamento de braço em X juntaram. */
  if (await getMeta('renomeou_v6', false)) return;
  const troca = (n) => nomeFinal(n);
  const trocaLista = (l) => (Array.isArray(l) ? l.map(troca) : l);
  const mudou = (a, b) => JSON.stringify(a) !== JSON.stringify(b);

  await db.transaction('rw', db.techniques, async () => {
    for (const t of await db.techniques.toArray()) {
      /* a biblioteca é igual em todo aparelho: a troca fica só aqui (__local),
         sem subir. Cada aparelho faz a sua. */
      const novo = nomeFinal(t.nome);
      if (novo !== t.nome) await db.techniques.update(t.id, { nome: novo, __local: Math.random() });
    }
  });
  for (const s of await db.sessions.toArray()) {
    const foco = (s.focoTecnicas || []).map((f) => ({ ...f, nome: troca(f.nome) }));
    const doDia = trocaLista(s.tecnicasDoDia);
    if (mudou(foco, s.focoTecnicas || []) || mudou(doDia, s.tecnicasDoDia)) {
      await db.sessions.update(s.id, { focoTecnicas: foco, ...(s.tecnicasDoDia ? { tecnicasDoDia: doDia } : {}) });
    }
  }
  const trocaMapa = (m) => Object.fromEntries(Object.entries(m || {}).map(([k, v]) => [k, trocaLista(v)]));
  for (const r of await db.rolls.toArray()) {
    const novo = {
      subsAplicadas: trocaLista(r.subsAplicadas || []),
      subsSofridas: trocaLista(r.subsSofridas || []),
      tecMeus: trocaMapa(r.tecMeus),
      tecDele: trocaMapa(r.tecDele),
    };
    if (mudou(novo.subsAplicadas, r.subsAplicadas || []) || mudou(novo.subsSofridas, r.subsSofridas || [])
      || mudou(novo.tecMeus, r.tecMeus || {}) || mudou(novo.tecDele, r.tecDele || {})) {
      await db.rolls.update(r.id, novo);
    }
  }
  for (const g of await db.goals.toArray()) {
    if (typeof g.alvo === 'string' && nomeFinal(g.alvo) !== g.alvo) await db.goals.update(g.id, { alvo: nomeFinal(g.alvo) });
  }
  await setMeta('renomeou_v6', true);
}

/* ============================================================
   A BIBLIOTECA ARRUMADA, NO QUE JÁ ESTÁ NO APARELHO

   As entradas de perna (ashi, saddle, 50/50, SLX) estavam como
   chave de perna e apareciam na lista de finalização do rola; o
   leg drag da 50/50 é passagem; a levantada técnica é escapada, não
   queda; e o katagatame que ficou com o nome do 100kg sai do 100kg.
   Os rolas apontam pelo nome, então nenhum registro muda: só onde a
   técnica aparece e como ela conta. Uma vez por aparelho.
   v2 (05/11/2026): Backside 50/50 é posição (sai da lista de
   finalização; o rola antigo continua mostrando o nome gravado), e
   nasce a categoria Compressões, com as finalizações que esmagam ou
   abrem à força em vez de girar uma articulação.
   v3: o bicep slicer entra em Compressões; quem já tinha rodado a v2
   roda de novo (os ajustes são idempotentes).
   ============================================================ */
const ARRUMAR = {
  'Entrada no ashi garami': { cat: 'transicao' },
  'Entrada no outside ashi': { cat: 'transicao' },
  'Entrada no saddle (411)': { cat: 'transicao' },
  'Entrada no 50/50': { cat: 'transicao' },
  'Entrada no single leg X': { cat: 'transicao' },
  'Transição ashi para saddle': { cat: 'transicao' },
  'Leg drag da 50/50': { cat: 'passagem' },
  'Levantada técnica': { cat: 'escapada' },
  'Katagatame dos 100kg': { de: 'cem_quilos' },
  'Backside 50/50': { cat: 'guarda', para: 'g50', tags: ['posicao'] },
  'Cadeira elétrica (finalização)': { cat: 'compressao' },
  'Banana split': { cat: 'compressao' },
  'Compressão de panturrilha (calf slicer)': { cat: 'compressao' },
  'Chave de bíceps (bicep slicer)': { cat: 'compressao' },
};

export async function arrumarBiblioteca() {
  if (await getMeta('biblioteca_v3', false)) return;
  const cat = Object.fromEntries((await db.categories.toArray()).filter((c) => c.slug).map((c) => [c.slug, c.id]));
  /* categoria que nasceu depois da instalação */
  for (const c of SEED.categories) {
    if (cat[c.slug]) continue;
    cat[c.slug] = await db.categories.add({ ...c, uid: uidEstavel(chaveNome('categories', c.nome)), arquivada: 0, criadoEm: Date.now(), __local: 1 });
  }
  const pos = Object.fromEntries((await db.positions.toArray()).filter((p) => p.slug).map((p) => [p.slug, p.id]));
  await db.transaction('rw', db.techniques, async () => {
    for (const t of await db.techniques.toArray()) {
      const a = ARRUMAR[t.nome];
      if (!a) continue;
      const patch = {};
      if (a.cat && cat[a.cat]) patch.categoriaId = cat[a.cat];
      if (a.de && pos[a.de]) patch.origemId = pos[a.de];
      if (a.para && pos[a.para]) patch.destinoId = pos[a.para];
      if (a.tags) patch.tags = [...new Set([...(t.tags || []), ...a.tags])];
      /* a biblioteca é igual em todo aparelho: fica só aqui, sem subir */
      if (Object.keys(patch).length) await db.techniques.update(t.id, { ...patch, __local: Math.random() });
    }
  });
  await setMeta('biblioteca_v3', true);
}

/* ---------- seed ---------- */
export async function ensureSeed() {
  const v1 = await getMeta('seeded_v1', false);
  if (!v1) {
    await db.transaction('rw',
      [db.positions, db.categories, db.techniques, db.breathProtocols, db.exercises, db.meta],
      async () => {
        const posMap = {};
        for (const p of SEED.positions) posMap[p.slug] = await db.positions.add({ ...p, uid: uidEstavel(chaveNome('positions', p.nome)), arquivada: 0, criadoEm: Date.now(), __local: 1 });
        const catMap = {};
        for (const c of SEED.categories) catMap[c.slug] = await db.categories.add({ ...c, uid: uidEstavel(chaveNome('categories', c.nome)), arquivada: 0, criadoEm: Date.now(), __local: 1 });
        /* de uma vez: uma por uma segurava a primeira abertura */
        await db.techniques.bulkAdd(SEED.techniques.map((t) => ({
          uid: uidEstavel(chaveNome('techniques', t.antigo || t.pt)),
          nome: t.pt, nomeEn: t.en || '',
          categoriaId: catMap[t.cat] ?? null,
          origemId: posMap[t.from] ?? null,
          destinoId: posMap[t.to] ?? null,
          modo: t.modo || 'ambos',
          faixaMin: t.faixaMin || 'branca',
          restricao: t.restricao || '',
          nomeJp: t.nomeJp || '',
          nivelSugerido: t.nivel_sugerido || '',
          status: 'nao_iniciada', nivel: 0, favorita: 0,
          tags: t.tags || [], video: '', detalhes: '',
          arquivada: 0, criadoEm: Date.now(), __local: 1,
        })));
        for (const b of SEED.breathProtocols) await db.breathProtocols.add({ ...b, uid: uidEstavel(chaveNome('breathProtocols', b.nome)), arquivada: 0, criadoEm: Date.now() });
        for (const e of SEED.exercises) await db.exercises.add({ ...e, uid: uidEstavel(chaveNome('exercises', e.nome)), arquivada: 0, criadoEm: Date.now() });
        await db.meta.put({ key: 'settings', value: DEFAULT_SETTINGS });
        await db.meta.put({ key: 'seeded_v1', value: true });
      });
  }

  /* v3: quem já tinha o app instalado ficou com a biblioteca antiga.
     Aqui completamos com as técnicas que faltam, sem tocar no que ele editou. */
  const v5 = await getMeta('seeded_v5', false);
  if (v5 !== true) {
    const existentes = new Set(
      (await db.techniques.toArray()).map((t) =>
        String(t.nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase())
    );
    /* cria as categorias e posições que passaram a existir depois */
    const cats = await db.categories.toArray();
    const catPorSlug = Object.fromEntries(cats.filter((c) => c.slug).map((c) => [c.slug, c.id]));
    for (const c of SEED.categories) {
      if (catPorSlug[c.slug]) continue;
      catPorSlug[c.slug] = await db.categories.add({
        ...c, uid: uidEstavel(chaveNome('categories', c.nome)), arquivada: 0, criadoEm: Date.now(), __local: 1,
      });
    }

    const posicoes = await db.positions.toArray();
    const posPorSlug = Object.fromEntries(posicoes.filter((p) => p.slug).map((p) => [p.slug, p.id]));
    for (const p of SEED.positions) {
      if (posPorSlug[p.slug]) continue;
      posPorSlug[p.slug] = await db.positions.add({
        ...p, uid: uidEstavel(chaveNome('positions', p.nome)), arquivada: 0, criadoEm: Date.now(), __local: 1,
      });
    }

    let novas = 0;
    for (const t of SEED.techniques) {
      const chave = String(t.pt).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
      if (existentes.has(chave)) continue;
      await db.techniques.add({
        uid: uidEstavel(chaveNome('techniques', t.antigo || t.pt)),
        nome: t.pt, nomeEn: t.en || '',
        categoriaId: catPorSlug[t.cat] ?? null,
        origemId: posPorSlug[t.from] ?? null,
        destinoId: posPorSlug[t.to] ?? null,
        modo: t.modo || 'ambos',
        faixaMin: t.faixaMin || 'branca',
        restricao: t.restricao || '',
        nomeJp: t.nomeJp || '',
        nivelSugerido: t.nivel_sugerido || '',
        status: 'nao_iniciada', nivel: 0, favorita: 0,
        tags: t.tags || [], video: '', detalhes: '',
        arquivada: 0, criadoEm: Date.now(), __local: 1,
      });
      novas++;
    }
    await db.meta.put({ key: 'seeded_v5', value: true });
    if (novas) console.info(`[seed] ${novas} técnicas novas adicionadas à biblioteca`);
  }

  await renomearTecnicas();
  await arrumarBiblioteca();

  const v2 = await getMeta('seeded_v2', false);
  if (!v2) {
    for (const p of PLANOS_ATAQUE) await db.attackPlans.add({ ...p, uid: uidEstavel(chaveNome('attackPlans', p.slug)), favorito: 0, arquivada: 0, pronto: 1, criadoEm: Date.now(), __local: 1 });
    await db.meta.put({ key: 'seeded_v2', value: true });
  }
  await atualizarProntos();
}

/* ---------- os prontos de quem já tem ----------
   O pronto não é editado no lugar ("Ajustar ao meu jogo" faz uma cópia),
   então o que está no aparelho é a semente de antes. Quando a versão do
   pronto sobe, o conteúdo vira o novo; favorito, arquivada, id e uid
   ficam. As peças de antes que saíram vão pra "removidos", e o rola que
   apontava pra elas continua achando o nome. Pronto intacto (sem
   favorito, sem arquivar, nunca mexido: a regra de sementeIntacta em
   sync.js) não vai pra fila: continua só no aparelho. */
const CONTEUDO_DO_PRONTO = ['nome', 'posicao', 'modo', 'tipo', 'faixa', 'resumo', 'legal', 'aviso', 'objetivo', 'objetivoTipo',
  'finalizacaoPreferida', 'finalizacoesAceitas', 'passos', 'ligacoes', 'versao'];
export async function atualizarProntos() {
  const novos = new Map(PLANOS_ATAQUE.map((p) => [p.slug, p]));
  let n = 0;
  for (const p of await db.attackPlans.toArray()) {
    const novo = p.pronto && p.slug && novos.get(p.slug);
    if (!novo || (p.versao || 1) >= novo.versao) continue;
    const patch = Object.fromEntries(CONTEUDO_DO_PRONTO.map((k) => [k, novo[k] ?? (k === 'finalizacoesAceitas' ? [] : k === 'ligacoes' ? [] : '')]));
    patch.removidos = removidosAoSalvar(p, novo);
    const intacto = !p.favorito && !p.arquivada && (p.updatedAt || 0) - (p.criadoEm || 0) <= 5000;
    await db.attackPlans.update(p.id, intacto ? { ...patch, __local: Math.random() } : patch);
    n++;
  }
  return n;
}

/* ---------- renomeia o que mudou de nome ----------
   O nome já foi corrigido no seed, mas quem instalou antes
   continua com o antigo gravado no banco. */
const RENOMEAR = [
  ['Cem quilos (por cima)', 'Controle lateral, 100kg'],   // lint-copy-ok
  ['Cem quilos (por baixo)', 'Controle lateral sofrido, 100kg'], // lint-copy-ok
  ['100kg (por cima)', 'Controle lateral, 100kg'],
  ['Sob os cem quilos', 'Controle lateral sofrido, 100kg'], // lint-copy-ok
  ['Sob os 100kg', 'Controle lateral sofrido, 100kg'],
  ['Pegada nas costas', 'Controle das costas'],
  ['Kesa gatame', 'Gravata, kesa gatame'],
  ['X-guard', 'Guarda X'],
  ['Single leg X', 'Guarda X simples'],
  ['Saddle / 411', 'Enrosco interno, 411'],
  ['Z-guard / knee shield', 'Escudo de joelho, z-guard'],
  ['Tartaruga (quatro apoios)', 'Tartaruga'],
  ['Combatendo a guarda (por cima)', 'Combatendo a guarda, por cima'],
  ['Meia-guarda por cima', 'Meia-guarda, por cima'],
  ['Clinch / pegada em pé', 'Clinch, pegada em pé'],
  ['Chave de braço (armlock)', 'Chave de braço, armlock'],
  ['Katagatame (braço-cabeça)', 'Katagatame, braço e cabeça'],
  ['Passagem em toureio', 'Passagem toureando'],
];

/* o nome de hoje de qualquer nome que a técnica já teve. A lista
   acima é mais velha que a varredura de nomes (renomeios.js) e aponta
   pra nomes que a varredura trocou de novo: "Katagatame (braço-cabeça)"
   ia pra "Katagatame, braço e cabeça", que hoje é "Katagatame
   (triângulo de braço)". E "Chave de braço (armlock)", que ela trocava
   por "Chave de braço, armlock", voltou a ser o nome certo: essa troca
   não acontece mais, senão desfazia a varredura a cada abertura. */
export function nomeFinal(nome) {
  const velho = RENOMEAR.find(([de]) => de === nome);
  return nomeAtual(velho ? velho[1] : nome);
}
/* os nomes da lista acima, pra simulação no servidor (scripts/teste-simulacao-tecnicas.mjs) */
export const NOMES_ANTIGOS_DO_BANCO = RENOMEAR.map(([de]) => de);

/* qualquer falha aqui custa o histórico da pessoa, então
   vale saber exatamente onde quebrou */
async function reportar(erro, onde) {
  try {
    const m = await import('../lib/monitor');
    m.registrarErro(erro, { tipo: 'banco', onde, versao: db.verno });
  } catch { console.error('[banco]', onde, erro); }
}

export async function renomearAntigos() {
  let n = 0;
  try {
  for (const tabela of ['positions', 'categories', 'techniques', 'attackPlans']) {
    if (!db[tabela]) continue;
    const linhas = await db[tabela].toArray();
    for (const l of linhas) {
      let nome = l.nome;
      let posicao = l.posicao;
      let mudou = false;
      for (const [de] of RENOMEAR) {
        const para = nomeFinal(de);
        if (para === de) continue;
        /* só troca quando o nome inteiro bate. Trocar por pedaço
           estragaria "Chave de braço dos 100kg". */
        if (nome === de) { nome = para; mudou = true; }
        if (posicao === de) { posicao = para; mudou = true; }
      }
      if (mudou) {
        const patch = { nome };
        if (l.posicao !== undefined) patch.posicao = posicao;
        await db[tabela].update(l.id, patch);
        n++;
      }
    }
  }
    return n;
  } catch (e) {
    await reportar(e, 'renomearAntigos');
    return n;
  }
}

/* ---------- rola de treino Drill que nasceu como luta ----------
   O contexto do rola não tinha como ser escolhido na tela, então
   até o treino do tipo Drill gravava "rola", e o drill contava como
   luta e como uso sob resistência. Roda uma vez. */
export async function consertarContextoDoDrill() {
  if (await getMeta('contexto_drill_v1', false)) return 0;
  const drills = await db.sessions.where('tipo').equals('drill').primaryKeys();
  let n = 0;
  for (const id of drills) {
    n += await db.rolls.where('sessionId').equals(id)
      .filter((r) => (r.contexto || 'rola') !== 'drill')
      .modify({ contexto: 'drill' });
  }
  await setMeta('contexto_drill_v1', true);
  return n;
}

/* ---------- o rola que usou plano passa a apontar pela peça ----------
   Antes guardava a posição do golpe na lista, que muda quando uma
   peça sai do plano. Roda em todo boot, mas só mexe no rola que ainda
   está no formato antigo (o que chega de outro aparelho também).
   A regra de quando dá pra confiar no número fica em planoDoRolaAntigo. */
export async function migrarRolasDosPlanos() {
  const antigos = await db.rolls.filter((r) => !!r.plano && r.plano.peca === undefined).toArray();
  if (!antigos.length) return 0;
  const planos = new Map((await db.attackPlans.toArray()).map((p) => [p.uid, p]));
  for (const r of antigos) await db.rolls.update(r.id, { plano: planoDoRolaAntigo(r, planos.get(r.plano.uid)) });
  return antigos.length;
}

/* ---------- segundos assistidos que foram gravados errado ----------
   Concluir aula pela recomendação do Painel e do Domínio mandava a
   aula inteira no lugar dos segundos, e o registro guardava um
   objeto onde devia ter um número. Roda uma vez e deixa a duração
   da aula, que é o que a conclusão significa. */
export async function consertarAulasVistas() {
  if (await getMeta('vistas_consertadas', false)) return 0;
  let n = 0;
  try {
    for (const v of await db.aulasVistas.toArray()) {
      const s = v.segundosVistos;
      if (typeof s !== 'number' || !Number.isFinite(s) || s < 0) {
        await db.aulasVistas.update(v.id, { segundosVistos: Number(v.duracao) || 0 });
        n++;
      }
    }
    await setMeta('vistas_consertadas', true);
  } catch (e) {
    await reportar(e, 'consertarAulasVistas');
  }
  return n;
}

/* ---------- resgate dos game plans da v1 ----------
   A tela antiga de Game Plan virou "Planos de ataque" e mudou de tabela.
   Quem tinha planos criados na v1 ficaria com eles presos e invisíveis. */
/* ============================================================
   OS CAMPEONATOS VIRAM TREINO

   Competição deixou de ser um módulo à parte: virou o treino do
   tipo competição, com cada luta como um rola. O que já estava
   registrado vem junto, e o uid sai do registro antigo: dois
   aparelhos migrando o mesmo campeonato criam o mesmo treino,
   não dois.
   ============================================================ */
/* na mesma transação: duas abas abrindo juntas criavam em dobro */
export const migrarCompeticoes = () => db.transaction('rw', db.competitions, db.sessions, async () => {
  const antigos = await db.competitions.toArray();
  if (!antigos.length) return 0;

  let n = 0;
  for (const c of antigos) {
    const uid = uidEstavel(`competicao:${c.uid || c.id}`);
    const existe = await db.sessions.where('uid').equals(uid).first();
    if (!existe) {
      await db.sessions.add({
        uid,
        data: c.data || dataLocal(),
        tipo: 'competicao',
        duracao: 0,
        academiaId: null,
        professorId: null,
        foco: '',
        focoTecnicas: [],
        nota: [c.aprendizados && `Aprendi: ${c.aprendizados}`, c.notas].filter(Boolean).join('\n'),
        rpe: null,
        competicao: {
          evento: c.evento || 'Campeonato',
          organizacao: c.organizacao || '',
          modalidade: c.modalidade === 'nogi' ? 'nogi' : 'gi',
          divisao: '',
          categoria: c.categoria || '',
          absoluto: false,
          pesoKg: c.peso || '',
          resultado: resultadoDoTexto(c.colocacao),
          /* o registro antigo só tinha a soma das lutas, sem cada uma */
          lutas: Number(c.lutas) || 0,
          vitorias: Number(c.vitorias) || 0,
          derrotas: Number(c.derrotas) || 0,
          metodo: c.metodo || '',
        },
        criadoEm: c.criadoEm || Date.now(),
      });
      n++;
    }
    await db.competitions.delete(c.id);
  }
  return n;
});

export const migrarGameplans = () => db.transaction('rw', db.gameplans, db.positions, db.attackPlans, async () => {
  const antigos = await db.gameplans.toArray();
  if (!antigos.length) return 0;

  const posicoes = await db.positions.toArray();
  const nomePos = Object.fromEntries(posicoes.map((p) => [p.id, p.nome]));
  const jaTem = new Set((await db.attackPlans.toArray()).map((p) => (p.nome || '').toLowerCase()));

  let n = 0;
  for (const g of antigos) {
    if (jaTem.has((g.nome || '').toLowerCase())) { await db.gameplans.delete(g.id); continue; }
    await db.attackPlans.add({
      nome: g.nome || 'Plano sem nome',
      faixa: 'branca',
      posicao: nomePos[g.posicaoId] || '',
      modo: 'ambos',
      tipo: g.tipo === 'defesa' ? 'defesa' : 'ataque',
      resumo: g.notas || '',
      aviso: '',
      legal: true,
      passos: (g.ramos || []).map((r) => ({
        gatilho: r.gatilho || '', acao: r.acao || '',
        seFalhar: r.seFalhar || '', proxima: '', detalhe: '',
      })),
      favorito: 0, arquivada: 0, pronto: 0,
      criadoEm: g.criadoEm || Date.now(),
    });
    await db.gameplans.delete(g.id);
    n++;
  }
  return n;
});

/* ---------- limpeza de duplicados ----------
   Conserta bibliotecas que duplicaram (celular semeou um conjunto,
   computador outro, e o sync baixou os dois). Roda no boot, é barato
   quando não há nada pra limpar. */
export async function limparDuplicados() {
  const chaveDe = (l) => String(l.slug || l.nome || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

  async function dedupe(tabela) {
    if (!db[tabela]) return new Map();
    const linhas = (await db[tabela].toArray()).sort((a, b) => a.id - b.id);
    const vistos = new Map();
    const remap = new Map();
    const apagar = [];
    for (const l of linhas) {
      const k = chaveDe(l);
      if (!k) continue;
      if (vistos.has(k)) { remap.set(l.id, vistos.get(k)); apagar.push(l.id); }
      else vistos.set(k, l.id);
    }
    if (apagar.length) await db[tabela].bulkDelete(apagar);
    return remap;
  }

  const rePos = await dedupe('positions');
  const reCat = await dedupe('categories');
  await dedupe('techniques');
  await dedupe('attackPlans');
  await dedupe('gymPrograms');
  await dedupe('breathProtocols');
  await dedupe('exercises');

  const total = rePos.size + reCat.size;

  // aponta as referências antigas para o registro que sobreviveu
  if (rePos.size || reCat.size) {
    const tecs = await db.techniques.toArray();
    for (const t of tecs) {
      const patch = {};
      if (rePos.has(t.origemId)) patch.origemId = rePos.get(t.origemId);
      if (rePos.has(t.destinoId)) patch.destinoId = rePos.get(t.destinoId);
      if (reCat.has(t.categoriaId)) patch.categoriaId = reCat.get(t.categoriaId);
      if (Object.keys(patch).length) await db.techniques.update(t.id, patch);
    }
  }
  if (rePos.size) {
    const rls = await db.rolls.toArray();
    for (const r of rls) {
      const arruma = (arr) => [...new Set((arr || []).map((id) => rePos.get(id) ?? id))];
      const dom = arruma(r.posDominadas);
      const inf = arruma(r.posSofridas);
      const mudou = JSON.stringify(dom) !== JSON.stringify(r.posDominadas || []) ||
                    JSON.stringify(inf) !== JSON.stringify(r.posSofridas || []);
      if (mudou) await db.rolls.update(r.id, { posDominadas: dom, posSofridas: inf });
    }
  }
  return total;
}

/* ---------- export / import ---------- */
const TABLES = ['meta', ...TABELAS_SYNC];
/* de quem é o aparelho e o que ficou esperando cada conta: não vem de backup
   nem sai na troca de conta */
export const DO_APARELHO = ['dono', 'fila_guardada'];

export async function exportAll() {
  const dump = { app: 'tatame-os', versao: 2, exportadoEm: new Date().toISOString(), dados: {} };
  for (const t of TABLES) { if (db[t]) dump.dados[t] = await db[t].toArray(); }
  return dump;
}

export async function importAll(dump, { substituir = false } = {}) {
  if (!dump || !dump.dados) throw new Error('Arquivo inválido: não encontrei o campo "dados".');
  const tabelas = TABLES.filter((t) => db[t]);
  /* restaurar é uma edição de agora: com a hora velha do backup, o que foi
     apagado depois dele voltaria a sumir na sincronização */
  const { sementeIntacta } = await import('../lib/sync');
  const agora = Date.now();
  const deAgora = (t) => (r) => (t === 'meta' || sementeIntacta(t, r) ? r : { ...r, updatedAt: agora });
  await db.transaction('rw', tabelas.map((t) => db[t]), async () => {
    for (const t of tabelas) {
      if (!dump.dados[t]) continue;
      const linhas = t === 'meta' ? dump.dados[t].filter((l) => !DO_APARELHO.includes(l.key)) : dump.dados[t];
      if (substituir) await (t === 'meta' ? db.meta.where('key').noneOf(DO_APARELHO).delete() : db[t].clear());
      await db[t].bulkPut(linhas.map(deAgora(t)));
    }
    await db.meta.delete('manutencao'); // backup antigo passa pela faxina na próxima abertura
  });
}

export async function wipeAll() {
  const tabelas = [...TABLES, 'outbox'].filter((t) => db[t]);
  await db.transaction('rw', tabelas.map((t) => db[t]), async (tx) => {
    tx.semFila = true; // é só deste aparelho: na nuvem nada é apagado
    for (const t of tabelas) await db[t].clear();
  });
}

export function toCSV(rows, colunas) {
  if (!rows.length) return '';
  const cols = colunas || Object.keys(rows[0]);
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = Array.isArray(v) ? v.join('|') : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

/* ============================================================
   TREINOS REPETIDOS

   Um bug do botão de salvar (24/09/2026) deixava a folha aberta
   sem aviso, e cada toque a mais gravava o mesmo treino de novo.
   Repetido é o treino igual em tudo (dia, tipo, duração, academia,
   professor, anotação, técnicas e rolas) criado até 10 minutos
   depois de outro. Quem treina duas vezes no dia registra com
   horas de diferença, e esse fica. Sai o repetido, os rolas dele
   e os pontos que ele gerou; apagar também apaga na nuvem.
   ============================================================ */
const JANELA_DE_REPETIDO = 10 * 60 * 1000;

/* A MESMA ACADEMIA CADASTRADA DUAS VEZES
   O Salvar não travava no toque repetido (bug 39, até a 12-31): a pessoa
   ficava com cinco iguais. Igual em tudo e criada até 10 minutos depois
   da outra, vira uma só: a repetida é arquivada (não apagada) e o que
   apontava pra ela passa pra primeira. Devolve quantas juntou. */
export async function juntarAcademiasRepetidas() {
  return db.transaction('rw', db.academies, db.sessions, db.professors, db.partners, db.gradings, db.meta, async () => {
    const troca = new Map();
    const vistas = new Map();
    const lista = (await db.academies.filter((a) => !a.arquivada).toArray()).sort((a, b) => (a.criadoEm || 0) - (b.criadoEm || 0) || a.id - b.id);
    for (const a of lista) {
      const k = JSON.stringify([a.nome, a.cidade, a.equipe, a.notas].map((x) => String(x || '').trim().toLowerCase()));
      const fica = vistas.get(k);
      if (fica && a.criadoEm && a.criadoEm - (fica.criadoEm || 0) <= JANELA_DE_REPETIDO) troca.set(a.id, fica.id);
      else vistas.set(k, a);
    }
    if (!troca.size) return 0;
    for (const t of ['sessions', 'professors', 'partners', 'gradings']) {
      for (const r of await db[t].filter((x) => troca.has(x.academiaId)).toArray()) await db[t].update(r.id, { academiaId: troca.get(r.academiaId) });
    }
    const s = (await db.meta.get('settings'))?.value;
    if (s) {
      const novo = { ...s, academiaPadraoId: troca.get(s.academiaPadraoId) ?? s.academiaPadraoId };
      if (s.padroesTreino) novo.padroesTreino = Object.fromEntries(Object.entries(s.padroesTreino).map(([t, p]) => [t, { ...p, academiaId: troca.get(p?.academiaId) ?? p?.academiaId }]));
      if (JSON.stringify(novo) !== JSON.stringify(s)) await db.meta.put({ key: 'settings', value: { ...novo, updatedAt: depoisDe(s) } });
    }
    for (const id of troca.keys()) await db.academies.update(id, { arquivada: 1 });
    return troca.size;
  });
}

export async function limparTreinosRepetidos() {
  const sessoes = (await db.sessions.toArray()).sort((a, b) => (a.criadoEm || 0) - (b.criadoEm || 0));
  if (sessoes.length < 2) return 0;
  const rolas = await db.rolls.toArray();
  const rolasDe = new Map();
  for (const r of rolas) {
    if (!rolasDe.has(r.sessionId)) rolasDe.set(r.sessionId, []);
    rolasDe.get(r.sessionId).push(r);
  }
  const semId = ({ id, uid, sessionId, updatedAt, criadoEm, sincronizado, ...resto }) => resto;
  const assinatura = (s) => JSON.stringify([
    semId(s),
    (rolasDe.get(s.id) || []).map((r) => JSON.stringify(semId(r))).sort(),
  ]);

  const ultimaVez = new Map();
  const apagar = [];
  for (const s of sessoes) {
    const k = assinatura(s);
    const antes = ultimaVez.get(k);
    if (antes !== undefined && s.criadoEm && (s.criadoEm - antes) <= JANELA_DE_REPETIDO) apagar.push(s);
    ultimaVez.set(k, s.criadoEm || 0);
  }
  if (!apagar.length) return 0;

  const ids = new Set(apagar.map((s) => s.id));
  const refs = (p) => {
    const m = String(p.refId || '').match(/^(treino|rola):(\d+)/);
    return m && ids.has(Number(m[2]));
  };
  const pontos = (await db.pontos.toArray()).filter(refs);
  for (const s of apagar) {
    await db.rolls.where('sessionId').equals(s.id).delete();
    await db.sessions.delete(s.id);
  }
  for (const p of pontos) await db.pontos.delete(p.id);
  return apagar.length;
}
