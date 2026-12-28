import Dexie from 'dexie';
import { db, TABELAS_SYNC, DO_APARELHO, limparDuplicados } from '../db/db';
import { RENOMEAR } from '../db/renomeios';
import { uidEstavel, chaveNome } from './uid';
import { supabase, supabaseConfigurado, sessaoAtual } from './supabase';
import { repararRelacoes } from './reparo';

/* ============================================================
   SYNC OFFLINE-FIRST
   - O IndexedDB continua sendo a fonte de verdade LOCAL.
   - Toda gravação entra numa fila (outbox).
   - Quando tem internet + login, a fila sobe e o que mudou desce.
   - Conflito: vence a edição mais nova (last-write-wins).
   O app funciona 100% sem nada disso configurado.
   ============================================================ */

const ouvintes = new Set();
let estado = { rodando: false, ultimo: null, pendentes: 0, erro: null, ligado: false };

export function onSync(fn) {
  ouvintes.add(fn);
  fn(estado);
  return () => ouvintes.delete(fn);
}
function emitir(patch) {
  if (Object.keys(patch).every((k) => estado[k] === patch[k])) return; // nada mudou: a tela não redesenha
  estado = { ...estado, ...patch };
  ouvintes.forEach((f) => f(estado));
}

export async function contarPendentes() {
  const n = (await db.outbox.count()) + foraDaFila.length;
  emitir({ pendentes: n });
  return n;
}

/* ---------- enfileirar ---------- */
/* o item da fila; quem grava a fila dentro da própria transação usa o mesmo formato */
export const itemDaFila = (tabela, op, registro) => ({
  tabela,
  op, // upsert | delete
  uid: registro.uid,
  dados: op === 'delete' ? null : registro,
  updatedAt: registro.updatedAt || Date.now(),
  criadoEm: Date.now(),
  tentativas: 0,
});

/* o que não coube na fila (disco cheio, banco ocupado) espera aqui, conta
   como pendente e tenta entrar de novo a cada ciclo.
   shortcut: fica na memória; se o app fechar antes, a próxima abertura
   reenvia as tabelas inteiras, mas um apagar feito nessa hora se perde. */
const foraDaFila = [];
async function porNaFila(item) {
  try {
    await Dexie.ignoreTransaction(() => db.outbox.add(item));
    return true;
  } catch (e) {
    console.error('[sync] não entrou na fila', e);
    foraDaFila.push(item);
    await Dexie.ignoreTransaction(() => db.meta.delete('nuvem_tabelas')).catch(() => {});
    return false;
  }
}

export async function enfileirar(tabela, op, registro) {
  if (!supabaseConfigurado) return;          // nuvem desligada: nada de fila
  if (!TABELAS_SYNC.includes(tabela)) return;

  // Os hooks do Dexie disparam DENTRO da transação da tabela que mudou.
  // Gravar no outbox ali de dentro estoura NotFoundError, porque essa
  // tabela não está no escopo. ignoreTransaction faz a gravação sair
  // da transação atual e rodar por fora.
  // Falhar aqui nunca derruba a gravação principal.
  await porNaFila(itemDaFila(tabela, op, registro));
  // a contagem também roda por fora: ainda dentro do hook, ela caía na
  // transação que já tinha terminado (TransactionInactiveError solto no
  // console a cada gravação)
  Dexie.ignoreTransaction(() => contarPendentes()).catch(() => {});
  agendar();
}

/* ============================================================
   AS CONFIGURAÇÕES SOBEM TAMBÉM

   Treino, rola, meta e lesão sempre subiram; as configurações não
   (ficavam só no aparelho, menos nome, faixa e ritmo, que vão pro
   perfil da liga). Quem trocava de celular recuperava os treinos,
   mas perdia o ano de nascimento, a meta de horas, a academia e o
   professor padrão, a duração do treino, as técnicas liberadas, e
   ainda caía no primeiro acesso de novo.

   Agora elas vão pro mesmo lugar dos treinos (registros), num
   registro só por pessoa: o id dele é o id da conta. Vale a versão
   mais nova, igual ao resto.
   ============================================================ */
export const TABELA_AJUSTES = 'settings';

export async function enfileirarAjustes(settings) {
  /* aparelho que ainda não fez o primeiro acesso não sobe nada: num
     celular novo, ele subiria configurações em branco por cima das
     boas que estão na nuvem, antes de baixá-las */
  if (!supabaseConfigurado || !settings?.onboardingFeito) return;
  await porNaFila({
    tabela: TABELA_AJUSTES, op: 'upsert', uid: TABELA_AJUSTES,
    dados: settings, updatedAt: settings.updatedAt || Date.now(), criadoEm: Date.now(), tentativas: 0,
  });
  contarPendentes().catch(() => {});
  agendar();
}

/* ============================================================
   A BIBLIOTECA NÃO SOBE

   Posições, categorias e técnicas da biblioteca nascem iguais em
   todo aparelho, com o mesmo uid. Enquanto o aluno não mexe, subir
   não serve pra nada: só ocupa o banco grátis e, pior, uma cópia
   zerada de um aparelho novo sobrescrevia na nuvem o que ele tinha
   marcado no outro. Mexeu (status, favorita, nota), vira dado dele
   e sobe como qualquer outro.
   ============================================================ */
/* os planos de ataque que vêm prontos também: a chave deles é o slug */
const SEMENTES = ['positions', 'categories', 'techniques', 'attackPlans'];

