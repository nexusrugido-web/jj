import { db } from '../db/db';
import { hoje, fmtDur } from './utils';
import { FAIXAS, faixaValidaNaIdade, proximaFaixa } from './faixas';

/* ============================================================
   MARCOS, o lugar do XP.
   Sem pontinho genérico. Só evento que significa alguma coisa
   de verdade: hora de tatame acumulada, técnica que virou
   dominada, primeira finalização, graduação.
   ============================================================ */

/* ---------- primeiras vezes ----------
   O faixa-branca quase não finaliza, mas raspa, passa e derruba
   bem antes disso. Cada primeira vez vira marco: a primeira de cada
   lance, a primeira num faixa acima da sua e, pra passagem, raspagem
   e finalização, a primeira em cada parceiro. Pela data do treino,
   drill fora. */
const PRIMEIRA = {
  queda: 'Primeira queda',
  passagem: 'Primeira passagem de guarda',
  raspagem: 'Primeira raspagem',
  montada: 'Primeira montada',
  costas: 'Primeira vez nas costas',
  joelho: 'Primeiro joelho na barriga',
  finalizacao: 'Primeira finalização',
};
/* em cada parceiro, só o que mais marca: passar, raspar, finalizar */
const NO_PARCEIRO = ['passagem', 'raspagem', 'finalizacao'];
const ORDEM_FAIXA = { branca: 0, azul: 1, roxa: 2, marrom: 3, preta: 4 };

export function primeirasVezes(rolls, partners, sessions, minhaFaixa = 'branca') {
  const dataDe = new Map(sessions.map((s) => [s.id, s.data || '']));
  const parceiro = new Map(partners.map((p) => [p.id, p]));
  const minha = ORDEM_FAIXA[minhaFaixa] ?? 0;
  const lutas = rolls
    .filter((r) => (r.contexto || 'rola') !== 'drill')
    .sort((a, b) => (dataDe.get(a.sessionId) || '').localeCompare(dataDe.get(b.sessionId) || ''));

  const lista = [];
  const visto = new Set();
  const marca = (chave, titulo, texto) => {
    if (visto.has(chave)) return;
    visto.add(chave);
    lista.push({ chave, titulo, texto, tipo: 'primeira', valor: 1 });
  };
  for (const r of lutas) {
    const lances = new Set([...(r.ptsMeus || []), ...((r.subsAplicadas || []).length ? ['finalizacao'] : [])]);
    const p = parceiro.get(r.partnerId);
    const faixa = p?.faixa || null;
    for (const id of lances) {
      if (!PRIMEIRA[id]) continue;
      /* a primeira finalização já tem o marco dela (primeira_finalizacao) */
      if (id !== 'finalizacao') marca(`primeira_${id}`, `${PRIMEIRA[id]} no rola`, 'Contra alguém resistindo de verdade. A primeira é a mais difícil.');
      if (faixa && (ORDEM_FAIXA[faixa] ?? 0) > minha) {
        marca(`primeira_${id}_faixa_${faixa}`, `${PRIMEIRA[id]} num faixa-${faixa}`, 'Fazer isso em quem sabe mais que você é sinal de jogo crescendo.');
      }
      if (p?.nome && NO_PARCEIRO.includes(id)) {
        marca(`primeira_${id}_parceiro_${p.id}`, `${PRIMEIRA[id]} em ${p.nome}`, 'Quem tomou vai lembrar. Você também.');
      }
    }
  }
  return lista;
}

export const MARCOS_HORAS = [10, 25, 50, 100, 200, 300, 500, 750, 1000];
export const MARCOS_ROLAS = [10, 50, 100, 250, 500, 1000];

