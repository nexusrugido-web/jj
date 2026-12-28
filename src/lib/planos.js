import { ehFamilia, familiaDoGolpe } from './familias';
import { comTecUid, uidDoGolpe, nomesDoPlano, nomeDoUid } from './identidade';

/* ============================================================
   PLANOS DE ATAQUE

   Um mapa de decisões que vai da posição até o objetivo. Três coisas
   separadas:
   - a peça é o que VOCÊ faz: golpe ou finta;
   - o gatilho é o que ELE fez pra você escolher esse caminho (mora
     na peça que vem depois: a reação à finta, a defesa do golpe);
   - a via é a condição: o golpe abre "encaixou" e "defendeu"; a
     finta abre "reagiu" e "não reagiu" (troco a ameaça).
   Toda saída aceita vários caminhos (três defesas diferentes do
   mesmo armlock, cada uma com a sua continuação), menos o "não
   reagiu", que é um só. A posição aceita várias entradas (Finta A, B
   ou C como opções, não etapas). O primeiro caminho que continua
   (encaixou ou reagiu) segue no mesmo plano; cada desvio abre um
   plano com letra própria.
   ESCAPOU não é defesa. Defendeu: ele parou o golpe e você continua
   na posição que sustenta o ataque. Escapou: ele saiu do controle e a
   luta mudou de lugar. O escapou leva a uma peça própria, a situação
   (tipo 'situacao'): o nome é a posição onde a luta ficou e o gatilho
   é como ele escapou. Dela saem os caminhos "volto a atacar" (via
   'retoma'), que a pessoa monta, atrás do mesmo objetivo do plano.
   Situação sem caminho fecha ali: sem continuação inventada e sem
   aviso de ponta solta.
   CONVERGÊNCIA (R3): uma saída pode apontar pra uma peça que já está
   no mapa, em vez de abrir um cartão novo (três preparações levam ao
   mesmo armlock). Isso é uma ligação extra do plano, em "ligacoes":
   { id, de, via, gatilho, para }, de e para pelo id da peça. A ligação
   é o caminho: tem id próprio e o gatilho dela (o que ele fez NESSE
   caminho); a peça de destino continua uma só. No escapou, o destino é
   um lugar: uma situação que já existe ou a posição de onde o plano
   começa (para null), que é como a luta volta pra um ponto anterior.
   Nas outras saídas, o destino é uma ação (golpe ou finta). A árvore
   (pai e via) continua sendo o primeiro caminho que o mapa desenha e
   arruma; a ligação extra não entra na arrumação, vira um atalho com
   fio tracejado até a peça. Por isso voltar pra trás (ciclo) não trava
   nada: quem anda pela árvore nunca segue ligação extra. Ligação que
   perdeu uma ponta (a peça saiu) cai na leitura e vai pra "removidos"
   ao salvar.
   PREPARAÇÃO (R5): o que você monta antes do golpe (pegada,
   desequilíbrio, ajuste de pressão). Não é finta: ninguém é enganado,
   ela não busca reação, ela deixa o golpe possível. É peça própria
   (tipo 'preparacao'), texto do atleta como a finta (descricao), com o
   jeito dela em "prep" (PREPARACOES). Abre "montei" (via 'feita', segue
   no mesmo plano) e "ele não deixou" (via 'impediu': quebrou a pegada,
   afastou o quadril), que aceita vários caminhos, cada um com o que ele
   fez. Nunca tem uid de técnica nem entra no registro do rola.
   O objetivo (finalizar, uma posição ou um golpe) é obrigatório: o
   golpe que chega nele fecha o caminho com a bandeira.

   Guardado na mesma tabela dos 16 prontos (attackPlans): gatilho é
   o que ele fez pra chegar nesse passo, acao é o nome da técnica, e
   o passo diz de quem nasce (pai, índice de outro passo) e por onde
   (via). O índice é só arrumação interna e muda quando uma peça sai.

   IDENTIDADE: cada peça tem um id e a ligação que chega nela tem
   outro (lig). Arrastar, renomear, mudar o gatilho ou apagar outra
   peça não muda nenhum dos dois. A ligação ganha id novo quando muda
   de ponta (a peça foi arrastada pra outro lugar, entrou ou saiu uma
   finta no meio): é outro caminho, e o rola antigo tem que continuar
   dizendo o caminho de antes. O que sai do plano fica em "removidos"
   ({ pecas, ligacoes }), pro rola antigo ainda achar o nome.
   O rola guarda { uid, peca, caminho, encaixou }: a peça até onde
   chegou e a lista das ligações da posição até ela, como eram no dia.
   Plano guardado antes dos ids: a peça ganha "p" + a posição na lista
   guardada e a ligação "l" + a mesma posição, e isso vira o id
   dela na primeira vez que o plano é salvo.
   Passo sem pai é do formato antigo, que era uma fila.
   ============================================================ */

/* a letra é só o rótulo do plano: A a Z, depois AA, AB... sem teto */
export function letraDo(t) {
  let l = '';
  for (let n = t + 1; n > 0; n = Math.floor((n - 1) / 26)) l = String.fromCharCode(65 + ((n - 1) % 26)) + l;
  return l;
}
export const novoId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);
/* as saídas, na ordem do mapa (de cima pra baixo) */
export const VIAS = ['encaixou', 'reagiu', 'feita', 'retoma', 'naoReagiu', 'impediu', 'defendeu', 'escapou'];
export const continua = (via) => via === 'encaixou' || via === 'reagiu' || via === 'feita' || via === 'retoma';
const tipoDe = (x) => (x?.tipo === 'finta' || x?.tipo === 'situacao' || x?.tipo === 'preparacao' ? x.tipo : 'golpe');
/* peça que é texto do atleta (nunca técnica): finta e preparação */
export const ehTexto = (x) => tipoDe(x) === 'finta' || tipoDe(x) === 'preparacao';
/* R5: o jeito da preparação */
export const PREPARACOES = [
  { id: 'pegada', nome: 'Pegada' },
  { id: 'desequilibrio', nome: 'Desequilíbrio' },
  { id: 'pressao', nome: 'Ajuste de pressão' },
];
const prepValida = (id) => (PREPARACOES.some((p) => p.id === id) ? id : '');
/* por onde o passo nasce, pelo tipo do pai: da finta, "reagiu" ou "não
   reagiu"; do golpe, "encaixou", "defendeu" ou "escapou" (só a
   situação nasce do escapou); da situação, "volto a atacar" */
function viaPeloPai(pai, x) {
  if (tipoDe(pai) === 'finta') return x.via === 'naoReagiu' ? 'naoReagiu' : 'reagiu';
  if (tipoDe(pai) === 'preparacao') return x.via === 'impediu' ? 'impediu' : 'feita';
  if (tipoDe(pai) === 'situacao') return 'retoma';
  if (tipoDe(x) === 'situacao') return 'escapou';
  return x.via === 'encaixou' ? 'encaixou' : 'defendeu';
}
export const PLANOS_NO_GRATIS = 1;

export const meusPlanos = (planos = []) => planos.filter((p) => !p.pronto && !p.arquivada);
export const planosProntos = (planos = []) => planos.filter((p) => p.pronto && !p.arquivada);

/* o grátis tem 1 plano seu (próprio ou ajustado de um pronto) */
export const podeCriarPlano = (planos, premium) => premium || meusPlanos(planos).length < PLANOS_NO_GRATIS;

/* os exemplos que já vêm na lista de cada um: 3 da faixa dele.
   São prontos, então não contam no limite do grátis. Marrom e preta
   recebem os da roxa; faixa infantil, os da branca. O exemplo que a
   pessoa ajustou pro jogo dela sai da lista (fica a versão dela). */