export function sementeIntacta(tabela, o) {
  if (!SEMENTES.includes(tabela) || !o?.nome || !o.uid || o.arquivada) return false;
  if (tabela === 'attackPlans') {
    if (!o.pronto || o.favorito || !o.slug || (o.updatedAt || 0) - (o.criadoEm || 0) > 5000) return false;
    return o.uid === uidEstavel(chaveNome(tabela, o.slug));
  }
  if ((o.updatedAt || 0) - (o.criadoEm || 0) > 5000) return false;
  if (tabela === 'techniques' && ((o.status || 'nao_iniciada') !== 'nao_iniciada' || o.favorita || o.nivel || o.detalhes || o.video)) return false;
  if (o.uid === uidEstavel(chaveNome(tabela, o.nome))) return true;
  /* técnica que mudou de nome: o uid continua sendo o do nome antigo */
  return tabela === 'techniques' && Object.entries(RENOMEAR)
    .some(([antigo, novo]) => novo === o.nome && o.uid === uidEstavel(chaveNome(tabela, antigo)));
}

let timer = null;
function agendar(ms = 1200) {
  clearTimeout(timer);
  timer = setTimeout(() => sincronizar().catch(() => {}), ms);
}

/* um tropeço da internet não é problema: tenta de novo logo, e a bolinha só
   fica vermelha quando falha duas vezes seguidas */
let falhasSeguidas = 0;
export const esperaDoCiclo = (n) => Math.min(15000 * 2 ** Math.max(0, n - 1), 5 * 60 * 1000);

/* ---------- ciclo completo ---------- */
/* uma por vez: duas juntas baixam o mesmo registro e criam ele em dobro.
   A forçada espera a que está rodando; a comum desiste. */
let emCurso = null;
export async function sincronizar({ forcar = false } = {}) {
  if (emCurso && !forcar) return { ok: false, motivo: 'ja_rodando' };
  const minha = (emCurso || Promise.resolve()).catch(() => {}).then(umCiclo);
  emCurso = minha;
  try { return await minha; } finally { if (emCurso === minha) emCurso = null; }
}

/* ============================================================
   DE QUEM É ESTE APARELHO

   Entrou uma conta diferente da última: o aparelho esvazia antes de
   qualquer envio. Antes, a conta nova via os treinos e o nome da
   anterior e levava os pontos dela pra liga. O que a anterior ainda não
   tinha mandado fica guardado e volta pra fila quando ela entrar.
   Quem usava sem conta e criou uma continua com o que registrou.
   Devolve true se trocou; a página recarrega, porque a tela ainda
   mostra a conta anterior.
   ============================================================ */
const FICAM_NA_TROCA = [...DO_APARELHO, 'codigo_ativacao', 'viu_login'];
let donoDestaAba = null;
export async function conferirDono(userId) {
  /* roda a cada ciclo: mesma conta não trava o banco inteiro pra conferir */
  const esvaziou = (await db.meta.get('dono'))?.value !== userId && await db.transaction('rw', [...TABELAS_DA_DESCIDA, 'outbox'], async (tx) => {
    tx.semFila = true;
    const dono = (await db.meta.get('dono'))?.value;
    if (dono === userId) return false;
    await db.meta.put({ key: 'dono', value: userId });
    if (!dono) return false;
    const guardadas = (await db.meta.get('fila_guardada'))?.value || {};
    const { finais } = await prontosPraSubir([...await db.outbox.orderBy('id').toArray(), ...foraDaFila.splice(0)]);
    if (finais.length) guardadas[dono] = [...(guardadas[dono] || []), ...finais.map(({ id, proximaEm, ...i }) => ({ ...i, pronto: 1 }))];
    const daConta = guardadas[userId] || [];
    delete guardadas[userId];
    for (const t of [...TABELAS_SYNC, 'outbox']) await db[t].clear();
    await db.meta.where('key').noneOf(FICAM_NA_TROCA).delete();
    await db.meta.put({ key: 'fila_guardada', value: guardadas });
    if (daConta.length) await db.outbox.bulkAdd(daConta);
    return true;
  });
  /* a outra aba pode ter esvaziado, e esta ainda mostrar a conta anterior */
  const trocou = esvaziou || (!!donoDestaAba && donoDestaAba !== userId);
  donoDestaAba = userId;
  if (trocou && typeof location !== 'undefined') {
    try { sessionStorage.removeItem('treino:rascunho'); } catch { /* sem armazenamento, não há rascunho */ }
    location.reload();
  }
  return trocou;
}

