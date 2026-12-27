import { db } from '../db/db';
import { hoje, dataLocal } from './utils';
import { ajusteDe } from './ajustes';

/* ============================================================
   XP E RANKING

   Três camadas, porque jiu-jitsu não é Duolingo:

   LIGA      semanal, 30 pessoas parecidas, reseta. Dá o hábito.
   TEMPORADA mensal, sua divisão, reseta. Dá o troféu.
   JORNADA   perpétua, você contra você, nunca reseta. Dá o sentido.

   A liga sozinha não serviria: graduação leva anos, e um ranking
   que zera toda segunda não conversa com isso.
   ============================================================ */

export const EVENTOS = {
  /* nasce no servidor, no fechamento da semana (supabase/liga-divisoes.sql):
     o app só mostra, não dá nem envia */
  divisao: {
    id: 'divisao',
    nome: 'Subiu de divisão na liga',
    xp: 30,
    tetoDia: 1,
    doServidor: true,
    desc: 'Uma vez a cada subida. Soma no total, não na corrida da semana.',
  },
  treino: {
    id: 'treino',
    nome: 'Treino registrado com reflexão',
    xp: 20,
    tetoDia: 1,
    desc: 'O tatame é o núcleo. A reflexão é o que impede registro vazio.',
  },
  rola: {
    id: 'rola',
    nome: 'Rola com dados completos',
    xp: 12,
    /* registrar é livre, quantos quiser; ponto, só os 5 primeiros do
       dia, somando todas as modalidades. Drill não conta: sem
       resistência não é luta. */
    tetoDia: 5,
    desc: 'Parceiro e o que aconteceu no rola preenchidos. Os 5 primeiros do dia valem ponto.',
  },
  competicao: {
    id: 'competicao',
    nome: 'Competiu',
    xp: 30,
    tetoDia: 1,
    desc: 'Subir no tatame de campeonato. As suas lutas contam como rola.',
  },
  aula: {
    id: 'aula',
    nome: 'Aula assistida',
    xp: 15,
    tetoDia: 2,
    familia: 'estudo',
    desc: 'Aula completa vista até o fim, pela primeira vez ou revendo. É a que ensina de verdade, então é a que mais vale.',
  },
  revista: {
    id: 'revista',
    nome: 'Aula revista',
    xp: 5,
    tetoDia: 1,
    familia: 'estudo',
    /* antigo: rever agora conta como aula. Fica aqui só pro histórico da Liga ter nome */
    antigo: true,
    desc: 'Aula revista.',
  },
  revistaShort: {
    id: 'revistaShort',
    nome: 'Aula rápida revista',
    xp: 1,
    tetoDia: 3,
    familia: 'estudo',
    premium: true,
    antigo: true,
    desc: 'Aula rápida revista.',
  },
  short: {
    id: 'short',
    nome: 'Aula rápida vista',
    xp: 1,
    tetoDia: 6,
    familia: 'estudo',
    desc: 'Custa trinta segundos, então vale um ponto, vendo ou revendo.',
  },
  quizAcerto: {
    id: 'quizAcerto',
    nome: 'Acertou no quiz',
    xp: 10,
    tetoDia: 6,
    familia: 'estudo',
    desc: 'Recompensa entendimento, não chute.',
  },
  quizErro: {
    id: 'quizErro',
    nome: 'Errou e leu a explicação',
    xp: 3,
    tetoDia: 6,
    familia: 'estudo',
    desc: 'Errar e entender por que vale ponto. Medo de errar trava o aprendizado.',
  },
  revisao: {
    id: 'revisao',
    nome: 'Revisão no prazo',
    xp: 5,
    tetoDia: 12,
    antigo: true, // nada no app dá este ponto
    desc: 'Repetição espaçada.',
  },
  consistencia: {
    id: 'consistencia',
    nome: 'Ritmo mantido na semana',
    xp: 25,
    tetoDia: 1,
    desc: 'Treinou pelo menos o que você costuma treinar. Quem treina 2x compete de igual com quem treina 5x.',
  },
};