const EXEMPLOS = {
  branca: ['cg-trindade', 'cg-hipbump-kimura', 'montada-gi'],
  azul: ['passagem-meia', 'meia-oldschool', 'borboleta'],
  roxa: ['dlr', 'montada-ezequiel', 'aranha'],
};
export function exemplosDaFaixa(planos = [], faixa = 'branca') {
  const slugs = EXEMPLOS[faixa] || (faixa === 'marrom' || faixa === 'preta' ? EXEMPLOS.roxa : EXEMPLOS.branca);
  const prontos = planosProntos(planos);
  const ajustados = new Set(meusPlanos(planos).map((p) => p.copiadoDe).filter(Boolean));
  return slugs.map((s) => prontos.find((p) => p.slug === s)).filter((p) => p && !ajustados.has(p.slug));
}
/* a lista da pessoa: os planos dela e os exemplos da faixa */
export const planosDaPessoa = (planos, faixa) => [...meusPlanos(planos), ...exemplosDaFaixa(planos, faixa)];

/* quem fica na árvore: passo com nome, cujo pai também fica, e que
   sobe até a raiz. Pai número: aponta pra qualquer passo (pode estar
   depois). Pai null: a raiz. Sem pai: formato de fila, nasce do
   anterior que ficou. Sem teto de peças: o que perdeu o pai sai junto. */
function podar(brutos, nomeDe) {
  const pai = [];
  const fica = [];
  const ver = (i) => {
    if (fica[i] !== undefined) return fica[i];
    fica[i] = false; /* enquanto olha: um ciclo não fica */
    const x = brutos[i];
    if (!String(nomeDe(x) || '').trim()) return false;
    if (Number.isInteger(x.pai)) {
      if (!brutos[x.pai] || !ver(x.pai)) return false;
      pai[i] = x.pai;
    } else if (x.pai === null) {
      pai[i] = null;
    } else {
      let k = i - 1;
      while (k >= 0 && !ver(k)) k--;
      pai[i] = k >= 0 ? k : null;
    }
    fica[i] = true;
    return true;
  };
  /* a posição abre várias entradas: toda peça sem pai é uma raiz */
  const chega = (i, ok) => {
    for (let k = i, n = 0; n <= brutos.length; k = pai[k], n++) {
      if (!ok(k)) return false;
      if (pai[k] === null) return true;
      if (pai[k] === undefined) return false;
    }
    return false;
  };
  const lista = brutos.map((_, i) => i).filter((i) => chega(i, ver));
  return { lista, pai, novo: new Map(lista.map((i, k) => [i, k])) };
}

/* passo do formato antigo: nos prontos, o pai com "seFalhar" quer
   dizer que este é a resposta à defesa; sem ele, é a continuação.
   Plano antigo do aluno era só "se defender". */
function viaAntiga(brutos, pai) {
  const pronto = brutos.some((x) => x.seFalhar);
  return brutos[pai].seFalhar || !pronto ? 'defendeu' : 'encaixou';
}

/* por onde o passo nasce: depois da finta, "reagiu" ou "não reagiu";
   depois do golpe, "encaixou" ou "defendeu" */
function viaDe(brutos, i, pai) {
  if (pai === null) return null;
  if (tipoDe(brutos[pai]) === 'golpe' && !Number.isInteger(brutos[i].pai)) return viaAntiga(brutos, pai);
  return viaPeloPai(brutos[pai], brutos[i]);
}

/* a finta é o texto do atleta, nunca técnica: guardada em descricao,
   sem acao. A finta de antes (acao com nome de técnica) vira o texto.
   Na tela, golpe é o texto da peça, como o nome da posição na situação. */
export const FINTA_MAX = 120;
const textoGuardado = (x) => (ehTexto(x) ? x.descricao || x.acao || '' : x.acao);

/* o que a tela desenha, venha do pronto ou do aluno */
export function correnteDoPlano(p) {
  const brutos = p?.passos || [];
  const { lista, pai, novo } = podar(brutos, textoGuardado);
  const passos = lista.map((i) => ({
    id: brutos[i].id || `p${i}`, lig: brutos[i].lig || `l${i}`,
    tipo: tipoDe(brutos[i]),
    reacao: brutos[i].gatilho || '', golpe: textoGuardado(brutos[i]), detalhe: brutos[i].detalhe || '', defesa: brutos[i].seFalhar || '',
    ...(tipoDe(brutos[i]) === 'preparacao' ? { prep: prepValida(brutos[i].prep) } : {}),
    pai: pai[i] === null ? null : novo.get(pai[i]),
    via: viaDe(brutos, i, pai[i]),
    /* a identidade da técnica da peça anda junto pro editor e volta no salvar */
    ...(brutos[i].golpeUid && tipoDe(brutos[i]) === 'golpe' ? { golpeUid: brutos[i].golpeUid } : {}),
  }));
  /* a finta do formato de antes era uma só, antes do 1º golpe: vira
     a peça de finta, no fim da lista, e o 1º golpe nasce dela */
  if (p?.finta && passos.length && !passos.some((x) => x.tipo === 'finta')) {
    const r = passos.findIndex((x) => x.pai === null);
    passos.push({ id: 'finta', lig: 'lfinta', tipo: 'finta', reacao: '', golpe: p.finta, detalhe: '', defesa: '', pai: null, via: null });
    passos[r] = { ...passos[r], pai: passos.length - 1, via: 'reagiu' };
  }
  const ultimo = brutos[brutos.length - 1];
  const objetivoTipo = p?.objetivoTipo || (p?.objetivo ? 'tecnica' : '');
  const fin = objetivoTipo === 'finalizar';
  return {
    posicao: p?.posicao || '',
    objetivo: p?.objetivo || '',
    objetivoTipo,
    /* R4: só existe no finalizar */
    ...(fin ? {
      finalizacaoPreferida: p?.finalizacaoPreferida || '',
      finalizacoesAceitas: Array.isArray(p?.finalizacoesAceitas) ? p.finalizacoesAceitas : [],
    } : {}),
    passos,
    ligacoes: convergenciasValidas(passos, p?.ligacoes),
    /* o "depois" dos prontos quando o último golpe encaixa. O "se ele
       defender tudo" não vira peça: o caminho fecha ali. */
    segue: ultimo?.seFalhar || /^(se |volta)|se ele/i.test(ultimo?.proxima || '') ? '' : ultimo?.proxima || '',
  };
}

/* a ordem de leitura: o Plano A inteiro (a primeira entrada e, em
   cada peça, o primeiro caminho que continua: encaixou ou reagiu),
   depois o B, e assim por diante. Cada plano é um trilho. Os outros
   caminhos (outra entrada, outra defesa, outra reação, não reagiu)
   abrem cada um o seu plano. filhos[i] é a lista dos que nascem de i,
   na ordem das VIAS; segue[i] é o que continua no mesmo plano. */
export function arvoreDoPlano(passos = []) {
  const filhos = passos.map(() => []);
  const raizes = [];
  passos.forEach((x, i) => {
    if (x.pai === null || x.pai === undefined) raizes.push(i);
    else filhos[x.pai].push(i);
  });
  const peso = (i) => VIAS.indexOf(passos[i].via);
  filhos.forEach((l) => l.sort((a, b) => peso(a) - peso(b) || a - b));
  const segue = filhos.map((l) => l.find((k) => continua(passos[k].via)));
  const ordem = [];
  const trilho = [];
  const fila = [...raizes];
  for (let t = 0; fila.length; t++) {
    for (let i = fila.shift(); i !== undefined; i = segue[i]) {
      trilho[i] = t;
      ordem.push(i);
      filhos[i].forEach((k) => { if (k !== segue[i]) fila.push(k); });
    }
  }
  return { ordem, trilho, filhos, segue, trilhos: ordem.length ? Math.max(...ordem.map((i) => trilho[i])) + 1 : 0 };
}

/* tudo o que nasce do passo i, ele junto */
function galhoDe(passos, i) {
  const dentro = new Set([i]);
  for (let mudou = true; mudou;) {
    mudou = false;
    passos.forEach((x, k) => { if (!dentro.has(k) && dentro.has(x.pai)) { dentro.add(k); mudou = true; } });
  }
  return dentro;
}

/* tira os passos de fora sem mudar a ordem dos que ficam */
function semOs(passos, fora) {
  const novo = new Map();
  passos.forEach((_, k) => { if (!fora.has(k)) novo.set(k, novo.size); });
  return passos.filter((_, k) => !fora.has(k)).map((x) => ({
    ...x, pai: x.pai === null || x.pai === undefined ? x.pai : novo.get(x.pai),
  }));
}