async function umCiclo() {
  if (!supabaseConfigurado) return { ok: false, motivo: 'nao_configurado' };
  if (!navigator.onLine) return { ok: false, motivo: 'offline' };

  const sess = await sessaoAtual();
  if (!sess) return { ok: false, motivo: 'sem_login' };
  if (await conferirDono(sess.user.id)) return { ok: false, motivo: 'trocou_conta' };

  emitir({ rodando: true, ligado: true, ...(falhasSeguidas > 1 ? {} : { erro: null }) });
  try {
    for (const item of foraDaFila.splice(0)) await porNaFila(item);
    /* sobe em lotes até a fila esvaziar: antes subia 400 e esperava o
       próximo ciclo, e a fila de quem reenviava tudo ficava horas em "pendentes" */
    for (let lote = 0; lote < 50; lote++) {
      if (!(await subirFila(sess.user.id)).subiram) break;
    }
    await baixar(sess.user.id);
    /* falhou: o aparelho fica como estava e tenta no próximo ciclo */
    try {
      if (await repararUmaVez()) await subirFila(sess.user.id);
    } catch (e) {
      console.warn('[reparo S4] fica pro próximo ciclo', e);
    }
    /* T5: técnica com identidade, uma vez por aparelho, tudo ou nada.
       Falhou: o aparelho fica como estava e tenta no próximo ciclo; o
       sync não para por causa dela. (import dinâmico: ela usa itemDaFila daqui) */
    try {
      const { aplicarIdentidadeUmaVez } = await import('./passada-identidade');
      const r = await aplicarIdentidadeUmaVez();
      if (r.naFila) await subirFila(sess.user.id);
    } catch (e) {
      console.warn('[passada de identidade] fica pro próximo ciclo', e);
    }
    const agora = Date.now();
    await db.meta.put({ key: 'ultimo_sync', value: agora });
    /* registro recusado continua na fila: o ciclo terminou, mas não está
       tudo na nuvem enquanto houver pendente */
    const falhas = await db.outbox.filter((i) => !!i.erro).count();
    if (bibliotecaDesceu) { bibliotecaDesceu = false; await limparDuplicados().catch(() => {}); }
    falhasSeguidas = 0;
    emitir({ rodando: false, ultimo: agora, falhas, erro: null });
    const pendentes = await contarPendentes();
    return { ok: true, pendentes, falhas };
  } catch (e) {
    falhasSeguidas++;
    emitir({ rodando: false, erro: falhasSeguidas > 1 ? String(e?.message || e) : null });
    /* o motivo vai pro monitoramento uma vez, sem dado da pessoa */
    if (falhasSeguidas === 2) {
      import('./monitor').then((m) => m.registrarErro(e instanceof Error ? e : new Error(`sync: ${e?.code || ''} ${e?.message || e}`), { tipo: 'sync' })).catch(() => {});
    }
    agendar(esperaDoCiclo(falhasSeguidas));
    return { ok: false, motivo: 'erro', erro: e };
  }
}

/* ============================================================
   SUBIR (outbox -> nuvem), SEM TRAVAR A FILA

   Antes, um registro recusado derrubava o lote de 100 inteiro, nada
   saía da fila e a mesma recusa se repetia a cada ciclo: os treinos
   novos ficavam presos atrás dela pra sempre.

   Agora: o lote sobe junto; se for recusado, cada registro tenta
   sozinho. O que o banco aceitou sai da fila. O recusado fica, com
   o motivo, quantas tentativas e quando tentar de novo (espera que
   dobra, até 6 horas). Nada é descartado.

   Erro que vale pra tudo (sem internet, sessão vencida, servidor
   fora do ar) não é do registro: para o ciclo na hora, sem tentar
   um por um, e a fila fica como estava.
   ============================================================ */
export function erroGeral(error, status) {
  const st = Number(status ?? error?.status ?? 0);
  const code = String(error?.code || '');
  if (code === '42501' || /^2[23]/.test(code)) return false; // a regra de segurança ou o dado daquele registro
  if (!st || st === 401 || st === 408 || st === 429 || st >= 500) return true;
  return code.startsWith('PGRST');
}

const ESPERA_MAX = 6 * 60 * 60 * 1000;
export const esperaDaTentativa = (n) => Math.min(60 * 1000 * 2 ** Math.max(0, n - 1), ESPERA_MAX);

/* vence a edição mais nova, não a última a chegar: a linha que a nuvem tem
   mais nova não sobe, e a descida traz a dela. A hora da edição vai nos
   dados; a da linha é a da subida, e serve de teto (relógio adiantado).
   shortcut: duas subidas no mesmo segundo ainda se cruzam entre a consulta
   e a gravação; fechar isso pede um gatilho no banco. */
async function enviarAoSupabase(linhas) {
  const r = await supabase.from('registros').select('id, updated_at, editado:dados->updatedAt').in('id', linhas.map((l) => l.id));
  if (r.error) return r;
  const naNuvem = new Map(r.data.map((l) => [l.id, Math.min(Number(l.editado) || Infinity, Date.parse(l.updated_at))]));
  const vao = linhas.filter((l) => !(naNuvem.get(l.id) > Date.parse(l.updated_at)));
  return vao.length ? supabase.from('registros').upsert(vao, { onConflict: 'id' }) : r;
}

/* só a última versão de cada uid importa; as anteriores saem junto com
   ela. intactas: o que sai da fila sem subir. */
async function prontosPraSubir(itens) {
  const ultima = new Map();
  const intactas = [];
  for (const i of itens) {
    if (i.op === 'upsert' && sementeIntacta(i.tabela, i.dados)) { intactas.push(i.id); continue; }
    /* apagou uma cópia e o registro continua no aparelho: a nuvem não apaga */
    if (i.op === 'delete' && await db[i.tabela]?.where('uid').equals(i.uid).count()) { intactas.push(i.id); continue; }
    ultima.set(i.uid, i);
  }
  /* cada referência sobe com o id permanente (S3); vale também pro que
     já estava na fila antes desta versão. pronto: já foi traduzido, e os
     números dele são de um aparelho que esvaziou */
  const finais = [];
  for (const i of ultima.values()) {
    finais.push(i.op === 'upsert' && i.dados && !i.pronto ? { ...i, dados: await comReferencias(i.tabela, i.dados) } : i);
  }
  return { finais, intactas };
}