/* ============================================================
   O TETO DO SOFÁ

   Sem isto, dava pra liderar o ranking assistindo vídeo a
   semana inteira sem pisar no tatame. O estudo tem um limite
   semanal, menor que o mínimo pra subir de qualquer divisão
   (lib/liga, MINIMO_PRA_SUBIR), porque é o tatame que faz você
   melhorar. O número vem do painel, o mesmo que o servidor usa.
   ============================================================ */
export const tetoEstudoSemana = () => ajusteDe('teto_estudo_semana');

/* mais este ponto de estudo passaria do limite da semana? */
export async function estudoNoTeto(evento, data = hoje()) {
  const e = EVENTOS[evento];
  if (e?.familia !== 'estudo') return false;
  const daSemana = await db.pontos.where('semana').equals(semanaDe(data)).toArray();
  const jaEstudou = daSemana
    .filter((x) => EVENTOS[x.evento]?.familia === 'estudo')
    .reduce((a, x) => a + (x.xp || 0), 0);
  return jaEstudou + e.xp > tetoEstudoSemana();
}

/* ---------- chaves de período ---------- */
export function semanaDe(data = hoje()) {
  const d = new Date(data + 'T00:00:00');
  const dow = (d.getDay() + 6) % 7;
  const seg = new Date(d);
  seg.setDate(d.getDate() - dow);
  return dataLocal(seg);
}

export const mesDe = (data = hoje()) => data.slice(0, 7);
export const anoDe = (data = hoje()) => data.slice(0, 4);



/* ============================================================
   CONCEDER XP

   Nada aqui grava direto no ranking. Isto é o registro local,
   que depois sobe pro servidor, e é lá que o ponto vale.
   ============================================================ */
export async function darXp(evento, { refId = null, data = hoje(), detalhe = '' } = {}) {
  const e = EVENTOS[evento];
  if (!e) return null;

  /* evento que só vale pra quem paga. O servidor recusa do mesmo
     jeito, então dar o ponto aqui só mostraria um número na tela
     que some depois. Com a cobrança desligada no painel, vale
     pra todo mundo, igual ao resto do app. */
  if (e.premium) {
    const { ligada } = await import('./chaves');
    if (ligada('cobranca')) {
      const { acessoLocal } = await import('./plano');
      const a = await acessoLocal();
      if (!a?.premium) return null;
    }
  }

  /* conferir e gravar na mesma transação: dois toques juntos davam o ponto em dobro */
  const linha = await db.transaction('rw', db.pontos, async () => gravarPonto(evento, e, refId, data, detalhe));
  if (!linha) return null;
  /* o ponto vai pra liga sozinho, e o primeiro da semana já coloca
     a pessoa na corrida */
  import('./liga').then((m) => m.agendarSubida()).catch(() => {});
  return linha;
}

async function gravarPonto(evento, e, refId, data, detalhe) {
  /* não repete o mesmo evento pro mesmo item */
  if (refId) {
    const ja = await db.pontos.where('refId').equals(String(refId)).toArray();
    if (ja.some((x) => x.evento === evento)) return null;
  }

  /* teto diário: ninguém lidera maratonando short */
  const doDia = await db.pontos.where('data').equals(data).toArray();
  const usados = doDia.filter((x) => x.evento === evento).length;
  if (usados >= e.tetoDia) return null;

  /* teto semanal do estudo: vídeo não substitui tatame */
  if (await estudoNoTeto(evento, data)) return null;

  const linha = {
    evento,
    xp: e.xp,
    refId: refId ? String(refId) : null,
    detalhe,
    data,
    semana: semanaDe(data),
    mes: mesDe(data),
    ano: anoDe(data),
    criadoEm: Date.now(),
  };
  const id = await db.pontos.add(linha);
  return { ...linha, id };
}


/* ---------- o bônus de consistência ---------- */
/* data: a do treino. O de domingo registrado na segunda vale na semana dele */
export async function checarConsistencia(sessions, data = hoje()) {
  const sem = semanaDe(data);
  const desta = sessions.filter((s) => semanaDe(s.data) === sem).length;
  if (!desta) return null;

  /* a sua média das últimas 8 semanas, não um número fixo */
  const porSemana = {};
  for (const s of sessions) {
    const k = semanaDe(s.data);
    if (k === sem) continue;
    porSemana[k] = (porSemana[k] || 0) + 1;
  }
  /* pela data: a lista chega do treino mais novo pro mais antigo */
  const semanas = Object.keys(porSemana).filter((k) => k < sem).sort().slice(-8).map((k) => porSemana[k]);
  if (semanas.length < 2) return null;

  const media = semanas.reduce((a, b) => a + b, 0) / semanas.length;
  if (desta < Math.floor(media)) return null;

  return darXp('consistencia', { refId: `consistencia:${sem}`, data, detalhe: `${desta} treinos, média ${media.toFixed(1)}` });
}