/* tirar um golpe leva junto tudo o que nasce dele */
export const semOGolpe = (passos, i) => semOs(passos, galhoDe(passos, i));

/* tirar a finta não leva o golpe: ele volta pro lugar dela. O que
   nascia do "não reagiu" sai junto: sem finta, não tem do que reagir.
   A preparação é igual: o que nascia do "não deixou" sai junto. */
export function semAFinta(passos, i) {
  const f = passos[i];
  const fora = new Set([i]);
  passos.forEach((x, k) => { if (x.pai === i && (x.via === 'naoReagiu' || x.via === 'impediu')) galhoDe(passos, k).forEach((g) => fora.add(g)); });
  const religado = passos.map((x) => (x.pai === i ? { ...x, pai: f.pai, via: f.via, lig: novoId() } : x));
  return semOs(religado, fora);
}

/* finta antes do passo i: entra no fim da lista, no lugar dele, e
   ele passa a nascer da reação à finta. Com tipo 'preparacao', é a
   preparação que entra, e ele passa a nascer do "montei" */
export function fintaAntes(passos, i, nome, { tipo = 'finta', prep = '' } = {}) {
  const x = passos[i];
  const nova = { id: novoId(), lig: novoId(), tipo, reacao: '', golpe: nome, pai: x.pai, via: x.via, ...(tipo === 'preparacao' ? { prep: prepValida(prep) } : {}) };
  return [...passos.map((y, k) => (k === i ? { ...y, pai: passos.length, via: tipo === 'preparacao' ? 'feita' : 'reagiu', lig: novoId() } : y)), nova];
}

/* as saídas de cada peça: o golpe tem encaixou, defendeu e escapou; a
   finta, reagiu e não reagiu; a situação, volto a atacar. Todas aceitam
   mais de um caminho: no "não reagiu", cada um é outra ameaça pra
   trocar. No escapou só entra situação, e situação só entra no escapou. */
const VIAS_DO_TIPO = { golpe: ['encaixou', 'defendeu', 'escapou'], finta: ['reagiu', 'naoReagiu'], preparacao: ['feita', 'impediu'], situacao: ['retoma'] };
export const viasDa = (peca) => VIAS_DO_TIPO[tipoDe(peca)];
export const vagaLivre = (passos, pai, via, tipo = 'golpe') => !!passos[pai] && viasDa(passos[pai]).includes(via)
  && (via === 'escapou') === (tipo === 'situacao');

/* arrastar o passo i (com o que nasce dele) pra vaga de outro. Não
   vale pra raiz, pra vaga ocupada nem pra dentro do próprio galho. */
export function moverPasso(passos, i, pai, via) {
  if (!passos[i] || passos[i].pai === null || galhoDe(passos, i).has(pai) || !vagaLivre(passos, pai, via, passos[i].tipo)) return null;
  return passos.map((x, k) => (k === i ? { ...x, pai, via, lig: novoId() } : x));
}

/* ---------- convergência ----------
   A ligação extra vale quando sai de uma peça que existe, por uma saída
   que essa peça tem, e chega num destino do tipo certo: no escapou, uma
   situação ou a posição de onde começa (para null); nas outras, um golpe
   ou uma finta. Não liga a peça nela mesma nem repete o fio da árvore
   (o mesmo destino pela mesma saída). Voltar pra uma peça de antes vale:
   é o retorno. */
function podeLigar(passos, i, via, para) {
  const de = passos[i];
  if (!de || !viasDa(de).includes(via)) return false;
  if (via === 'escapou' && para === null) return true;
  const k = passos.findIndex((x) => x.id === para);
  if (k < 0 || k === i) return false;
  if ((via === 'escapou') !== (tipoDe(passos[k]) === 'situacao')) return false;
  return !(passos[k].pai === i && passos[k].via === via);
}

/* as ligações extras que valem, sem repetida (mesma saída pro mesmo destino) */
export function convergenciasValidas(passos = [], ligacoes = []) {
  const idx = new Map(passos.map((x, i) => [x.id, i]));
  const vistas = new Set();
  return (Array.isArray(ligacoes) ? ligacoes : []).filter((l) => {
    const para = l?.para ?? null;
    const chave = `${l?.de}|${l?.via}|${para}`;
    if (!l?.id || !idx.has(l.de) || vistas.has(chave) || !podeLigar(passos, idx.get(l.de), l.via, para)) return false;
    vistas.add(chave);
    return true;
  }).map((l) => ({ id: l.id, de: l.de, via: l.via, gatilho: String(l.gatilho || '').trim(), para: l.para ?? null }));
}

/* pra onde a saída via da peça i pode ligar: ids das peças (null é a
   posição), na ordem da lista, sem os destinos que essa saída já liga
   (menos: a ligação que está sendo mudada) */
export function destinosDaLigacao(passos, ligacoes, i, via, menos = null) {
  const ja = new Set((ligacoes || []).filter((l) => l.id !== menos && l.de === passos[i]?.id && l.via === via).map((l) => l.para ?? null));
  return [null, ...passos.map((x) => x.id)].filter((para) => !ja.has(para) && podeLigar(passos, i, via, para));
}

/* pôr ou mudar uma ligação extra. Mudou de ponta (outro destino), é
   outro caminho: id novo, e a de antes sai (vai pra "removidos" ao
   salvar). Mudou só o gatilho, é o mesmo caminho: mesmo id. */
export function comLigacao(ligacoes = [], l) {
  const antes = ligacoes.find((x) => x.id === l.id);
  const mesmo = antes && antes.de === l.de && antes.via === l.via && (antes.para ?? null) === (l.para ?? null);
  const nova = { id: mesmo ? antes.id : novoId(), de: l.de, via: l.via, gatilho: String(l.gatilho || '').trim(), para: l.para ?? null };
  return antes ? ligacoes.map((x) => (x.id === l.id ? nova : x)) : [...ligacoes, nova];
}

/* ---------- objetivo ----------
   Finalizar: qualquer golpe que termina em finalização. Posição: o
   golpe que termina nela. Golpe: o próprio. destinoDe(nome) devolve
   a posição onde a técnica do catálogo termina ({ slug, nome }).
   R4: no finalizar, a pessoa pode (sem obrigação) dizer a preferida e
   as que também aceita, pelo nome do catálogo. A lista é preferência,
   não proibição: qualquer finalização que encaixa alcança o objetivo
   Finalizar. São duas coisas separadas: alcançou o objetivo (finalizou)
   e atendeu a preferência (com a preferida, com uma aceita ou com outra,
   em escolhaDaFinalizacao). Quando o objetivo é um golpe específico, só
   ele conta. O cartão é a tentativa: o objetivo só conta quando encaixa.
   R4.1: o objetivo também pode ser uma família ("qualquer armlock"), e
   a preferida e as aceitas também. A família grava o id (fam:armlock) e
   vale pra toda variação ligada a ela no catálogo (familias.js) e pra
   técnica da pessoa que confirmou a família: pra isso vem a lista de
   técnicas do aparelho (o destinoDe da tela carrega ela em .tecnicas). */
export const OBJETIVO_FINALIZAR = 'Finalizar';
/* o item (técnica ou família) cobre o golpe */
export const cobre = (item, golpe, tecnicas = null) => !!item && !!golpe
  && (item === golpe || (ehFamilia(item) && familiaDoGolpe(golpe, tecnicas) === item));
export const finalizacoesDoObjetivo = (plano) => (plano?.objetivoTipo === 'finalizar'
  ? [plano.finalizacaoPreferida, ...(plano.finalizacoesAceitas || [])].filter(Boolean) : []);
export const ehPreferida = (passo, plano, tecnicas = null) => !!passo && tipoDe(passo) === 'golpe'
  && plano?.objetivoTipo === 'finalizar' && cobre(plano.finalizacaoPreferida, passo.golpe, tecnicas);