/* ============================================================
   O PONTO QUE A LIGA JÁ GUARDOU NÃO SOBE DE NOVO

   A liga tem a cópia dela de cada ponto (public.pontos), e o aparelho
   novo pega de lá (restaurarPontos). Guardar também em registros custava
   cerca de 23% do banco por aluno. Só fica de fora daqui o ponto que o
   servidor confirma ter igual, com o mesmo valor. O que a liga recusou
   (velho, acima do teto) ou não respondeu sobe como qualquer registro.
   shortcut: a consulta traz até 1000 pontos; o que passar disso sobe também.
   ============================================================ */
async function jaNaLiga(itens) {
  const pontos = itens.filter((i) => i.tabela === 'pontos' && i.op === 'upsert' && i.dados?.refId && i.dados.semana);
  if (!supabase || !pontos.length) return [];
  const { subirPraLiga } = await import('./liga');
  await subirPraLiga().catch(() => {});
  const { data, error } = await supabase.from('pontos').select('evento, xp, ref_id, data')
    .in('semana', [...new Set(pontos.map((i) => i.dados.semana))]);
  if (error || !data) return [];
  const chave = (p, ref) => `${p.evento}|${p.xp}|${p.data}|${ref}`;
  const tem = new Set(data.map((p) => chave(p, p.ref_id)));
  /* na liga, o ponto de treino leva o id permanente no lugar do número */
  const refDe = ({ refId, refs }) => (refs?.refId ? String(refId).replace(PONTO, (_, tipo, n, resto) => `${tipo}:${refs.refId}${resto}`) : refId);
  return pontos.filter((i) => tem.has(chave(i.dados, refDe(i.dados))));
}

export async function subirFila(userId, enviar = enviarAoSupabase, agora = Date.now()) {
  const itens = await db.outbox.orderBy('criadoEm').filter((i) => !(i.proximaEm > agora)).limit(400).toArray();
  if (!itens.length) return { subiram: 0, falharam: 0 };

  const { finais: prontos, intactas } = await prontosPraSubir(itens);
  if (intactas.length) await db.outbox.bulkDelete(intactas);
  /* sai a versão que subiu e todas as anteriores do mesmo registro,
     inclusive uma recusada antes que ainda esperava a vez: senão ela
     subiria depois por cima da mais nova */
  const ateEsta = (i, inclusive = true) => db.outbox.where('uid').equals(i.uid)
    .filter((x) => (inclusive ? x.id <= i.id : x.id < i.id)); // o id da fila só cresce
  const tirar = async (lista) => { for (const i of lista) await ateEsta(i).delete(); };

  const naLiga = await jaNaLiga(prontos);
  await tirar(naLiga);
  const finais = prontos.filter((i) => !naLiga.includes(i));

  let subiram = intactas.length + naLiga.length;
  let falharam = 0;
  for (let k = 0; k < finais.length; k += 100) {
    const parte = finais.slice(k, k + 100);
    const r = await enviar(paraRegistros(parte, userId));
    if (!r.error) { await tirar(parte); subiram += parte.length; continue; }
    if (erroGeral(r.error, r.status)) throw r.error;
    for (const item of parte) {
      const s = await enviar(paraRegistros([item], userId));
      if (!s.error) { await tirar([item]); subiram++; continue; }
      if (erroGeral(s.error, s.status)) throw s.error;
      const tentativas = (item.tentativas || 0) + 1;
      /* as versões velhas saem: a última leva o registro inteiro */
      await ateEsta(item, false).delete();
      await db.outbox.update(item.id, {
        tentativas,
        erro: `${s.error.code || s.status || ''} ${s.error.message || ''}`.trim(),
        proximaEm: agora + esperaDaTentativa(tentativas),
      });
      falharam++;
    }
  }
  await contarPendentes();
  return { subiram, falharam };
}

/* ============================================================
   REFERÊNCIA PELO ID PERMANENTE, NÃO PELO NÚMERO DO APARELHO

   No aparelho, um registro aponta pra outro pelo número local do
   Dexie (rola → treino nº 3). Esse número é de cada aparelho: o
   outro celular numera na ordem em que os registros chegam, e o
   nº 3 de lá é outro treino. Prova: rola ligado no treino errado
   depois de trocar de celular (06/11/2026).

   Na fronteira do sync, o número vira id permanente e volta a ser
   número no outro lado:
   - ao subir, o registro leva `refs` com o uid de cada registro
     apontado (categoria e posição da biblioteca vão pelo slug, que
     não muda com a ordem da lista nem com nome novo);
   - ao descer, cada ref vira o número local daquele aparelho. O que
     aponta pra um registro que ainda não chegou fica pendente e liga
     quando ele chegar. Nunca fica com o número de outro aparelho.
   Registro antigo, sem `refs`, desce como sempre desceu (o reparo
   do que já está nos aparelhos é outra etapa).
   ============================================================ */