export function definirMarcos({ matHoras, rolas, sessoes, dominadas, primeiraFinalizacao, streakRecorde, semanasRecorde = 0, pontos, primeiraRaspagemAcima, saldoPositivoPesado, taxaVitoria, rolasComPontos, recordeRolasDia = 0, recordeTatameDia = 0, primeiras = [] }) {
  const lista = [...primeiras];

  for (const h of MARCOS_HORAS) {
    if (matHoras >= h) lista.push({
      chave: `horas_${h}`,
      titulo: `${h} horas de tatame`,
      texto: h >= 500 ? 'Isso é tempo de faixa colorida. Poucos chegam aqui.' :
             h >= 100 ? 'Cem horas mudam o corpo e a leitura do rola.' :
             'Hora no tatame é o que separa quem evolui de quem só assiste.',
      tipo: 'horas', valor: h,
    });
  }
  for (const r of MARCOS_ROLAS) {
    if (rolas >= r) lista.push({
      chave: `rolas_${r}`,
      titulo: `${r} rolas registrados`,
      texto: 'Cada um desses foi você escolhendo ir treinar.',
      tipo: 'rolas', valor: r,
    });
  }
  if (sessoes >= 1) lista.push({ chave: 'primeiro_treino', titulo: 'Primeiro treino registrado', texto: 'Começou. O resto é consequência.', tipo: 'inicio', valor: 1 });
  if (primeiraFinalizacao) lista.push({ chave: 'primeira_finalizacao', titulo: 'Primeira finalização no rola', texto: `Contra resistência de verdade: ${primeiraFinalizacao}.`, tipo: 'tecnica', valor: 1 });
  for (const n of [1, 3, 5, 10, 20]) {
    if (dominadas >= n) lista.push({
      chave: `dominadas_${n}`,
      titulo: n === 1 ? 'Primeira técnica dominada' : `${n} técnicas dominadas`,
      texto: 'Dominada de verdade, o seu histórico de rola provou.',
      tipo: 'dominio', valor: n,
    });
  }
  for (const s of [7, 14, 30, 60, 100]) {
    if (streakRecorde >= s) lista.push({ chave: `streak_${s}`, titulo: `${s} dias seguidos`, texto: 'Consistência é a técnica mais difícil do jiu-jitsu.', tipo: 'streak', valor: s });
  }

  for (const n of [4, 8, 12, 26, 52]) {
    if (semanasRecorde >= n) lista.push({ chave: `ofensiva_semanal_${n}`, titulo: `${n} semanas de ofensiva`, texto: 'Semanas com treino no tatame. Pausas e escudos preservam sem somar semanas.', tipo: 'streak', valor: n, unidade: 'semanas' });
  }

  /* ---- o recorde do dia ----
     Um marco por recorde batido: 5 rolas num dia, depois 6, depois
     7... Dá motivo pra postar a cada dia bom, sem esperar o marco de
     meses. Abaixo do piso não conta: o primeiro treino de todo mundo
     seria "recorde". */
  if (recordeRolasDia >= 5) lista.push({
    chave: `recorde_rolas_dia_${recordeRolasDia}`,
    titulo: `${recordeRolasDia} rolas num dia`,
    texto: 'O máximo de rolas que você já fez num dia só.',
    tipo: 'recorde', valor: recordeRolasDia,
  });
  if (recordeTatameDia >= 180) lista.push({
    chave: `recorde_tatame_dia_${recordeTatameDia}`,
    titulo: `${fmtDur(recordeTatameDia)} de tatame num dia`,
    texto: 'O máximo de tempo que você já passou no tatame num dia só.',
    tipo: 'recorde', valor: recordeTatameDia,
  });

  /* ---- marcos de pontuação ---- */
  for (const p of [50, 100, 250, 500, 1000, 2500]) {
    if (pontos >= p) lista.push({
      chave: `pontos_${p}`,
      titulo: `${p} pontos conquistados`,
      texto: p >= 500 ? 'Isso é volume de competidor. Cada ponto foi uma posição que você tomou.' : 'Ponto é posição conquistada contra alguém resistindo.',
      tipo: 'pontos', valor: p,
    });
  }
  if (primeiraRaspagemAcima) lista.push({
    chave: 'raspagem_faixa_acima',
    titulo: 'Raspou uma faixa acima da sua',
    texto: 'Inverter alguém que sabe mais que você é das coisas mais difíceis do jiu-jitsu.',
    tipo: 'pontos', valor: 1,
  });
  if (saldoPositivoPesado) lista.push({
    chave: 'saldo_pesado',
    titulo: 'Saldo positivo contra mais pesado',
    texto: 'Alavanca vencendo massa. É exatamente pra isso que o jiu-jitsu existe.',
    tipo: 'pontos', valor: 1,
  });
  if (rolasComPontos >= 15) lista.push({
    chave: 'estilo_calculado',
    titulo: 'Seu estilo saiu dos seus treinos',
    texto: '15 rolas com pontos marcados. O Meu jogo agora mostra o estilo que aparece no tatame, não mais o do teste.',
    tipo: 'tecnica', valor: 15,
  });
  if (taxaVitoria >= 50 && rolasComPontos >= 20) lista.push({
    chave: 'taxa_50',
    titulo: 'Mais de 50% de vitória',
    texto: 'Em 20+ rolas registrados. O jogo virou pro seu lado.',
    tipo: 'pontos', valor: 50,
  });
  return lista;
}

/* registra os novos e devolve só os que acabaram de acontecer */
export function sincronizarMarcos(dados) {
  const alvo = definirMarcos(dados);
  /* ler e criar na mesma transação: duas chamadas juntas dobravam a conquista */
  return db.transaction('rw', db.milestones, async () => gravarMarcos(alvo));
}

async function gravarMarcos(alvo) {
  const existentes = await db.milestones.toArray();
  const jaTem = new Map(existentes.map((m) => [m.chave, m]));
  const novos = [];

  for (const m of alvo) {
    const velho = jaTem.get(m.chave);
    if (velho) {
      /* texto corrigido chega também em quem já tinha a conquista */
      if (velho.titulo !== m.titulo || velho.texto !== m.texto) await db.milestones.update(velho.id, { titulo: m.titulo, texto: m.texto });
      continue;
    }
    const registro = { ...m, data: hoje(), visto: 0, criadoEm: Date.now() };
    await db.milestones.add(registro);
    novos.push(registro);
  }
  return novos;
}

export const FAIXAS_ORDEM = ['branca', 'azul', 'roxa', 'marrom', 'preta'];

export function proximaGraduacao(faixa, graus, idade = null) {
  if (!faixaValidaNaIdade(faixa, idade)) return { tipo: 'revisar', label: 'Confirme sua faixa atual com o professor' };
  if (graus < 4) return { tipo: 'grau', label: `${graus + 1}º grau na faixa ${FAIXAS.find((f) => f.id === faixa)?.nome.toLowerCase() || faixa}` };
  if (faixa === 'preta') return { tipo: 'revisar', label: 'Confirme seu próximo grau com o professor' };
  const prox = proximaFaixa(faixa, idade);
  return prox !== faixa ? { tipo: 'faixa', label: `Faixa ${FAIXAS.find((f) => f.id === prox)?.nome.toLowerCase() || prox}` } : { tipo: 'revisar', label: 'Converse com seu professor sobre a próxima graduação' };
}