export function chegaNoObjetivo(passo, plano, destinoDe = () => null) {
  if (!passo || tipoDe(passo) !== 'golpe') return false;
  const tipo = plano?.objetivoTipo || (plano?.objetivo ? 'tecnica' : '');
  const destino = destinoDe(passo.golpe);
  const tecnicas = destinoDe.tecnicas || null;
  if (tipo === 'finalizar') return destino?.slug === 'finalizacao' || finalizacoesDoObjetivo(plano).some((f) => cobre(f, passo.golpe, tecnicas));
  if (tipo === 'posicao') return !!destino && destino.nome === plano.objetivo;
  if (tipo === 'familia') return ehFamilia(plano.objetivo) && cobre(plano.objetivo, passo.golpe, tecnicas);
  if (tipo === 'tecnica') return passo.golpe === plano.objetivo;
  return false;
}

/* o que já está coberto e não entra de novo nas aceitas: ela mesma,
   a preferida, ou uma variação de família que já está na lista (ou é a
   preferida). A exceção: preferir uma técnica e aceitar a família dela
   ("prefiro o da montada, mas qualquer armlock vale"). Devolve quem já
   cobre o item, ou '' quando ele pode entrar. */
export function jaCoberta(item, preferida = '', aceitas = [], tecnicas = null) {
  if (!item) return '';
  if (item === preferida || aceitas.includes(item)) return item;
  if (ehFamilia(item)) return '';
  return [preferida, ...aceitas].find((f) => ehFamilia(f) && cobre(f, item, tecnicas)) || '';
}
/* as aceitas sem repetição: a família que entra leva junto as variações
   dela que já estavam na lista */
export function limparAceitas(preferida = '', aceitas = [], tecnicas = null) {
  const fora = [preferida, ...aceitas].filter(ehFamilia);
  const out = [];
  for (const n of aceitas) {
    if (!n || n === preferida || out.includes(n)) continue;
    if (!ehFamilia(n) && fora.some((f) => cobre(f, n, tecnicas))) continue;
    out.push(n);
  }
  return out;
}
/* no finalizar com lista: a finalização que chega foi a preferida, uma
   aceita ou outra fora da lista ('' quando não tem lista ou não chega) */
export function escolhaDaFinalizacao(passo, plano, destinoDe = () => null) {
  const lista = finalizacoesDoObjetivo(plano);
  if (!lista.length || plano?.objetivoTipo !== 'finalizar' || !chegaNoObjetivo(passo, plano, destinoDe)) return '';
  const tecnicas = destinoDe.tecnicas || null;
  return ehPreferida(passo, plano, tecnicas) ? 'preferida' : lista.some((f) => cobre(f, passo.golpe, tecnicas)) ? 'aceita' : 'outra';
}
export const finaliza = (passo, destinoDe = () => null) => !!passo && tipoDe(passo) === 'golpe' && destinoDe(passo?.golpe)?.slug === 'finalizacao';

/* a fuga que deixa a luta na posição do objetivo. A situação é o
   momento (ele saiu do controle e a luta veio pra cá); a posição é o
   lugar. Estar no lugar porque ele fugiu não é ter chegado: o objetivo
   conta na ação que estabelece o controle da posição. Então a situação
   nunca ganha a bandeira, e ficar nela sem caminho é ponta solta (falta
   a ação que estabelece o controle), não "daqui não tem ataque". */
export const situacaoNoObjetivo = (passo, plano) => tipoDe(passo) === 'situacao'
  && plano?.objetivoTipo === 'posicao' && !!plano.objetivo && passo.golpe === plano.objetivo;

/* as pontas soltas: finta sem golpe depois e caminho que encaixa e
   para antes do objetivo (finalização que encaixa acaba a luta, não
   é ponta solta). Situação sem caminho não é ponta solta: daquela
   posição pode não ter ataque que faça sentido, e o caminho fecha
   (menos quando a posição é o objetivo: falta firmar). Peça que segue
   por uma ligação extra (encaixou, reagiu ou volto a atacar levando a
   uma peça que já existe) também não é ponta solta. */
export function pontasSoltas(plano, destinoDe = () => null) {
  const c = correnteDoPlano(plano);
  const { segue } = arvoreDoPlano(c.passos);
  const porLigacao = new Set(c.ligacoes.filter((l) => continua(l.via)).map((l) => l.de));
  return c.passos.map((x, i) => ({ ...x, i })).filter((x) => segue[x.i] === undefined && !porLigacao.has(x.id)
    && (x.tipo === 'situacao' ? situacaoNoObjetivo(x, c)
      : ehTexto(x) || (!chegaNoObjetivo(x, c, destinoDe) && !finaliza(x, destinoDe))));
}

/* caminho sem motivo: quando duas defesas (ou duas reações) saem da
   mesma peça, cada uma precisa dizer o que ele fez, senão não dá pra
   saber qual escolher na hora. Duas fugas pra posições diferentes já
   se separam pela posição. */
export const semGatilho = (passos = []) => passos.map((x, i) => ({ ...x, i })).filter((x) => {
  if (String(x.reacao || '').trim()) return false;
  const irmaos = passos.filter((y) => y.pai === x.pai && y.via === x.via);
  if (x.via === 'escapou') return irmaos.filter((y) => y.golpe === x.golpe).length > 1;
  return (x.via === 'defendeu' || x.via === 'reagiu' || x.via === 'impediu') && irmaos.length > 1;
});

/* ---------- identidade e histórico ---------- */

/* as ligações da posição até a peça i, na ordem: o caminho que o rola guarda */
export function caminhoAte(passos, i) {
  const ligs = [];
  for (let k = i, n = 0; passos[k] && n <= passos.length; k = passos[k].pai, n++) ligs.unshift(passos[k].lig);
  return ligs;
}

/* as ligações do plano: { id, de, via, gatilho, para }, de e para pelo
   id da peça (de null: a posição; para null: volta pra posição). As da
   árvore e, depois, as extras (convergência). */
export const ligacoesDo = (passos, extras = []) => [...passos.map((x) => ({
  id: x.lig, de: x.pai === null || x.pai === undefined ? null : passos[x.pai]?.id ?? null, via: x.via, gatilho: x.reacao || '', para: x.id,
})), ...extras];

/* ao salvar: o que existia no plano guardado e sumiu do novo entra em
   "removidos", somado ao que já estava lá. Peça ou ligação que voltou
   sai de lá. */
export function removidosAoSalvar(antigo, novo) {
  const cv = antigo ? correnteDoPlano(antigo) : { passos: [], ligacoes: [] };
  const velho = cv.passos;
  const cn = correnteDoPlano(novo);
  const atual = cn.passos;
  const pecas = new Set(atual.map((x) => x.id));
  const ligs = new Set(ligacoesDo(atual, cn.ligacoes).map((x) => x.id));
  const ja = antigo?.removidos || { pecas: [], ligacoes: [] };
  return {
    pecas: [...ja.pecas, ...velho.filter((x) => !pecas.has(x.id)).map((x) => ({ id: x.id, tipo: x.tipo, golpe: x.golpe }))]
      .filter((x, k, l) => !pecas.has(x.id) && l.findIndex((y) => y.id === x.id) === k),
    ligacoes: [...ja.ligacoes, ...ligacoesDo(velho, cv.ligacoes).filter((x) => !ligs.has(x.id))]
      .filter((x, k, l) => !ligs.has(x.id) && l.findIndex((y) => y.id === x.id) === k),
  };
}

/* a peça que o rola marcou, mesmo que já tenha saído do plano */
export function pecaDoRola(plano, r) {
  const id = r?.plano?.peca;
  if (!plano || !id) return null;
  const viva = correnteDoPlano(plano).passos.find((x) => x.id === id);
  if (viva) return { ...viva, saiu: false };
  const morta = (plano.removidos?.pecas || []).find((x) => x.id === id);
  return morta ? { ...morta, saiu: true } : null;
}

/* o caminho que o rola guardou, ligação por ligação, mesmo com peça ou
   ligação que já saiu do plano: { id, de, via, gatilho, para, saiu }.
   inteiro: começa na posição e cada ligação sai de onde a anterior
   chegou. É o que diz por qual entrada ele chegou numa peça onde vários
   caminhos convergem, mesmo que todos sigam iguais depois dela. */