const REFS = {
  rolls: { sessionId: 'sessions', partnerId: 'partners' },
  sessions: { academiaId: 'academies', professorId: 'professors', 'focoTecnicas.*.tecnicaId': 'techniques' },
  professors: { academiaId: 'academies' },
  partners: { academiaId: 'academies' },
  gradings: { academiaId: 'academies', professorId: 'professors' },
  techniques: { categoriaId: 'categories', origemId: 'positions', destinoId: 'positions' },
  reviews: { techniqueId: 'techniques' },
  gameplans: { posicaoId: 'positions' },
  settings: {
    academiaPadraoId: 'academies', professorPadraoId: 'professors',
    'padroesTreino.*.academiaId': 'academies', 'padroesTreino.*.professorId': 'professors', // o "usar sempre" de cada tipo
  },
  /* o ponto guarda o treino num texto: "treino:12", "rola:12:0" */
  pontos: { refId: 'sessions' },
};
const PONTO = /^(treino|competicao|rola):(\d+|pendente)(.*)$/;
const COM_SLUG = new Set(['categories', 'positions']);

/* os campos de referência que o registro tem: [chave, tabela apontada, número local] */
function camposDeRef(tabela, dados) {
  const out = [];
  for (const [campo, alvo] of Object.entries(REFS[tabela] || {})) {
    if (campo.includes('.*.')) {
      const [lista, sub] = campo.split('.*.');
      /* lista (0, 1...) ou objeto (gi, nogi...) */
      Object.entries(dados[lista] || {}).forEach(([i, x]) => out.push([`${lista}.${i}.${sub}`, alvo, x?.[sub]]));
    } else if (tabela === 'pontos') {
      const m = String(dados.refId || '').match(PONTO);
      if (m) out.push(['refId', alvo, Number(m[2])]);
    } else out.push([campo, alvo, dados[campo]]);
  }
  return out.filter(([, , n]) => Number.isInteger(n) && n > 0);
}

function gravarCampo(tabela, dados, chave, numero) {
  if (tabela === 'pontos' && chave === 'refId') {
    const m = String(dados.refId || '').match(PONTO);
    if (m) dados.refId = `${m[1]}:${numero ?? 'pendente'}${m[3]}`;
    return;
  }
  const partes = chave.split('.');
  if (partes.length === 3) {
    const lista = Array.isArray(dados[partes[0]]) ? [...dados[partes[0]]] : { ...dados[partes[0]] };
    lista[partes[1]] = { ...lista[partes[1]], [partes[2]]: numero };
    dados[partes[0]] = lista;
  } else dados[chave] = numero;
}

const chaveDoRegistro = (alvo, r) => (COM_SLUG.has(alvo) && r.slug ? `slug:${r.slug}` : r.uid);
async function numeroLocal(alvo, chave) {
  if (!db[alvo] || !chave) return null;
  const r = chave.startsWith('slug:')
    ? await db[alvo].filter((x) => x.slug === chave.slice(5)).first()
    : await db[alvo].where('uid').equals(chave).first();
  return r?.id ?? null;
}

/* subida: o registro com os ids permanentes do que ele aponta */
export async function comReferencias(tabela, dados) {
  if (!dados || !REFS[tabela]) return dados;
  const refs = {};
  for (const [chave, alvo, numero] of camposDeRef(tabela, dados)) {
    const r = await db[alvo]?.get(numero);
    const k = r && chaveDoRegistro(alvo, r);
    if (k) refs[chave] = k;
  }
  const { refs: _velhas, ...resto } = dados;
  return Object.keys(refs).length ? { ...resto, refs } : resto;
}

/* descida: os ids permanentes viram os números deste aparelho */
export async function traduzirReferencias(tabela, dados) {
  if (!dados?.refs) return { dados, pendentes: [] };
  const { refs, ...novo } = dados;
  const pendentes = [];
  for (const [chave, ref] of Object.entries(refs)) {
    const alvo = REFS[tabela]?.[chave] || REFS[tabela]?.[chave.replace(/\.[^.]+\./, '.*.')];
    if (!alvo) continue;
    const numero = await numeroLocal(alvo, ref);
    gravarCampo(tabela, novo, chave, numero);
    if (numero == null) pendentes.push({ chave, ref, alvo });
  }
  return { dados: novo, pendentes };
}

const CHAVE_PENDENTES = 'refs_pendentes';
async function guardarPendentes(tabela, uid, lista) {
  if (!lista.length) return;
  const atual = (await db.meta.get(CHAVE_PENDENTES))?.value || [];
  const fora = new Set(lista.map((p) => `${tabela}|${uid}|${p.chave}`));
  const novos = lista.map((p) => ({ tabela, uid, ...p }));
  await db.meta.put({ key: CHAVE_PENDENTES, value: [...atual.filter((p) => !fora.has(`${p.tabela}|${p.uid}|${p.chave}`)), ...novos] });
}

/* liga o que estava esperando o registro apontado chegar */
export async function resolverPendentes() {
  const lista = (await db.meta.get(CHAVE_PENDENTES))?.value || [];
  if (!lista.length) return 0;
  const ficam = [];
  let ligados = 0;
  for (const p of lista) {
    const numero = await numeroLocal(p.alvo, p.ref);
    if (numero == null) { ficam.push(p); continue; }
    if (p.tabela === TABELA_AJUSTES) {
      const s = (await db.meta.get('settings'))?.value;
      if (s) { gravarCampo(p.tabela, s, p.chave, numero); await db.meta.put({ key: 'settings', value: s }); }
    } else {
      const r = await db[p.tabela]?.where('uid').equals(p.uid).first();
      if (!r) continue; // o registro saiu: a pendência sai junto
      const copia = { ...r };
      gravarCampo(p.tabela, copia, p.chave, numero);
      const topo = p.chave.split('.')[0];
      /* __local: é tradução, não edição; não volta pra fila */
      await db[p.tabela].update(r.id, { [topo]: copia[topo], __local: Math.random() });
    }
    ligados++;
  }
  await db.meta.put({ key: CHAVE_PENDENTES, value: ficam });
  return ligados;
}

