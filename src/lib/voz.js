/* ============================================================
   FALAR O TREINO (a parte que não depende de tela)

   O app grava o áudio e o Whisper (na Groq, a mesma conta da IA)
   transcreve. Antes era o reconhecimento do navegador, que no
   Android para sozinho no primeiro silêncio e reentrega a frase
   inteira a cada pedaço ("treinei com, treinei com o professor,
   treinei com o professor Felipe..."). Gravar e mandar o áudio
   resolve os dois e ainda funciona no iPhone.

   Este arquivo é usado pelo app e pelo servidor (api/ia.js).
   ============================================================ */

/* o máximo de uma gravação: um relato de treino cabe folgado, e o
   áudio do iPhone (que pode ignorar a taxa pedida) fica bem abaixo
   do limite de envio da Vercel. Precisa de mais? Grava de novo e soma. */
export const MAX_SEGUNDOS = 120;

/* o formato que o aparelho grava, na ordem de preferência. O
   iPhone só grava mp4; o Chrome e o Firefox, webm ou ogg. */
const FORMATOS = [
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/webm', ext: 'webm' },
  { mime: 'audio/mp4', ext: 'mp4' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
];
export function formatoDeGravacao(MR) {
  const pode = (m) => { try { return !!MR?.isTypeSupported?.(m); } catch { return false; } };
  return FORMATOS.find((f) => pode(f.mime)) || { mime: '', ext: 'mp4' };
}

const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/* ---------- a dica pro Whisper ----------
   O Whisper aceita um texto curto (até 224 tokens) que ensina a
   grafia das palavras. Vai no jeito de quem fala: os nomes da
   pessoa primeiro (professor, academia, parceiros) e as palavras
   do tatame depois. */
const DO_TATAME = 'Raspagem, passagem de guarda, montada, pegada nas costas, joelho na barriga, cem quilos, meia-guarda, guarda fechada, De La Riva, mata-leão, armlock, triângulo, kimura, americana, omoplata, guilhotina, estrangulamento, single leg, double leg, vantagem, finalizei, bati.';
export function dicaDaTranscricao({ professores = [], academias = [], parceiros = [] } = {}, limite = 600) {
  const lista = (xs) => xs.map((x) => String(x || '').trim()).filter(Boolean);
  const partes = ['Treino de jiu-jitsu.'];
  const prof = lista(professores).slice(0, 4);
  const acad = lista(academias).slice(0, 3);
  if (prof.length) partes.push(`Professor ${prof.join(', ')}.`);
  if (acad.length) partes.push(`Academia ${acad.join(', ')}.`);
  let texto = partes.join(' ');
  const gente = lista(parceiros);
  if (gente.length) {
    const cabem = [];
    for (const g of gente) {
      if (`${texto} Rolei com ${[...cabem, g].join(', ')}. ${DO_TATAME}`.length > limite) break;
      cabem.push(g);
    }
    if (cabem.length) texto += ` Rolei com ${cabem.join(', ')}.`;
  }
  return `${texto} ${DO_TATAME}`.slice(0, limite).trim();
}

/* ---------- o que o Whisper inventa ----------
   Em silêncio ou barulho, o Whisper escreve frase de legenda de
   vídeo em português ("Legendas pela comunidade Amara.org",
   "Obrigado por assistir") ou devolve a própria dica. E às vezes
   repete o mesmo trecho em loop. Aqui sai tudo isso. */
const INVENTADAS = [
  /amara\.?org/i, /legendas? (pela|por)/i, /obrigad[oa] por assistir/i, /inscreva-?se/i,
  /deixe (o )?seu like/i, /ative o sininho/i, /at[eé] o pr[oó]ximo v[ií]deo/i, /tchau,? tchau/i,
  /^\s*(\.|,|!|\?|…|m[uú]sica|aplausos|risos)\s*$/i,
];

export function textoDaTranscricao(segmentos, textoInteiro = '', dica = '') {
  const dicaNorm = normal(dica);
  const lista = Array.isArray(segmentos) && segmentos.length ? segmentos : [{ text: textoInteiro }];
  const bons = [];
  for (const s of lista) {
    const t = String(s?.text || '').trim();
    if (!t) continue;
    /* o critério do próprio Whisper: provável silêncio e baixa confiança */
    if (Number(s.no_speech_prob) > 0.6 && Number(s.avg_logprob) < -1) continue;
    if (INVENTADAS.some((re) => re.test(t))) continue;
    const n = normal(t);
    if (dicaNorm && n.length > 15 && dicaNorm.includes(n)) continue;
    /* o mesmo trecho em seguida é loop */
    if (bons.length && normal(bons[bons.length - 1]) === n) continue;
    bons.push(t);
  }
  return limparRepeticao(bons.join(' '));
}

/* bloco de palavras repetido coladinho ("fiz um rola fiz um rola") */
export function limparRepeticao(txt) {
  const palavras = String(txt || '').trim().split(/\s+/).filter(Boolean);
  const saida = [];
  for (let i = 0; i < palavras.length; i++) {
    let pulou = false;
    for (let n = Math.min(12, palavras.length - i); n >= 2; n--) {
      const bloco = normal(palavras.slice(i, i + n).join(' '));
      if (bloco && bloco === normal(saida.slice(-n).join(' '))) { i += n - 1; pulou = true; break; }
    }
    if (!pulou) saida.push(palavras[i]);
  }
  return saida.join(' ');
}

/* ---------- achar o cadastro pelo nome falado ----------
   Nome igual (sem acento) primeiro; depois o primeiro nome, só se
   ele for de uma pessoa só ("Maurício" acha "Maurício Souza", mas
   "Ana" não vira "Mariana"). Sem achar, é cadastro novo. */
export function acharPorNome(lista, nome) {
  const n = normal(nome);
  if (!n) return null;
  const igual = lista.find((x) => normal(x.nome) === n);
  if (igual) return igual;
  const primeiro = (s) => normal(s).split(' ')[0];
  const mesmos = lista.filter((x) => primeiro(x.nome) === primeiro(n));
  return mesmos.length === 1 && (n.split(' ').length === 1 || normal(mesmos[0].nome).split(' ').length === 1) ? mesmos[0] : null;
}

/* ---------- só os nomes que têm a ver com a fala ----------
   A IA grátis aceita 8.000 tokens por minuto no app inteiro, e a
   biblioteca completa gastava quase tudo num pedido só. Vão pra ela os
   nomes que dividem com a fala alguma palavra que distingue: "raspagem"
   está em dezenas de técnicas e sozinha não escolhe nenhuma. */
const JEITOS = [
  [/chave (de|no) braco|arm ?bar|juji/, 'armlock'],
  [/tore?and|tour?e|torea/, 'toureando toreando'],
  [/mao de vaca|chave de punho/, 'chave pulso mao vaca'],
  [/(cem|100) ?(quilos|kg|k)\b|side control/, '100kg'],
  [/rasp(ei|ou|ar|o|a)\b/, 'raspagem'],
  [/pass(ei|ou|ar|amos|ando)\b/, 'passagem'],
  [/double leg|queda dupla|baiana/, 'baiana double leg'],
  [/guarda x|x guard|da x\b/, 'x guard'],
  [/triang/, 'triangulo'],
  [/arm drag/, 'arrastao'],
  [/tesourinha/, 'tesoura'],
  [/darce/, 'brabo d arce'],
  [/calcanhar/, 'heel hook'],
  [/botinha/, 'chave pe reta'],
];
const VAZIAS = new Set('a o e as os um uma de da do das dos na no nas nos em com por pra para pro que eu ele ela me meu minha foi the of'.split(' '));
const COMUM = 25; // palavra em mais nomes que isto não distingue técnica
const palavrasDe = (s) => [...new Set(normal(s).split(' ').filter((p) => p && !VAZIAS.has(p)))];

/* quantas letras separam duas palavras, até 2 */
function distancia(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let ant = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const at = [i];
    for (let j = 1; j <= b.length; j++) at[j] = Math.min(ant[j] + 1, at[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    ant = at;
  }
  return ant[b.length];
}

export function tecnicasDaFala(texto, nomes, max = 18) {
  const t = normal(texto);
  const ditas = new Set(palavrasDe(`${t} ${JEITOS.filter(([re]) => re.test(t)).map(([, x]) => x).join(' ')}`));
  const lista = [...new Set(nomes)].map((nome) => ({ nome, ps: palavrasDe(nome) }));
  const em = new Map();
  for (const { ps } of lista) for (const p of ps) em.set(p, (em.get(p) || 0) + 1);
  /* a transcrição erra uma letra em palavra comprida ("guilotina") */
  const dita = new Map([...em.keys()].map((p) => [p, ditas.has(p) || (p.length > 5 && [...ditas].some((d) => d.length > 5 && distancia(p, d) < 2))]));
  const peso = (p) => Math.log((lista.length + 1) / em.get(p)) + 0.1;
  return lista.map(({ nome, ps }) => {
    const bate = ps.filter((p) => dita.get(p));
    const soma = (l) => l.reduce((a, p) => a + peso(p), 0);
    return { nome, n: bate.some((p) => em.get(p) <= COMUM) ? soma(bate) ** 2 / soma(ps) : 0 };
  }).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, max).map((x) => x.nome);
}

/* gente e academia: só quem parece com alguma palavra da fala ("ismail"
   traz o Ismael). Com a lista toda, a IA punha um cadastrado qualquer no
   rola em que a pessoa não disse o nome. */
/* o mesmo som escrito de outro jeito: Tiago e Thiago, Kaio e Caio, Rafael e Raphael */
const som = (s) => normal(s).replace(/ph/g, 'f').replace(/h/g, '').replace(/y/g, 'i').replace(/k/g, 'c').replace(/w/g, 'v').replace(/z/g, 's').replace(/(.)\1/g, '$1');

export function nomesDaFala(texto, nomes, max = 20) {
  const ditas = palavrasDe(texto).map(som);
  /* nome curto só igual: "duas" não é Lucas, "dia" não é Bia */
  const folga = (p) => (p.length > 4 ? 1 : 0);
  const perto = (p) => Math.min(...ditas.map((d) => { const n = distancia(p, d); return n <= folga(p) ? n : 9; }), 9);
  return nomes.map((nome) => ({ nome, d: Math.min(...palavrasDe(nome).map(som).map(perto), 9) }))
    .filter((x) => x.d < 9).sort((a, b) => a.d - b.d).slice(0, max).map((x) => x.nome);
}

/* "bati de mata-leão" é quem desistiu, e a IA lia como quem finalizou, mesmo
   com a regra escrita. Vai pra ela já dito do jeito que ela não erra. */
export const semBati = (texto) => String(texto || '')
  .replace(/(^|[^\p{L}])bati(?=\s+(de|do|da|no|na|pro|pra|com|uma|duas|três|\d)(\s|$)|\s*([.,;!]|$))/giu, '$1fui finalizado');

/* o mesmo nome, ou uma vogal do meio trocada (Ismail, Ismael). A última letra
   e as consoantes separam gente: Bruno e Bruna, Marina e Marisa. */
const mesmoNome = (a, b) => a === b
  || (a.length > 4 && a.length === b.length && a.at(-1) === b.at(-1) && distancia(a, b) === 1 && a.replace(/[aeiou]/g, '') === b.replace(/[aeiou]/g, ''));

/* ---------- o que a IA devolveu, conferido ----------
   Nome de gente que não está na fala sai. Técnica que veio sem o parêntese
   do catálogo ("Fuga de quadril") ganha o nome inteiro, se só uma serve.
   Os acontecimentos viram os campos do rola. */
export function conferirTreino(dados, { texto = '', tecnicas = [], finalizacoes = [], parceiros = [], professores = [], academias = [] } = {}) {
  if (!dados || typeof dados !== 'object') return dados;
  const dito = (nome, cadastro) => {
    if (!nome || !nomesDaFala(texto, [nome]).length) return '';
    const iguais = cadastro.filter((x) => mesmoNome(som(x), som(nome)));
    return iguais.length === 1 ? iguais[0] : nome;
  };
  const nomes = [...new Set([...tecnicas, ...finalizacoes])].map(String);
  const curto = (n) => normal(n.replace(/\(.*?\)/g, ' '));
  const doCatalogo = (nome) => {
    const n = normal(nome);
    const exato = nomes.find((x) => normal(x) === n);
    const serve = exato ? [exato] : nomes.filter((x) => n && curto(x) === n);
    return serve.length === 1 ? serve[0] : null;
  };
  const inteiro = (nome) => doCatalogo(nome) || nome;
  const rola = ({ parceiro, duracao, eventos = [] }) => {
    const r = {
      parceiro: dito(parceiro, parceiros), duracao,
      ptsMeus: [], ptsDele: [], tecMeus: {}, tecDele: {}, vantMinhas: 0, vantDele: 0, subsAplicadas: [], subsSofridas: [],
    };
    for (const { quem, acao, vezes, tecnica } of eventos) {
      const [pts, tec, vant, subs] = quem === 'eu' ? ['ptsMeus', 'tecMeus', 'vantMinhas', 'subsAplicadas'] : ['ptsDele', 'tecDele', 'vantDele', 'subsSofridas'];
      const n = Math.min(Math.max(Number(vezes) || 1, 1), 20);
      if (acao === 'vantagem') { r[vant] += n; continue; }
      if (acao === 'finalizacao') { r[subs].push(...Array(n).fill(inteiro(tecnica || 'Finalização'))); continue; }
      r[pts].push(...Array(n).fill(acao));
      const t = doCatalogo(tecnica);
      /* a mesma técnica em dois pontos é do primeiro: raspou de X e pegou as costas */
      if (t && !Object.values(r[tec]).flat().includes(t)) (r[tec][acao] ||= []).push(t);
    }
    return r;
  };
  return {
    ...dados,
    /* a IA chama de open mat o treino só com rolas */
    tipo: dados.tipo === 'openmat' && !/open ?mat|treino livre/.test(normal(texto)) ? 'gi' : dados.tipo,
    professor: dito(dados.professor, professores),
    academia: dito(dados.academia, academias),
    tecnicas: (dados.tecnicas || []).filter((t) => t?.nome).slice(0, 8).map((t) => ({ ...t, nome: inteiro(t.nome) })),
    rolas: (dados.rolas || []).map(rola),
  };
}