export function caminhoDoRola(plano, caminho = []) {
  const c = correnteDoPlano(plano);
  const vivas = new Map(ligacoesDo(c.passos, c.ligacoes).map((l) => [l.id, l]));
  const mortas = new Map((plano?.removidos?.ligacoes || []).map((l) => [l.id, l]));
  const ligacoes = (caminho || []).map((id) => (vivas.has(id) ? { ...vivas.get(id), saiu: false }
    : mortas.has(id) ? { ...mortas.get(id), saiu: true } : null));
  const inteiro = ligacoes.length > 0 && ligacoes.every((l, k) => l && (l.de ?? null) === (k ? ligacoes[k - 1].para ?? null : null));
  return { ligacoes, inteiro };
}

/* tentativa x chegada: parar no cartão da finalização (ou passar por
   ele) é tentativa; o objetivo só conta quando o rola diz que encaixou
   na peça que chega nele */
export const alcancouObjetivo = (plano, r, destinoDe = () => null) => !!r?.plano?.encaixou
  && chegaNoObjetivo(pecaDoRola(plano, r), correnteDoPlano(plano), destinoDe);

/* ---------- R7: o rola pelo caminho ----------
   O rola é o que aconteceu; o plano é a estratégia. O rola guarda
   { uid, peca, caminho, encaixou, parou, saida, improviso, entrou }:
   - caminho: as ligações por onde você chegou na peça. Com mais de um
     caminho até ela (convergência), é a pessoa que diz qual; "não sei"
     deixa vazio, nada é inventado;
   - parou: o que ele fez na última peça quando o rola acabou ali;
   - saida: no "escapou", a ligação da fuga do plano (pra onde a luta foi);
   - improviso: "fiz outra coisa", a técnica fora do plano { nome, uid,
     encaixou }, com o nome da época e o uid. Não é peça do plano;
   - entrou: as finalizações que o plano pôs em "Eu finalizei". */

/* todos os caminhos da posição até a peça, pela árvore e pelas
   ligações extras, sem passar duas vezes pela mesma peça. O da árvore
   vem primeiro. Ligação que volta pra posição é recomeço, não entra. */
export function caminhosAte(plano, pecaId) {
  const c = correnteDoPlano(plano);
  const chegam = new Map();
  for (const l of ligacoesDo(c.passos, c.ligacoes)) {
    if (l.para === null || l.para === undefined) continue;
    if (!chegam.has(l.para)) chegam.set(l.para, []);
    chegam.get(l.para).push(l);
  }
  const out = [];
  const andar = (id, depois, vistas) => {
    for (const l of chegam.get(id) || []) {
      if (l.de === null) out.push([l.id, ...depois]);
      else if (!vistas.has(l.de)) andar(l.de, [l.id, ...depois], new Set([...vistas, l.de]));
    }
  };
  andar(pecaId, [], new Set([pecaId]));
  return out;
}

/* o caminho em palavras: as peças antes da última, na ordem */
export function rotuloDoCaminho(plano, caminho = []) {
  const passos = correnteDoPlano(plano).passos;
  const nomes = caminhoDoRola(plano, caminho).ligacoes.slice(0, -1)
    .map((l) => passos.find((x) => x.id === l?.para)?.golpe).filter(Boolean);
  return nomes.length ? nomes.join(' → ') : 'Direto da posição';
}

/* o que ele fez na última peça, pelo tipo dela */
export const PARADAS = {
  golpe: [{ id: 'defendeu', nome: 'Ele defendeu' }, { id: 'escapou', nome: 'Ele escapou' }],
  finta: [{ id: 'naoReagiu', nome: 'Ele não reagiu' }],
  preparacao: [{ id: 'impediu', nome: 'Ele não deixou' }],
};
export const paradasDe = (peca) => PARADAS[tipoDe(peca)] || [];

/* marcar a última peça: o caminho sai sozinho quando é um só. Encaixou
   é só do golpe; o "parou" que não serve pra peça nova sai. Tocar de
   novo na mesma peça não apaga a entrada que a pessoa já disse. */
export function marcarPeca(plano, rp, pecaId) {
  const peca = correnteDoPlano(plano).passos.find((x) => x.id === pecaId);
  const caminhos = caminhosAte(plano, pecaId);
  if (rp?.peca === pecaId && (rp.caminho || []).length) return rp;
  const golpe = tipoDe(peca) === 'golpe';
  const parou = paradasDe(peca).some((p) => p.id === rp?.parou) ? rp.parou : '';
  const saida = rp?.peca === pecaId && (parou === 'escapou' || parou === 'defendeu') ? rp.saida || '' : '';
  return { ...rp, peca: pecaId, caminho: caminhos.length === 1 ? caminhos[0] : [], encaixou: golpe && !!rp?.encaixou, parou, saida };
}

/* ele escapou: as fugas que o plano tem pra essa peça, cada uma pela
   ligação (a da árvore até a situação, ou a extra até uma situação que
   já existe ou de volta pra posição). O rola guarda o id da ligação em
   "saida": o lugar continua achável mesmo que a fuga saia do plano. */
export function fugasDe(plano, pecaId) {
  const c = correnteDoPlano(plano);
  return ligacoesDo(c.passos, c.ligacoes).filter((l) => l.de === pecaId && l.via === 'escapou')
    .map((l) => ({ lig: l.id, nome: l.para === null || l.para === undefined ? `Voltou pra ${c.posicao || 'posição do começo'}` : c.passos.find((x) => x.id === l.para)?.golpe || '' }));
}

/* pra onde a luta foi, pelo que o rola guardou: '' sem fuga marcada */
export function lugarDaFuga(plano, rp) {
  if (rp?.parou !== 'escapou' || !rp.saida) return '';
  const l = caminhoDoRola(plano, [rp.saida]).ligacoes[0];
  if (!l) return '';
  if (l.para === null || l.para === undefined) return `Voltou pra ${plano?.posicao || 'posição do começo'}`;
  return pecaDoRola(plano, { plano: { peca: l.para } })?.golpe || '';
}

/* R7.4c: como ele defendeu. São as defesas que o plano já tem pra essa
   peça: as ligações "defendeu" que saem dela (da árvore ou extras), cada
   uma com a reação (gatilho) e pra onde ela leva. O rola guarda o id da
   ligação em "saida", como a fuga do "escapou"; sem "saida" é "sem dizer
   como". Escolher a defesa não muda a peça marcada: o caminho não anda
   sozinho pra peça seguinte. */
const nomeDaDefesa = (l, pecaDe) => {
  const pra = pecaDe(l.para)?.golpe || '';
  return l.gatilho ? `${l.gatilho} → ${pra}` : `Defesa que leva pra ${pra}`;
};
export function defesasDe(plano, pecaId) {
  const c = correnteDoPlano(plano);
  const pecaDe = (id) => c.passos.find((x) => x.id === id);
  return ligacoesDo(c.passos, c.ligacoes).filter((l) => l.de === pecaId && l.via === 'defendeu')
    .map((l) => ({ lig: l.id, nome: nomeDaDefesa(l, pecaDe) }));
}

/* a defesa que o rola guardou, mesmo que já tenha saído do plano: null sem defesa dita */
export function defesaDoRola(plano, rp) {
  if (rp?.parou !== 'defendeu' || !rp.saida) return null;
  const l = caminhoDoRola(plano, [rp.saida]).ligacoes[0];
  if (!l || l.via !== 'defendeu') return null;
  return { lig: l.id, nome: nomeDaDefesa(l, (id) => pecaDoRola(plano, { plano: { peca: id } })), saiu: l.saiu };
}

/* as finalizações que o plano põe em "Eu finalizei": a peça que
   encaixou, se é finalização, e o improviso que encaixou, se é. Pelo
   nome de hoje da técnica (o uid acha). Pôr não diz que o objetivo do
   plano foi alcançado: isso continua sendo o alcancouObjetivo. */