/* ============================================================
   CADA CONTA COM A SUA CÓPIA DA BIBLIOTECA NA NUVEM

   Posição, categoria, técnica e plano pronto nascem com o mesmo uid
   em todo aparelho e em toda conta. O id da linha na nuvem era esse
   uid, e o id é único no banco inteiro: quando o atleta B marcava
   uma técnica que o atleta A já tinha marcado, a regra de segurança
   recusava (a linha era do A). Prova: SQL 53, 06/11/2026.

   Agora, nessas quatro tabelas, o id da linha é derivado da conta e
   do uid; o uid de verdade vai dentro dos dados e é ele que a
   descida usa. A regra de segurança não muda. As linhas antigas
   continuam valendo (são do próprio atleta e nada dessas tabelas é
   apagado, só arquivado): vence a versão mais nova, como sempre.
   ============================================================ */
const POR_CONTA = new Set(['positions', 'categories', 'techniques', 'attackPlans']);
export const idNaNuvem = (tabela, uid, userId) =>
  (tabela === TABELA_AJUSTES ? userId : POR_CONTA.has(tabela) ? uidEstavel(`registros:${userId}:${uid}`) : uid);

/* os itens da fila no formato da tabela registros. As configurações
   usam o id da conta como id do registro: um por pessoa. */
export function paraRegistros(itens, userId) {
  const idDe = (i) => idNaNuvem(i.tabela, i.uid, userId);
  const upserts = itens
    .filter((i) => i.op === 'upsert' && i.dados)
    .map((i) => ({
      id: idDe(i),
      user_id: userId,
      tabela: i.tabela,
      dados: limpar(i.dados),
      updated_at: new Date(i.updatedAt || Date.now()).toISOString(),
      deleted_at: null,
    }));
  const deletes = itens
    .filter((i) => i.op === 'delete')
    .map((i) => ({
      id: idDe(i),
      user_id: userId,
      tabela: i.tabela,
      dados: { uid: i.uid, updatedAt: i.updatedAt },
      updated_at: new Date(i.updatedAt || Date.now()).toISOString(),
      deleted_at: new Date().toISOString(),
    }));
  return [...upserts, ...deletes];
}

/* ---------- BAIXAR (nuvem -> local) ---------- */
/* Duas passadas. A linha nova guarda em updated_at a hora do aparelho, e o
   que foi feito sem internet entrava com hora mais velha que o cursor dos
   outros: nunca descia. created_at é a hora do servidor e pega essas. */
const CURSORES = ['updated_at', 'created_at'];
/* o que o limparDuplicados olha: sem nada disso na descida, não há o que limpar */
const PODE_DUPLICAR = new Set(['positions', 'categories', 'techniques', 'attackPlans', 'gymPrograms', 'breathProtocols', 'exercises']);
let bibliotecaDesceu = false;
async function baixar(userId) {
  for (const coluna of CURSORES) await baixarPor(coluna, userId);
}

async function baixarPor(coluna, userId) {
  const key = `sync_cursor_${coluna}`;
  const cursor = (await db.meta.get(key))?.value || '1970-01-01T00:00:00.000Z';
  let ultima = null;
  for (;;) {
    const busca = supabase.from('registros').select('*').eq('user_id', userId);
    /* a página seguinte continua do último id: um lote inteiro sobe com a
       mesma hora, e cortar só pela hora pulava o resto dele */
    const { data, error } = await (ultima
      ? busca.or(`${coluna}.gt."${ultima[coluna]}",and(${coluna}.eq."${ultima[coluna]}",id.gt.${ultima.id})`)
      : busca.gt(coluna, cursor))
      .order(coluna, { ascending: true })
      .order('id', { ascending: true })
      .limit(500);
    if (error) throw error;
    if (!data?.length) break;
    /* aos poucos: cada parte trava o banco, e o treino que a pessoa está
       salvando entra entre uma e outra. O cursor só anda no fim. */
    for (let i = 0; i < data.length; i += 100) await aplicarLocal(data.slice(i, i + 100));
    if (data.some((l) => PODE_DUPLICAR.has(l.tabela))) bibliotecaDesceu = true;
    ultima = data[data.length - 1];
    if (data.length < 500) break;
  }
  if (!ultima) return;
  /* hora no futuro (aparelho com relógio adiantado) esconderia tudo que vem depois */
  const agora = new Date();
  await db.meta.put({ key, value: Date.parse(ultima[coluna]) > agora ? agora.toISOString() : ultima[coluna] });
}

/* Tudo numa transação: duas abas procuravam o mesmo registro, nenhuma
   achava e as duas criavam. semFila: apagar porque a nuvem mandou não volta pra ela. */