/* ============================================================
   OS PONTOS DE UM TREINO

   Devolve o que entrou e o que faltou preencher, pra tela contar
   pra pessoa. Só fala do que falta quando o limite do dia ainda
   deixa ganhar.
   ============================================================ */
export async function premiarTreino({ s, id, rolas, sessions, competicao = false }) {
  const ganhos = [];
  const faltas = [];
  /* o ponto entra na data do treino, não na de hoje: o treino de
     segunda registrado na quarta conta na semana em que aconteceu
     (a liga só aceita enquanto aquela semana está aberta) */
  const data = s.data && s.data <= hoje() ? s.data : hoje();
  const livres = async (evento) => {
    const doDia = await db.pontos.where('data').equals(data).toArray();
    return EVENTOS[evento].tetoDia - doDia.filter((x) => x.evento === evento).length;
  };

  /* Reflexão escrita vale mais, porque é ela que transforma registro
     em aprendizado. */
  const temReflexao = String(s.nota || '').trim().length >= 15
    || rolas.some((r) => String(r.notas || '').trim().length >= 15);
  if (temReflexao) {
    const p = await darXp('treino', { refId: `treino:${id}`, data, detalhe: s.data });
    if (p) ganhos.push({ texto: 'Treino com anotação', xp: p.xp });
  } else if (await livres('treino') > 0) {
    faltas.push({ texto: 'Escreva uma frase sobre o treino', xp: EVENTOS.treino.xp });
  }

  /* competir vale um bônus, uma vez por dia */
  if (competicao) {
    const p = await darXp('competicao', { refId: `competicao:${id}`, data, detalhe: s.competicao?.evento || s.data });
    if (p) ganhos.push({ texto: 'Competiu', xp: p.xp });
  }

  /* drill não dá ponto de rola: sem resistência não é luta */
  const [um, varios] = competicao ? ['luta', 'lutas'] : ['rola', 'rolas'];
  const quantos = (n) => `${n} ${n === 1 ? um : varios}`;
  let completos = 0, xpRolas = 0, semParceiro = 0, semLance = 0;
  for (const [i, r] of (s.tipo === 'drill' ? [] : rolas.entries())) {
    const temLance = [r.ptsMeus, r.ptsDele, r.subsAplicadas, r.subsSofridas].some((l) => l?.length);
    /* na competição o adversário vem pelo nome, não pelo cadastro, e
       luta em branco é rascunho: não foi gravada, então não falta nada nela */
    if (!r.partnerId && !(competicao && String(r.adversario || '').trim())) {
      if (temLance || !competicao) semParceiro++;
      continue;
    }
    if (!temLance) { semLance++; continue; }
    const p = await darXp('rola', { refId: `rola:${id}:${i}`, data, detalhe: s.data });
    if (p) { completos++; xpRolas += p.xp; }
  }
  if (completos) ganhos.push({ texto: `${quantos(completos)} com dados completos`, xp: xpRolas });
  let vagas = Math.max(0, await livres('rola'));
  for (const [n, falta] of [[semParceiro, competicao ? 'sem adversário' : 'sem parceiro'], [semLance, 'sem ponto nem finalização']]) {
    const k = Math.min(n, vagas);
    if (!k) continue;
    vagas -= k;
    faltas.push({ texto: `${quantos(k)} ${falta}`, xp: k * EVENTOS.rola.xp });
  }

  const c = await checarConsistencia([...sessions.filter((x) => x.id !== id), { ...s, id, data }], data);
  if (c) ganhos.push({ texto: 'Ritmo mantido na semana', xp: c.xp });

  return { total: ganhos.reduce((a, g) => a + g.xp, 0), ganhos, faltas };
}