export function subsDoPlano(plano, rp, destinoDe = () => null) {
  if (!rp) return [];
  const tecnicas = destinoDe.tecnicas || [];
  const out = [];
  const p = rp.encaixou ? pecaDoRola(plano, { plano: rp }) : null;
  if (p && finaliza(p, destinoDe)) out.push((p.golpeUid && nomeDoUid(p.golpeUid, tecnicas)) || p.golpe);
  const im = rp.improviso;
  if (im?.encaixou && destinoDe(im.nome)?.slug === 'finalizacao') out.push((im.uid && nomeDoUid(im.uid, tecnicas)) || im.nome);
  return [...new Set(out)];
}

/* junta com as aplicadas: entra o que o plano quer e não estava, sai o
   que ele tinha posto e não quer mais. A que já estava marcada na mão
   não vira "entrou", então desmarcar o encaixou não tira ela. */
export function juntarSubs(subs = [], entrou = [], quer = []) {
  const lista = [...subs];
  for (const n of entrou) {
    const k = quer.includes(n) ? -1 : lista.lastIndexOf(n);
    if (k >= 0) lista.splice(k, 1);
  }
  const fica = entrou.filter((n) => quer.includes(n) && lista.includes(n));
  const novas = quer.filter((n) => !lista.includes(n));
  return { subs: [...lista, ...novas], entrou: [...fica, ...novas] };
}

/* ---------- R7.4b: o ponto pelo plano, só com um toque ----------
   O plano nunca cria ponto sozinho: ele só diz quais pontos podem ter
   saído do que encaixou, e a pessoa confirma. O confirmado entra em
   "Meus lances" (ptsMeus e tecMeus, a lista de sempre) e o plano anota
   em plano.pontuou [{ ponto, nome }] o que ele pôs, como o "entrou".
   Só conta a categoria do catálogo (raspagem, passagem, queda) e onde a
   técnica termina (montada, costas, joelho na barriga); nunca o nome da
   técnica, o tipo da peça ou o caminho existir no plano. O ponto de
   posição vai sem técnica: a técnica é da raspagem ou da passagem.
   Vantagem nunca sai daqui. Finalização continua no subsDoPlano. */
const PONTO_DA_CATEGORIA = { raspagem: 'raspagem', passagem: 'passagem', queda: 'queda' };
const PONTO_DO_DESTINO = { montada: 'montada', costas: 'costas', joelho_barriga: 'joelho' };
const CATEGORIAS_DE_PONTO = new Set(['raspagem', 'passagem', 'queda', 'transicao']);
/* R7.5: o ponto da linha da luta leva o passo (ev): duas raspagens no mesmo rola são duas */
const chaveDoPonto = (x) => `${x.ponto}|${x.nome || ''}|${x.ev || ''}`;

/* o que encaixou: a última peça (com "Encaixou"), as peças do meio do
   caminho que seguiram pelo "encaixou" e o improviso que encaixou.
   destinoDe.categoriaDe(nome) devolve o slug da categoria. */
export function pontosDoPlano(plano, rp, destinoDe = () => null) {
  if (!rp) return [];
  const tecnicas = destinoDe.tecnicas || [];
  const categoriaDe = destinoDe.categoriaDe || (() => null);
  const nomes = [];
  const daPeca = (p) => p && tipoDe(p) === 'golpe' && nomes.push((p.golpeUid && nomeDoUid(p.golpeUid, tecnicas)) || p.golpe);
  if (rp.peca) {
    for (const l of caminhoDoRola(plano, rp.caminho || []).ligacoes) {
      if (l?.via === 'encaixou' && l.de) daPeca(pecaDoRola(plano, { plano: { peca: l.de } }));
    }
    if (rp.encaixou) daPeca(pecaDoRola(plano, { plano: rp }));
  }
  const im = rp.improviso;
  if (im?.encaixou) nomes.push((im.uid && nomeDoUid(im.uid, tecnicas)) || im.nome);
  const out = [];
  for (const nome of nomes) {
    const cat = categoriaDe(nome);
    if (!CATEGORIAS_DE_PONTO.has(cat)) continue;
    if (PONTO_DA_CATEGORIA[cat]) out.push({ ponto: PONTO_DA_CATEGORIA[cat], nome });
    const pos = PONTO_DO_DESTINO[destinoDe(nome)?.slug];
    if (pos) out.push({ ponto: pos, nome: cat === 'transicao' ? nome : '' });
  }
  return out.filter((x, k) => out.findIndex((y) => chaveDoPonto(y) === chaveDoPonto(x)) === k);
}

/* "Meus lances" guarda, por ponto, a quantidade (ptsMeus) e os nomes
   das vagas (tecMeus, sem buraco: o resto da quantidade é sem nome).
   O que o plano pôs só vale enquanto ainda está lá: a pessoa pode ter
   apagado o ponto ou trocado a técnica na mão (ou numa versão velha do
   app). O que não está mais lá sai do pontuou e passa a ser dela. */
export function pontuouValido(pontuou = [], ptsMeus = [], tecMeus = {}) {
  const sobra = {};
  const vagas = (p) => {
    if (!sobra[p]) {
      const nomes = [...(tecMeus?.[p] || [])];
      sobra[p] = { nomes, semNome: Math.max(0, (ptsMeus || []).filter((x) => x === p).length - nomes.length) };
    }
    return sobra[p];
  };
  return (pontuou || []).filter((x) => {
    const v = vagas(x.ponto);
    if (x.nome) {
      const k = v.nomes.indexOf(x.nome);
      if (k < 0) return false;
      v.nomes.splice(k, 1);
      return true;
    }
    if (v.semNome < 1) return false;
    v.semNome -= 1;
    return true;
  });
}

/* como cada ponto possível aparece: 'meu' (o plano pôs), 'ja' (já tem
   um igual marcado na mão: mesma técnica ou vaga sem nome) ou 'livre' */
export function estadoDosPontos(quer = [], pontuou = [], ptsMeus = [], tecMeus = {}) {
  const meus = pontuouValido(pontuou, ptsMeus, tecMeus);
  return quer.map((x) => {
    if (meus.some((y) => chaveDoPonto(y) === chaveDoPonto(x))) return { ...x, estado: 'meu' };
    const doPlano = meus.filter((y) => y.ponto === x.ponto);
    const nomes = [...(tecMeus?.[x.ponto] || [])];
    for (const y of doPlano) if (y.nome) nomes.splice(nomes.indexOf(y.nome), 1);
    const total = (ptsMeus || []).filter((p) => p === x.ponto).length - doPlano.length;
    const semNome = total - nomes.length;
    const ja = x.nome ? nomes.includes(x.nome) || semNome > 0 : total > 0;
    return { ...x, estado: ja ? 'ja' : 'livre' };
  });
}

/* um toque: põe o ponto em "Meus lances" e anota no pontuou */
export function porPonto({ ptsMeus = [], tecMeus = {}, pontuou = [] }, x) {
  const meus = pontuouValido(pontuou, ptsMeus, tecMeus);
  const tec = { ...(tecMeus || {}) };
  if (x.nome) tec[x.ponto] = [...(tec[x.ponto] || []), x.nome];
  return { ptsMeus: [...(ptsMeus || []), x.ponto], tecMeus: tec, pontuou: [...meus, { ponto: x.ponto, nome: x.nome || '', ...(x.ev ? { ev: x.ev } : {}) }] };
}

/* tira só o que o plano pôs e não quer mais (desmarcou o "Encaixou",
   trocou de peça ou de plano, tocou de novo no chip). O ponto marcado
   na mão nunca sai. */
export function tirarPontos({ ptsMeus = [], tecMeus = {}, pontuou = [] }, quer = []) {
  const pts = [...(ptsMeus || [])];
  const tec = Object.fromEntries(Object.entries(tecMeus || {}).map(([k, v]) => [k, [...(v || [])]]));
  const fica = [];
  for (const x of pontuouValido(pontuou, ptsMeus, tecMeus)) {
    if (quer.some((y) => chaveDoPonto(y) === chaveDoPonto(x))) { fica.push(x); continue; }
    const k = pts.lastIndexOf(x.ponto);
    if (k >= 0) pts.splice(k, 1);
    if (x.nome) tec[x.ponto].splice(tec[x.ponto].lastIndexOf(x.nome), 1);
  }
  return { ptsMeus: pts, tecMeus: tec, pontuou: fica };
}