const TABELAS_DA_DESCIDA = [...TABELAS_SYNC, 'meta'];
export async function aplicarLocal(linhas) {
  const ajustes = await db.transaction('rw', TABELAS_DA_DESCIDA, async (tx) => { // async: sem isso o Dexie fecha a transação no meio
    tx.semFila = true;
    return aplicarLinhas(linhas);
  });
  if (ajustes && typeof window !== 'undefined' && window.dispatchEvent) {
    window.dispatchEvent(new CustomEvent('ajustes-da-nuvem', { detail: ajustes }));
  }
}

async function aplicarLinhas(linhas) {
  let ajustes = null;
  for (const linha of linhas) {
    const tabela = linha.tabela;
    if (tabela === TABELA_AJUSTES) { ajustes = (await aplicarAjustes(linha)) || ajustes; continue; }
    if (!TABELAS_SYNC.includes(tabela) || !db[tabela]) continue;

    /* o uid do registro: o que veio nos dados (a linha da biblioteca tem
       id por conta); linha antiga sem ele usa o id */
    const uid = linha.dados?.uid || linha.id;
    const existente = await db[tabela].where('uid').equals(uid).first();

    if (linha.deleted_at) {
      await db[tabela].where('uid').equals(uid).delete();
      continue;
    }

    const remotoEm = new Date(linha.updated_at).getTime();
    /* local é mais novo: fica. Menos a biblioteca intocada, que o celular
       novo cria na instalação com a hora de agora: ela não é dado do
       atleta e nunca ganha do progresso que veio da nuvem */
    if (existente && (existente.updatedAt || 0) >= remotoEm && !sementeIntacta(tabela, existente)) continue;

    /* __local: grava sem voltar pra fila de envio (db.js). Sem isso,
       o que descia voltava a subir, e o ciclo não parava. */
    const { dados, pendentes } = await traduzirReferencias(tabela, linha.dados);
    /* o mesmo ponto já veio da liga, com outra identificação */
    if (tabela === 'pontos' && !existente && dados?.refId && !pendentes.length
      && await db.pontos.where('refId').equals(dados.refId).filter((p) => p.evento === dados.evento).count()) continue;
    const registro = { ...dados, uid, updatedAt: remotoEm, sincronizado: 1, __local: Math.random() };
    if (existente) {
      await db[tabela].update(existente.id, registro);
    } else {
      delete registro.id;
      await db[tabela].add(registro);
    }
    await guardarPendentes(tabela, uid, pendentes);
  }
  /* o rola que chegou antes do treino liga agora */
  await resolverPendentes();
  return ajustes;
}

/* ============================================================
   CÓPIAS DO MESMO REGISTRO

   Duas sincronizações juntas criavam o mesmo registro mais de uma vez,
   com o mesmo uid. Aqui elas viram uma só: fica o número mais antigo, com
   o conteúdo da edição mais nova, e o que apontava pras outras passa a
   apontar pra ela. Só no aparelho: na nuvem sempre foi uma linha.
   Roda na abertura, antes da limpeza de treinos repetidos.
   ============================================================ */
export async function juntarCopias() {
  return db.transaction('rw', TABELAS_DA_DESCIDA, async (tx) => {
    tx.semFila = true;
    const trocas = {};
    let n = 0;
    for (const tabela of TABELAS_SYNC) {
      const uids = await db[tabela].orderBy('uid').keys();
      for (const uid of new Set(uids.filter((u, i) => u === uids[i - 1]))) {
        const [fica, ...saem] = await db[tabela].where('uid').equals(uid).sortBy('id');
        const { id: _id, ...nova } = [fica, ...saem].reduce((a, b) => ((b.updatedAt || 0) > (a.updatedAt || 0) ? b : a));
        await db[tabela].bulkDelete(saem.map((r) => r.id));
        await db[tabela].update(fica.id, { ...nova, __local: Math.random() });
        for (const r of saem) (trocas[tabela] ||= new Map()).set(r.id, fica.id);
        n += saem.length;
      }
    }
    if (!n) return 0;
    const religar = (tabela, r) => {
      const patch = {};
      const copia = { ...r };
      for (const [chave, alvo, numero] of camposDeRef(tabela, r)) {
        const novo = trocas[alvo]?.get(numero);
        if (!novo) continue;
        gravarCampo(tabela, copia, chave, novo);
        const topo = chave.split('.')[0];
        patch[topo] = copia[topo];
      }
      return Object.keys(patch).length ? patch : null;
    };
    for (const tabela of Object.keys(REFS)) {
      if (tabela === TABELA_AJUSTES) continue;
      for (const r of await db[tabela].toArray()) {
        const patch = religar(tabela, r);
        if (patch) await db[tabela].update(r.id, { ...patch, __local: Math.random() });
      }
    }
    const s = (await db.meta.get('settings'))?.value;
    const patch = s && religar(TABELA_AJUSTES, s);
    if (patch) await db.meta.put({ key: 'settings', value: { ...s, ...patch } });
    return n;
  });
}

/* as configurações que vieram da nuvem: valem se forem mais novas que as
   do aparelho, e a tela é avisada pra recarregar (num celular novo, isso
   tira a pessoa do primeiro acesso) */