/* o rola de antes guardava "ate": a posição do golpe na lista. Ela só
   aponta pra peça certa se o plano não mudou depois da última vez que
   o rola foi salvo (o registro mostrava a marca em cima desse plano).
   Se mudou, não chuta: guarda o número em ateAntigo, a peça fica sem
   marca e a pessoa marca de novo se quiser. O uso e o encaixou valem
   do mesmo jeito. Devolve o plano novo do rola, ou null se não tem o
   que mudar. */
export function planoDoRolaAntigo(r, plano) {
  const pr = r?.plano;
  if (!pr || pr.peca !== undefined) return null;
  const base = { uid: pr.uid, encaixou: !!pr.encaixou };
  const k = pr.ate;
  const passos = plano ? correnteDoPlano(plano).passos : [];
  const confia = plano && Number.isInteger(k) && passos[k]
    && Number(plano.updatedAt || 0) <= Number(r.updatedAt || 0);
  if (!confia) return { ...base, peca: null, caminho: [], ...(Number.isInteger(k) ? { ateAntigo: k } : {}) };
  return { ...base, peca: passos[k].id, caminho: caminhoAte(passos, k) };
}

/* copiar um pronto: vira plano seu, sem slug (o slug é da semente) */
export function copiaDoPronto(p) {
  const { id, uid, slug, pronto, favorito, criadoEm, updatedAt, __local, ...resto } = p; // eslint-disable-line no-unused-vars
  return {
    ...resto,
    nome: p.nome,
    passos: p.passos || [],
    copiadoDe: slug || null,
    pronto: 0, favorito: 0, arquivada: 0,
  };
}

/* o nome da posição de onde o plano começa: vem da escolhida no
   formulário (posicaoId). O nome guardado só vale pro plano antigo
   sem id ou com a posição que não existe mais */
export function nomeDaPosicao(plano, positions = []) {
  const pos = positions.find((x) => String(x.id) === String(plano?.posicaoId));
  return pos?.nome || plano?.posicao || '';
}

/* o plano novo que a tela salva. Golpe sem nome sai, e o que nasce
   dele também; passo sem pai (formato de fila) nasce do último que ficou */
export function planoNovo({ nome, posicao, posicaoId = null, finta = '', objetivo = '', objetivoTipo = '', finalizacaoPreferida = '', finalizacoesAceitas = [], passos = [], ligacoes = [], paraAltura = [], paraPeso = [], copiadoDe = null, removidos, tecUid = {}, tecnicas = null }) {
  /* preferida e aceitas só no finalizar; a preferida não se repete nas aceitas */
  const fin = objetivoTipo === 'finalizar';
  const preferida = fin ? String(finalizacaoPreferida || '').trim() : '';
  const aceitas = fin ? limparAceitas(preferida, (Array.isArray(finalizacoesAceitas) ? finalizacoesAceitas : [])
    .map((n) => String(n || '').trim()), tecnicas) : [];
  const fintaDe = (x) => String(x.golpe || '').trim().slice(0, FINTA_MAX);
  const { lista, pai, novo } = podar(passos, (x) => (ehTexto(x) ? fintaDe(x) : x.golpe));
  const guardados = lista.map((i) => {
    const x = passos[i];
    const p = pai[i] === null ? null : novo.get(pai[i]);
    return {
      id: x.id || novoId(), lig: x.lig || novoId(),
      ...(tipoDe(x) !== 'golpe' ? { tipo: x.tipo } : {}),
      gatilho: String(x.reacao || '').trim(),
      ...(ehTexto(x) ? { descricao: fintaDe(x) } : { acao: x.golpe }),
      ...(tipoDe(x) === 'preparacao' && prepValida(x.prep) ? { prep: x.prep } : {}),
      seFalhar: '', proxima: '', detalhe: x.detalhe || '',
      pai: p,
      via: p === null ? null : viaPeloPai(passos[pai[i]], x),
    };
  });
  /* com a lista de técnicas (o salvar da tela), cada golpe guarda o uid
     da técnica, se o nome for de uma só; finta e situação nunca */
  if (tecnicas) {
    guardados.forEach((g, k) => {
      const u = uidDoGolpe({ ...passos[lista[k]], tipo: tipoDe(g) }, tecnicas);
      if (u) g.golpeUid = u;
    });
  }
  return {
    paraAltura, paraPeso, copiadoDe,
    ...(removidos ? { removidos } : {}),
    nome: String(nome || '').trim() || 'Meu plano',
    posicao: posicao || '',
    posicaoId,
    finta: finta || '',
    objetivo: objetivo || '',
    objetivoTipo: objetivoTipo || (objetivo ? 'tecnica' : ''),
    /* sempre presentes: o update do banco mescla, e tirar a preferida tem que apagar a de antes */
    finalizacaoPreferida: preferida,
    finalizacoesAceitas: aceitas,
    passos: guardados,
    ligacoes: convergenciasValidas(guardados, ligacoes),
    /* sempre presente quando salva: o update mescla e o uid que saiu tem que sair */
    ...(tecnicas ? { tecUid: comTecUid(nomesDoPlano({ objetivo, objetivoTipo: objetivoTipo || (objetivo ? 'tecnica' : ''), finalizacaoPreferida: preferida, finalizacoesAceitas: aceitas }), tecnicas, tecUid) } : {}),
    tipo: 'ataque', modo: 'ambos', faixa: 'branca', legal: true, aviso: '', resumo: '',
    pronto: 0, favorito: 0, arquivada: 0,
  };
}

/* ---------- pra quem serve ----------
   Altura e peso dele em relação a você. Plano sem etiqueta serve pra
   qualquer um e não entra na lista do parceiro: a lista é dos que
   foram pensados pra gente daquele tamanho. */
export const ALTURA_REL = [
  { id: 'alto', nome: 'Mais alto que eu', icone: '↑' },
  { id: 'parecida', nome: 'Altura parecida', icone: '=' },
  { id: 'baixo', nome: 'Mais baixo que eu', icone: '↓' },
];
export const alturaRelPorId = Object.fromEntries(ALTURA_REL.map((a) => [a.id, a]));

/* "qualquer" é escolha: a dimensão serve pra todo parceiro. Lista
   vazia é "não informei". Fica só no plano, fora do PESO_REL do rola. */
export const QUALQUER = 'qualquer';
/* qualquer e as específicas não andam juntas; as específicas somam */
export function escolherPraQuem(lista = [], id) {
  if (id === QUALQUER) return lista.includes(QUALQUER) ? [] : [QUALQUER];
  const sem = lista.filter((x) => x !== QUALQUER);
  return sem.includes(id) ? sem.filter((x) => x !== id) : [...sem, id];
}

export function servePara(plano, parceiro) {
  const dims = [['paraAltura', 'alturaRel'], ['paraPeso', 'pesoRel']];
  let bateu = 0;
  for (const [tag, campo] of dims) {
    const tags = plano?.[tag] || [];
    if (!tags.length) continue;
    if (tags.includes(QUALQUER)) { bateu++; continue; }
    if (!parceiro?.[campo]) continue;
    if (!tags.includes(parceiro[campo])) return false;
    bateu++;
  }
  return bateu > 0;
}

export const planosQueServem = (planos, parceiro) =>
  [...meusPlanos(planos), ...planosProntos(planos)].filter((p) => servePara(p, parceiro));

/* ---------- taxa de acerto ----------
   Sai do "usou qual plano?" do rola. Drill não conta: o parceiro
   colabora. Onde morre: o golpe em que a corrente parou nos rolas
   que não encaixaram, pela peça (não pela posição na lista). */
const ehLuta = (r) => (r.contexto || 'rola') !== 'drill';
const usosDo = (plano, rolls) => rolls.filter((r) => ehLuta(r) && r.plano?.uid && r.plano.uid === plano.uid);