async function aplicarAjustes(linha) {
  if (linha.deleted_at) return null;
  const local = (await db.meta.get('settings'))?.value || {};
  const remotoEm = new Date(linha.updated_at).getTime();
  /* aparelho virgem (ainda no primeiro acesso) aceita a nuvem mesmo com
     hora mais nova: ele só aceitou os termos, não configurou nada */
  const virgem = !local.onboardingFeito && linha.dados?.onboardingFeito;
  if (!virgem && (local.updatedAt || 0) >= remotoEm) return null;
  const { dados, pendentes } = await traduzirReferencias(TABELA_AJUSTES, linha.dados);
  const novo = { ...local, ...dados, aceite: local.aceite || linha.dados?.aceite, updatedAt: Math.max(remotoEm, local.updatedAt || 0) };
  await db.meta.put({ key: 'settings', value: novo });
  await guardarPendentes(TABELA_AJUSTES, TABELA_AJUSTES, pendentes);
  return novo;
}

function limpar(obj) {
  const { id, sincronizado, __local, ...resto } = obj || {};
  return resto;
}

/* ---------- primeira migração: carimba tudo que já existe ---------- */
export async function migrarParaNuvem(tabelas = TABELAS_SYNC) {
  let total = 0;
  for (const tabela of tabelas) {
    if (!db[tabela]) continue;
    const linhas = await db[tabela].toArray();
    for (const l of linhas) {
      if (sementeIntacta(tabela, l)) continue;
      const uid = l.uid || crypto.randomUUID();
      const updatedAt = l.updatedAt || l.criadoEm || Date.now();
      if (!l.uid || !l.updatedAt) await db[tabela].update(l.id, { uid, updatedAt });
      await enfileirar(tabela, 'upsert', { ...l, uid, updatedAt });
      total++;
    }
  }
  await sincronizar({ forcar: true });
  return total;
}

/* ============================================================
   SUBIR TUDO, TABELA POR TABELA

   A primeira subida corria uma vez por aparelho. Tabela que entrava
   no sync depois (pontos, em 14/09) nunca subia o que já existia,
   e quem reinstalava perdia. Agora o aparelho guarda quais tabelas
   já subiu inteiras e sobe as que faltam. Quem já tinha subido
   antes disto sobe tudo uma vez: é idempotente, o uid não duplica.
   ============================================================ */
export async function garantirNuvem() {
  /* as configurações de quem já usava o app sobem uma vez. Sem data de
     mudança, entram como mais antigas que qualquer outro aparelho, pra
     não passar por cima de configuração que já esteja na nuvem. */
  if (!(await db.meta.get('nuvem_ajustes'))?.value) {
    const s = (await db.meta.get('settings'))?.value;
    if (s) await enfileirarAjustes({ ...s, updatedAt: s.updatedAt || 1 });
    await db.meta.put({ key: 'nuvem_ajustes', value: true });
  }
  const feitas = new Set((await db.meta.get('nuvem_tabelas'))?.value || []);
  const faltam = TABELAS_SYNC.filter((t) => !feitas.has(t));
  if (!faltam.length) return sincronizar({ forcar: true });
  await migrarParaNuvem(faltam);
  if (!foraDaFila.length) await db.meta.put({ key: 'nuvem_tabelas', value: TABELAS_SYNC });
}

/* ---------- S4: reparo das relações, uma vez por aparelho ----------
   Depois da primeira descida completa (com o que já está na nuvem).
   Só corrige com prova (reparo.js); o relatório fica em meta pra
   conferência. Devolve true se mudou algo, pra subir no mesmo ciclo. */
/* Tudo numa transação (07/11): os registros corrigidos, a fila e a marca
   entram juntos ou nada entra. Antes a fila ia por fora (hooks) e um app
   fechado entre gravar e enfileirar deixava a correção sem subir. */
export async function repararUmaVez({ comFila = supabaseConfigurado } = {}) {
  if ((await db.meta.get('reparo_s4'))?.value) return false; // já feito: não trava as tabelas a cada ciclo
  return db.transaction('rw', db.sessions, db.rolls, db.academies, db.professors, db.techniques,
    db.pontos, db.categories, db.positions, db.outbox, db.meta, async (tx) => {
      tx.semFila = true;
      if ((await db.meta.get('reparo_s4'))?.value) return false;
      const gravados = new Map();
      const r = await repararRelacoes({ simular: false, aoGravar: (tabela, id) => gravados.set(`${tabela}:${id}`, [tabela, id]) });
      const itens = [];
      if (comFila) {
        for (const [tabela, id] of gravados.values()) {
          const g = await db[tabela].get(id);
          if (g) itens.push(itemDaFila(tabela, 'upsert', g));
        }
      }
      if (itens.length) await db.outbox.bulkAdd(itens);
      await db.meta.put({ key: 'reparo_s4', value: { em: Date.now(), ...r } });
      return r.rolas.corrigidos + r.treinos.corrigidos + r.pontos.corrigidos > 0;
    });
}

/* ---------- limpar vínculo local (logout) ---------- */
export async function limparCursor() {
  await db.meta.bulkDelete(CURSORES.map((c) => `sync_cursor_${c}`));
  await db.outbox.clear();
  foraDaFila.length = 0;
  emitir({ ligado: false, pendentes: 0, ultimo: null });
}

/* ---------- start ---------- */
let iniciado = false;
export function iniciarSync() {
  if (!supabaseConfigurado || iniciado) return; // o aviso de login repete a cada volta pra aba
  iniciado = true;
  window.addEventListener('online', () => agendar(500));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') agendar(800);
  });
  setInterval(() => { if (navigator.onLine) sincronizar().catch(() => {}); }, 5 * 60 * 1000);
  agendar(2500);
}