export function taxaDoPlano(plano, rolls = []) {
  const usos = usosDo(plano, rolls);
  const encaixes = usos.filter((r) => r.plano.encaixou).length;
  const morre = {};
  for (const r of usos) if (!r.plano.encaixou && r.plano.peca) morre[r.plano.peca] = (morre[r.plano.peca] || 0) + 1;
  const [peca, vezes] = Object.entries(morre).sort((a, b) => b[1] - a[1])[0] || [];
  const p = peca && pecaDoRola(plano, { plano: { peca } });
  return {
    usos: usos.length,
    encaixes,
    taxa: usos.length ? Math.round((encaixes / usos.length) * 100) : 0,
    morreNo: p ? { peca, golpe: p.golpe, saiu: p.saiu, vezes } : null,
  };
}

/* ---------- R7.3: a taxa por etapa ----------
   Só leitura: cruza o plano com os rolas de luta que usaram ele, na
   hora, sem guardar nada. Cada rola conta no máximo uma vez em cada
   peça por onde passou. Com o caminho inteiro até a peça marcada, a
   peça do meio tem o resultado na ligação seguinte (a saída que a luta
   tomou); a última, no encaixou ou no "parou". "Não sei", caminho
   quebrado e rola antigo contam só a última peça: nada é deduzido.
   Rola antigo sem peça conta como uso e fica fora das etapas. O
   improviso fica fora das peças. O objetivo segue a regra do
   alcancouObjetivo: encaixou na peça que chega nele. */
export const POUCO_ROLA = 5;
export function taxaPorEtapa(plano, rolls = [], destinoDe = () => null) {
  const usos = usosDo(plano, rolls);
  const c = correnteDoPlano(plano);
  const vivas = new Map(c.passos.map((x) => [x.id, { ...x, saiu: false }]));
  const mortas = new Map((plano?.removidos?.pecas || []).map((x) => [x.id, { ...x, saiu: true }]));
  const pecaDe = (id) => vivas.get(id) || mortas.get(id) || null;
  const ligsVivas = new Map(ligacoesDo(c.passos, c.ligacoes).map((l) => [l.id, l]));
  const ligsMortas = new Map((plano?.removidos?.ligacoes || []).map((l) => [l.id, l]));
  const pecas = {};
  const conta = (p, via, lig) => {
    const t = pecas[p.id] || (pecas[p.id] = { tipo: tipoDe(p), golpe: p.golpe, saiu: p.saiu, tentativas: 0, vias: {}, ligacoes: {}, semResultado: 0 });
    t.tentativas++;
    if (via) t.vias[via] = (t.vias[via] || 0) + 1; else t.semResultado++;
    if (lig) t.ligacoes[lig] = (t.ligacoes[lig] || 0) + 1;
  };
  let objetivo = 0;
  let improviso = 0;
  let semPeca = 0;
  for (const r of usos) {
    const rp = r.plano;
    if (rp.improviso) improviso++;
    const ultima = rp.peca ? pecaDe(rp.peca) : null;
    if (!ultima) { semPeca++; continue; }
    const golpe = tipoDe(ultima) === 'golpe';
    if (rp.encaixou && chegaNoObjetivo(ultima, c, destinoDe)) objetivo++;
    /* o caminho, com a mesma regra do caminhoDoRola, e chegando na peça marcada */
    const ligs = (rp.caminho || []).map((id) => ligsVivas.get(id) || ligsMortas.get(id) || null);
    const inteiro = ligs.length > 0 && ligs.every((l, k) => l && (l.de ?? null) === (k ? ligs[k - 1].para ?? null : null))
      && ligs[ligs.length - 1].para === ultima.id;
    const vistas = new Set([ultima.id]);
    if (inteiro) {
      for (let k = 0; k < ligs.length - 1; k++) {
        const p = pecaDe(ligs[k].para);
        if (!p || vistas.has(p.id)) continue;
        vistas.add(p.id);
        conta(p, ligs[k + 1].via, ligs[k + 1].id);
      }
    }
    const parou = paradasDe(ultima).some((x) => x.id === rp.parou) ? rp.parou : '';
    conta(ultima, golpe && rp.encaixou ? 'encaixou' : parou, parou === 'escapou' || parou === 'defendeu' ? rp.saida || '' : '');
  }
  return { usos: usos.length, objetivo, improviso, semPeca, pecas };
}

/* contra que tipo de adversário: pelo peso e pela altura do parceiro.
   Conta o objetivo alcançado, a mesma conta do resumo do cartão. */
export function taxaPorTipo(plano, rolls = [], partners = [], destinoDe = () => null) {
  const parceiro = new Map(partners.map((p) => [p.id, p]));
  const conta = {};
  for (const r of usosDo(plano, rolls)) {
    const p = parceiro.get(r.partnerId);
    const chegou = alcancouObjetivo(plano, r, destinoDe);
    for (const chave of [r.pesoRel || p?.pesoRel, p?.alturaRel].filter(Boolean)) {
      conta[chave] = conta[chave] || { usos: 0, objetivo: 0 };
      conta[chave].usos++;
      if (chegou) conta[chave].objetivo++;
    }
  }
  return conta;
}

/* ---------- o que treinar depois do rola ----------
   Pelo que a pessoa respondeu na última peça: o próximo golpe do plano
   por aquele caminho; sem continuação, a própria peça que não entrou.
   Sem resposta, peça que saiu do plano ou plano que chegou ao fim: null. */
const O_QUE_HOUVE = { encaixou: 'Deu certo', defendeu: 'Ele defendeu', escapou: 'Ele escapou', naoReagiu: 'Ele não reagiu', impediu: 'Ele não deixou' };
export function proximoTreino(plano, rp) {
  const via = rp?.encaixou ? 'encaixou' : rp?.parou;
  const peca = pecaDoRola(plano, { plano: rp });
  if (!O_QUE_HOUVE[via] || !peca || peca.saiu) return null;
  const c = correnteDoPlano(plano);
  const seguem = ligacoesDo(c.passos, c.ligacoes).filter((l) => l.de === peca.id && l.via === via)
    .map((l) => ({ lig: l.id, golpe: c.passos.find((x) => x.id === l.para && tipoDe(x) !== 'situacao')?.golpe })).filter((x) => x.golpe);
  const prox = seguem.find((x) => x.lig === rp.saida) || seguem[0];
  if (!prox && via === 'encaixou') return null;
  return { treinar: prox?.golpe || peca.golpe, motivo: `${O_QUE_HOUVE[via]}: ${peca.golpe}. ${prox ? 'O plano segue por aqui.' : 'Vale repetir no próximo treino.'}` };
}

/* ---------- rodízio por parceiro ----------
   O último plano que você usou contra ele, e o próximo: o seu plano
   usado há mais tempo contra ele (nunca usado vem primeiro), com
   preferência pro que serve pro tamanho dele e, no empate, o que mais
   encaixa. Repetir sempre o mesmo ensina o parceiro a defender. */
export function rodizio(planos = [], rolls = [], sessions = [], parceiro = null) {
  const meus = meusPlanos(planos);
  if (!parceiro || !meus.length) return { ultimo: null, proximo: null };
  const dataDe = new Map(sessions.map((s) => [s.id, s.data || '']));
  const contra = rolls
    .filter((r) => ehLuta(r) && r.partnerId === parceiro.id && r.plano?.uid)
    .sort((a, b) => (dataDe.get(a.sessionId) || '').localeCompare(dataDe.get(b.sessionId) || ''));
  const ultimaVez = new Map();
  contra.forEach((r, i) => ultimaVez.set(r.plano.uid, i));
  const ultimoUid = contra[contra.length - 1]?.plano.uid || null;
  const ultimo = meus.find((p) => p.uid === ultimoUid) || null;
  const candidatos = meus.length > 1 ? meus.filter((p) => p.uid !== ultimoUid) : meus;
  const proximo = [...candidatos].sort((a, b) =>
    (ultimaVez.get(a.uid) ?? -1) - (ultimaVez.get(b.uid) ?? -1)
    || Number(servePara(b, parceiro)) - Number(servePara(a, parceiro))
    || taxaDoPlano(b, rolls).taxa - taxaDoPlano(a, rolls).taxa)[0] || null;
  return { ultimo, proximo: proximo && proximo.uid !== ultimoUid ? proximo : null };
}
