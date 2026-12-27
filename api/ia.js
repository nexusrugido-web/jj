/* Vercel Function — /api/ia
   A chave da Groq fica AQUI, no servidor. Nunca vai pro navegador.
   Configure na Vercel: Settings > Environment Variables > GROQ_API_KEY

   Ações:
   - autopreencher   : preenche os campos da técnica só pelo nome
   - analisar        : lê o resumo do diário e sugere foco
   - transcrever     : o áudio do treino falado vira texto (Whisper)
   - ler_treino      : transforma o treino falado em dados
   - classificar_videos : diz o que cada vídeo do acervo ensina, no
                          vocabulário de src/lib/vocab.js
*/

import { POSICOES, HABILIDADES, FORMATOS, NIVEIS, SITUACOES } from '../src/lib/vocab.js';
import { textoDaTranscricao, tecnicasDaFala, nomesDaFala, semBati, conferirTreino } from '../src/lib/voz.js';

const GROQ = 'https://api.groq.com/openai/v1/chat/completions';

/* a lista que a IA pode usar, no formato "id (nome)" ou "id: descrição" */
const lista = (itens, comDesc = false) =>
  itens.map((x) => (comDesc && x.desc ? `${x.id}: ${x.desc}` : `${x.id} (${x.nome})`)).join('\n');

const MODELO_JSON = 'openai/gpt-oss-120b';
const MODELO_RESERVA = 'openai/gpt-oss-20b';

/* ============================================================
   QUEM PODE CHAMAR

   Sem isto, qualquer pessoa na internet usava a chave da Groq, e
   a Análise IA era paga só na tela. Toda ação pede a conta do
   aluno (o token, conferido no próprio Supabase). A Análise IA
   pede premium quando a cobrança está ligada; classificar vídeo
   é só de quem administra.
   ============================================================ */
const SUPA = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const ANON = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;

const doSupabase = (caminho, token, corpo) => fetch(`${SUPA}${caminho}`, {
  method: corpo ? 'POST' : 'GET',
  signal: AbortSignal.timeout(10000),
  headers: { apikey: ANON, Authorization: `Bearer ${token || ANON}`, 'Content-Type': 'application/json' },
  ...(corpo ? { body: JSON.stringify(corpo) } : {}),
});

const DO_ADMIN = new Set(['classificar_videos', 'cota']);
const PREMIUM = new Set(['analisar', 'transcrever', 'ler_treino']);
const NOME_PREMIUM = { analisar: 'A Análise IA', transcrever: 'Registrar falando', ler_treino: 'Registrar falando' };

async function barrar(acao, req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!SUPA || !ANON) return { status: 503, erro: 'A IA não consegue conferir a conta neste servidor.' };
  const conta = token ? await doSupabase('/auth/v1/user', token) : null;
  if (!conta?.ok) return { status: 401, erro: 'Entre na sua conta pra usar a IA.' };
  const { id } = await conta.json();
  if (!podePassar(id)) return { status: 429, erro: 'Muitas chamadas seguidas. Espera um minuto.' };
  const admin = await (await doSupabase('/rest/v1/rpc/sou_admin', token, {})).json().catch(() => false);
  if (DO_ADMIN.has(acao) && admin !== true) return { status: 403, erro: 'Só quem administra faz isso.' };
  /* Análise IA e registrar falando são do Premium */
  if (PREMIUM.has(acao) && admin !== true) {
    const chave = await (await doSupabase('/rest/v1/chave?id=eq.cobranca&select=ligada')).json().catch(() => []);
    if (chave?.[0]?.ligada) {
      const acesso = await (await doSupabase('/rest/v1/rpc/meu_acesso', token, {})).json().catch(() => null);
      const r = Array.isArray(acesso) ? acesso[0] : acesso;
      if (!r?.premium) return { status: 402, erro: `${NOME_PREMIUM[acao]} é do Premium.` };
    }
  }
  if (admin !== true && !cabeNoDia(id)) return { status: 429, erro: 'Você chegou no limite de uso da IA por hoje. Amanhã libera de novo.' };
  return { id };
}

/* por conta, nao por IP: o cabecalho do IP e quem chama que escreve,
   e a academia inteira sai pelo mesmo wi-fi */
const LIMITE = new Map();

function podePassar(id) {
  const agora = Date.now();
  const janela = 60_000;
  const max = 20;
  const reg = LIMITE.get(id) || [];
  const recentes = reg.filter((t) => agora - t < janela);
  if (recentes.length >= max) return false;
  recentes.push(agora);
  LIMITE.set(id, recentes);
  return true;
}

/* o app inteiro divide 100 pedidos por dia. Um treino falado são 2 usos (o
   áudio e a leitura): dá 6 treinos por dia. O que a Groq recusou não conta.
   shortcut: a conta fica na memória e zera ao publicar; passar pro banco se
   um dia houver mais de um servidor. */
const MAX_DIA = 12;
const USO_DIA = { dia: '', contas: new Map() };

function cabeNoDia(id) {
  const dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  if (USO_DIA.dia !== dia) { USO_DIA.dia = dia; USO_DIA.contas.clear(); }
  const usos = USO_DIA.contas.get(id) || 0;
  if (usos >= MAX_DIA) return false;
  USO_DIA.contas.set(id, usos + 1);
  return true;
}
const devolverUso = (id) => { if (USO_DIA.contas.get(id) > 0) USO_DIA.contas.set(id, USO_DIA.contas.get(id) - 1); };

/* ============================================================
   A COTA É DO APP INTEIRO

   A Groq conta por modelo: 100 pedidos por dia e 8.000 tokens por
   minuto no de texto, pra todo mundo junto. Passou do minuto, o servidor
   espera e tenta de novo. Acabou o dia, a voz vai pro modelo de reserva,
   que tem cota própria. As outras ações param antes, quando restam
   poucos pedidos, pra não faltar pro treino falado.
   ============================================================ */
const RESERVA_DA_VOZ = 30;
const ESPERA_MAX = 30_000;
const DO_DIA = /per day|\((tpd|rpd|asd)\)/i;
const RESTAM = new Map(); // modelo -> { n, limite, em }: o que a Groq disse na última resposta

function anotarCota(modelo, r) {
  const [n, limite] = ['remaining', 'limit'].map((x) => Number(r.headers?.get(`x-ratelimit-${x}-requests`) ?? NaN));
  if (n >= 0 && limite > 0) RESTAM.set(modelo, { n, limite, em: Date.now() });
}
/* a cota volta aos poucos ao longo do dia */
function restamHoje(modelo) {
  const u = RESTAM.get(modelo);
  return u ? u.n + ((Date.now() - u.em) / 86_400_000) * u.limite : Infinity;
}

/* corpo(modelo): o pedido pronto pra cada modelo, na ordem de preferência */
async function pedirGroq(url, modelos, corpo, { headers = {}, esperar = true } = {}) {
  const ate = Date.now() + ESPERA_MAX;
  let detalhe = '';
  for (const modelo of modelos) {
    for (;;) {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000), method: 'POST', headers, body: corpo(modelo) });
      anotarCota(modelo, r);
      if (r.status !== 429) return { r };
      detalhe = await r.text();
      const ms = (Number(r.headers?.get('retry-after')) || 5) * 1000;
      if (!esperar || DO_DIA.test(detalhe) || Date.now() + ms > ate) break;
      await new Promise((ok) => setTimeout(ok, ms));
    }
  }
  console.error('[ia] sem cota', modelos.join(), detalhe.slice(0, 200));
  return { cheia: semCota(detalhe) };
}
const semCota = (detalhe) => ({
  erro: DO_DIA.test(detalhe) ? 'A IA do app chegou no limite de uso por hoje. Amanhã libera de novo.' : 'Muita gente usando a IA agora. Espere um minuto e tente de novo.',
  detalhe: detalhe.slice(0, 400),
});

/* o treino falado com as listas cheias fica perto de 50 mil letras */
const MAX_PEDIDO = 60_000;

/* ============================================================
   TRANSCREVER O TREINO FALADO

   O app grava e manda o áudio (em base64, dentro do JSON); o
   Whisper grande da Groq transcreve em português, com a dica dos
   nomes da pessoa e das palavras do tatame. O que o Whisper
   inventa no silêncio sai em textoDaTranscricao (src/lib/voz.js).
   ============================================================ */
const WHISPER = 'https://api.groq.com/openai/v1/audio/transcriptions';
const EXTENSOES = new Set(['webm', 'mp4', 'm4a', 'ogg', 'wav', 'mp3']);

async function transcrever(p, key) {
  const audio = Buffer.from(String(p.audio || ''), 'base64');
  if (audio.length < 1000) return { status: 400, corpo: { erro: 'A gravação veio vazia.' } };
  if (audio.length > 6_000_000) return { status: 413, corpo: { erro: 'A gravação ficou grande demais. Grave em partes menores.' } };
  const ext = EXTENSOES.has(p.ext) ? p.ext : 'webm';
  const dica = String(p.dica || '').slice(0, 600);

  const form = (modelo) => {
    const f = new FormData();
    f.append('file', new Blob([audio], { type: String(p.tipo || `audio/${ext}`).split(';')[0] }), `treino.${ext}`);
    f.append('model', modelo);
    f.append('language', 'pt');
    f.append('temperature', '0');
    f.append('response_format', 'verbose_json');
    if (dica) f.append('prompt', dica);
    return f;
  };

  const { r, cheia } = await pedirGroq(WHISPER, ['whisper-large-v3', 'whisper-large-v3-turbo'], form, { headers: { Authorization: `Bearer ${key}` } });
  if (cheia) return { status: 429, corpo: cheia };
  if (!r.ok) {
    const t = await r.text();
    return { status: 502, corpo: { erro: 'A transcrição falhou.', detalhe: t.slice(0, 400) } };
  }
  const data = await r.json();
  return { status: 200, corpo: { ok: true, texto: textoDaTranscricao(data?.segments, data?.text, dica) } };
}

/* o formato que a Groq garante (modo estrito: todo campo é obrigatório).
   "quem fez" separado do "o quê": com ptsMeus e ptsDele a IA trocava os
   lados. conferirTreino (src/lib/voz.js) monta os campos que o app usa. */
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const varios = (items) => ({ type: 'array', items });
const [TXT, NUM] = [{ type: 'string' }, { type: 'integer' }];
const um = (...ids) => ({ type: 'string', enum: ids });
const FORMATO_TREINO = {
  type: 'json_schema',
  json_schema: {
    name: 'treino',
    strict: true,
    schema: obj({
      tipo: um('gi', 'nogi', 'drill', 'openmat', 'privada', 'competicao'),
      duracao: NUM, academia: TXT, professor: TXT, evento: TXT,
      colocacao: um('', 'ouro', 'prata', 'bronze', 'participou'),
      posicoes: varios(TXT),
      tecnicas: varios(obj({ nome: TXT, reps: NUM })),
      rolas: varios(obj({
        parceiro: TXT,
        duracao: NUM,
        eventos: varios(obj({
          quem: um('eu', 'outro'),
          acao: um('queda', 'raspagem', 'passagem', 'joelho', 'montada', 'costas', 'vantagem', 'finalizacao'),
          vezes: NUM,
          tecnica: TXT,
        })),
      })),
      nota: TXT,
    }),
  },
};

const PROMPTS = {
  /* cada palavra aqui conta: o app inteiro divide 8.000 tokens por minuto */
  ler_treino: (p) => {
    const texto = String(p.texto || '').slice(0, 6000);
    const nomes = (l, n) => (l || []).slice(0, n).map((x) => String(x).slice(0, 120));
    const gente = (l, n) => nomesDaFala(texto, nomes(l, n)).join(', ') || '-';
    return {
    modelo: MODELO_JSON,
    reserva: MODELO_RESERVA,
    json: true,
    esforco: 'low',
    temperatura: 0,
    /* a nota repete o relato, então a resposta cresce com ele */
    maxTokens: 1200 + Math.ceil(texto.length / 3),
    formato: FORMATO_TREINO,
    system: `Transforme o relato falado de um treino de jiu-jitsu em dados. A transcrição erra grafia e a pessoa se corrige: vale o sentido e a última versão. Não invente nada. O que não foi dito fica "" ou [].

tipo: gi (padrão) | nogi (sem kimono) | drill (só repetição, sem nenhum rola) | openmat (só se disser open mat ou treino livre) | privada (aula particular) | competicao (campeonato, copa, "competi").
duracao, do treino e do rola: em minutos, só se falar ("hora e meia" = 90). Não some nem estime: sem falar, 0.
evento: nome do campeonato. colocacao: ouro (campeão) | prata (vice) | bronze (terceiro) | participou (sem pódio).

Pessoas: "professor/mestre X", "aula do X" => professor. "na academia Z", "no CT Z" => academia. "rolei/lutei com Y", "peguei o Y" => parceiro.
- Só entra nome que foi dito. "o professor", "na academia" ou "quatro rolas" sem nome: "".
- Nome que soa como um cadastrado (Ismail = Ismael): escreva como no cadastro. Senão é gente nova: escreva como foi dito.

rolas: um item por rola ou luta, mesmo sem detalhe: "quatro rolas" = 4 itens, com eventos [] nos que sobram. Na competição parceiro é o adversário. Sem rola: [].
eventos: cada coisa entra UMA vez, só no rola em que aconteceu. "dois rolas com o Beto, ele me raspou no primeiro e no segundo eu passei" = 2 itens: o primeiro só com a raspagem, o segundo só com a passagem.
- quem: "eu" (quem relata) ou "outro" (o parceiro ou a parceira). "raspei ela", "passei", "peguei as costas" => eu. "ela me raspou", "ele me passou", "tomei queda" => outro.
- acao: queda (derrubar) | raspagem (raspar, inverter) | passagem (passar a guarda) | joelho (joelho na barriga) | montada | costas | vantagem (só se disser "vantagem") | finalizacao. Outra coisa não é evento.
- finalizacao: quem é quem FINALIZOU. "finalizei", "ele bateu" => eu. "ele me pegou de", "me finalizou", "fui finalizado" => outro.
- vezes: 1, ou quantas ele falou ("duas vezes" => 2).
- tecnica: como foi feito, sempre que ele disser: "passei de leg drag" => "Leg drag"; "raspei da X por trás" => "Raspagem de X-guard para trás"; "derrubei de single leg" => "Single leg". Na finalizacao, o golpe: se disse de onde saiu ("chave de braço dos cem quilos"), o nome dessa posição ("Armlock dos 100kg"); se não disse, só o golpe ("Armlock"), sem supor a posição.

Nome de técnica: copie INTEIRO do catálogo, com os parênteses, a opção mais simples que bate com a fala. Se nenhuma bate, escreva como foi dito.
tecnicas: o que o professor ensinou ou foi drillado, com reps (0 se não falar). O que aconteceu no rola não entra.
posicoes: a posição que foi tema da aula, pelo id ("aula de De La Riva" => de_la_riva; aula ou semana de passagem => passando; de queda => em_pe). Só quando a aula foi sobre a posição: técnica ensinada não vira posição, e o que houve no rola não é tema.
nota: o relato limpo em primeira pessoa, com o que sentiu e onde travou, sem repetir frase.`,
    user: `Relato: ${semBati(texto)}

Parceiros: ${gente(p.parceiros, 300)}
Professores: ${gente(p.professores, 50)}
Academias: ${gente(p.academias, 50)}
Catálogo: ${tecnicasDaFala(texto, [...nomes(p.tecnicas, 700), ...nomes(p.finalizacoes, 300)]).join('; ') || '-'}
Ids de posição: ${nomes(p.posicoes, 60).map((x) => x.split(':')[0]).join(' ') || '-'}`,
    };
  },

  autopreencher: (p) => ({
    modelo: MODELO_JSON,
    json: true,
    system:
      'Você é um professor experiente de Jiu-Jitsu brasileiro. Responda SOMENTE com JSON válido, sem markdown, sem crases, sem texto antes ou depois. ' +
      'Schema: {"nomePt":string,"nomeEn":string,"categoria":string,"origem":string,"destino":string,"faixaMin":"branca"|"azul"|"roxa"|"marrom"|"preta","modo":"gi"|"nogi"|"ambos","restricao":string,"detalhes":string,"confianca":0-1}. ' +
      'categoria DEVE ser exatamente uma destas: Quedas, Passagens, Raspagens, Estrangulamentos, Chaves articulares, Chaves de perna, Compressões, Escapadas, Transições, Retenção de guarda, Pegadas e controles, Defesas, Guardas e posições, Movimentos base. ' +
      'REGRA IMPORTANTE: se o nome for uma GUARDA ou POSIÇÃO (guarda aranha, X-guard, meia-guarda, montada, cem quilos, De La Riva, worm guard, tartaruga, ashi garami, 50/50, crucifixo...), a categoria é "Guardas e posições" — NUNCA "Pegadas e controles". ' +
      'Se for um movimento solo de deslocamento (fuga de quadril, ponte, rolamento, granby, sprawl), a categoria é "Movimentos base". ' +
      'origem e destino são OBRIGATÓRIOS e devem sair desta lista, escolhendo o mais próximo: ' +
      'De pé; Clinch; Pegada nas costas; Montada; Montada técnica; Crucifixo; Joelho na barriga; Cem quilos (por cima); Kesa gatame; Norte-sul; Meia-guarda por cima; Combatendo a guarda (por cima); Guarda fechada; Guarda aberta; Meia-guarda; Meia-guarda profunda; Guarda borboleta; De La Riva; De La Riva invertida; Guarda aranha; Guarda laçada (lasso); X-guard; Single leg X; Guarda sentada; Z-guard; Guarda 50/50; Ashi garami; Saddle; Tartaruga; Sob a meia-guarda; Sob os cem quilos; Sob o norte-sul; Sob o joelho na barriga; Sob a montada; Costas entregues; Finalização. ' +
      'Para uma GUARDA, origem e destino são a própria guarda. Para uma FINALIZAÇÃO, destino é "Finalização". ' +
      'faixaMin segue a regra IBJJF: chave de pé reta = branca; chave de pulso = azul; heel hook, toe hold, kneebar, calf slicer, bicep slicer, twister = marrom. Guardas e posições são sempre "branca" (estudar é livre). ' +
      'detalhes deve ter 2 a 4 frases com os pontos-chave da execução, em português do Brasil, tom direto de professor. ' +
      'restricao: aviso curto sobre legalidade, ou string vazia.',
    user: `Técnica ou posição: "${p.nome}". Contexto do praticante: faixa ${p.faixa || 'branca'}.`,
  }),

  analisar: (p) => ({
    modelo: MODELO_JSON,
    json: true,
    system:
      'Você é um professor de Jiu-Jitsu analisando o diário de treino de um aluno. Responda SOMENTE JSON válido. ' +
      'Schema: {"leitura":string,"focos":[{"titulo":string,"porque":string,"comoTreinar":string}],"pergunta":string}. ' +
      'leitura: 2-3 frases resumindo o que os números mostram. focos: 2 a 3 itens. ' +
      'comoTreinar deve sugerir sparring posicional concreto. pergunta: uma pergunta pro aluno levar ao professor dele. ' +
      'Português do Brasil, tom de professor direto e encorajador, sem enrolação. Nunca invente dados que não estão no resumo.',
    user: `Resumo do aluno (faixa ${p.faixa || 'branca'}):\n${JSON.stringify(p.resumo)}`,
  }),

  /* ------------------------------------------------------------
     Até 6 vídeos por chamada. A resposta passa por
     src/lib/classificar.js antes de ir pro banco: id fora da lista
     é jogado fora, e a certeza dela não é a última palavra.
     ------------------------------------------------------------ */
  classificar_videos: (p) => ({
    modelo: MODELO_JSON,
    json: true,
    esforco: 'low',
    maxTokens: 4000,
    system:
`Você classifica aulas de jiu-jitsu brasileiro do canal Neuro Jitsu, que ensina a lógica do jiu-jitsu, a maioria pra faixa branca e azul.
Pra cada vídeo você recebe título, descrição do YouTube, etiquetas e duração. Diga o que ele ensina usando SÓ os ids das listas. Id fora da lista é descartado.

POSIÇÕES, no formato "posicao:lado". O lado é o de QUEM ASSISTE e vai usar a aula:
- baixo = quem está embaixo ou joga guarda. "cem:baixo" ensina sair ou defender embaixo do 100kg; "guarda_fechada:baixo" ensina quem joga a guarda.
- cima = quem está por cima ou tenta passar. "cem:cima" ensina controlar no 100kg; "guarda_fechada:cima" ensina abrir e passar a guarda fechada.
- neutro = vale pros dois lados, ou a posição não tem lado (em pé, 50/50).
Só marque posição que o vídeo trata. Aula de conceito geral pode ficar sem posição.
${lista(POSICOES)}

ATAQUE OU DEFESA. É o que mais importa: o app manda "como sair do mata-leão" pra quem bate de mata-leão e "como atacar" pra quem quer aprender.
- Aula de sair, defender, escapar, evitar, não deixar, "o que fazer quando ele pega / monta / passa / está nas suas costas": habilidades com "escapada" e/ou "defesa", e o lado é "baixo" (de quem está sofrendo). Não marque "finalizacao", "estrangulamento" nem "articular" em aula que só ensina a se defender: o golpe que ela ensina a defender vai em tecnicas.
- Aula de atacar, aplicar, pegar, chegar, manter, controlar: as habilidades do ataque, e lado "cima" nas posições de domínio.
- Costas, montada, cem (100kg), joelho_barriga e norte_sul quase nunca são "neutro": quem ataca ou controla está por cima, quem sai ou defende está por baixo. "neutro" ali só pra aula de lógica geral que trata os dois lados.
- Queda: dar queda => habilidades ["queda"], posicoes ["em_pe:neutro"]. Evitar ou defender queda (sprawl, base, não ser derrubado, defesa de single leg) => habilidades ["defesa","queda"], posicoes ["em_pe:neutro"].
- "100kg" de peso do corpo (emagrecer, dieta, balança) não é a posição.
- "saindo" no meio do título é de onde o golpe sai ("Triângulo saindo das costas" é ataque das costas), não fuga.
- tecnicas: só a técnica que a aula ensina a fazer ou a defender. Técnica citada de passagem não entra.

HABILIDADES (uma ou mais):
${lista(HABILIDADES)}

FORMATO (um só):
${lista(FORMATOS, true)}

NÍVEL (um só, ou null se não der pra saber):
${lista(NIVEIS, true)}

SITUAÇÕES de quem assiste. Marque sempre que o título ou a descrição tocar no problema (força, peso, gás, não saber o que fazer, esquecer a técnica, competir):
${lista(SITUACOES, true)}

TÉCNICAS: as que o título ou a descrição citam pelo nome, como se fala no tatame ("armlock", "triângulo", "kimura", "arm drag", "raspagem de tesoura"). Não invente técnica que não foi citada.

QUASE TODO SHORT VEM SEM DESCRIÇÃO. Quando o título já diz o assunto, classifique pelo título e dê certeza alta. Hashtag (#bjj, #jiujitsu) não é assunto.
Exemplos:
"Como sair da 100kg #bjj" => posicoes ["cem:baixo"], habilidades ["escapada","defesa"], formato "tecnica", certeza 0.8
"O que fazer quando pegam suas costas" => posicoes ["costas:baixo"], habilidades ["escapada","defesa"], tecnicas ["mata-leão"], formato "tecnica", certeza 0.85
"3 estrangulamentos nas costas" => posicoes ["costas:cima"], habilidades ["estrangulamento","finalizacao"], formato "tecnica", certeza 0.85
"Como não tomar queda na competição" => posicoes ["em_pe:neutro"], habilidades ["defesa","queda"], formato "tecnica", certeza 0.8
"A lógica da raspagem tesourinha" => posicoes ["guarda_fechada:baixo"], habilidades ["raspagem"], formato "conceito", tecnicas ["raspagem de tesoura"], certeza 0.85
"Jiu-jitsu sem força: aprenda isso" => habilidades ["fisico"], formato "conceito", situacoes ["menos_forca"], certeza 0.8
"Como lutar contra alguém mais pesado" => formato "conceito", situacoes ["contra_pesado"], certeza 0.8

certeza: de 0 a 1. Abaixo de 0.6 só quando nem o título nem a descrição dizem o assunto (só uma data, "testando", pedido de comentário). Aí deixe as listas vazias e diga a dúvida em uma frase em "duvida".

Responda SOMENTE JSON, com um item por vídeo recebido, na mesma ordem:
{"videos":[{"id":"...","posicoes":["cem:baixo"],"habilidades":["escapada"],"formato":"tecnica","nivel":"fundamento","situacoes":[],"tecnicas":["fuga de quadril"],"certeza":0.85,"duvida":""}]}`,
    user: JSON.stringify((p.videos || []).slice(0, 6).map((v) => ({
      id: v.id,
      titulo: String(v.titulo || '').slice(0, 200),
      descricao: String(v.descricao || '').slice(0, 700),
      etiquetas: (v.tags || []).slice(0, 12),
      duracao_segundos: v.duracao,
    }))),
  }),

};

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });

  const key = process.env.GROQ_API_KEY;
  if (!key) {
    return res.status(503).json({
      erro: 'IA não configurada.',
      dica: 'Adicione GROQ_API_KEY nas variáveis de ambiente da hospedagem e faça um novo deploy.',
    });
  }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const { acao, ...params } = body || {};

  const build = PROMPTS[acao];
  if (!build && acao !== 'transcrever' && acao !== 'cota') return res.status(400).json({ erro: `Ação desconhecida: ${acao}` });

  /* o Supabase não respondeu: ninguém passa, e a pessoa recebe um aviso */
  const barrado = await barrar(acao, req).catch((e) => {
    console.error('[ia] conta', e);
    return { status: 503, erro: 'Não consegui conferir a sua conta agora. Tente de novo.' };
  });
  if (barrado.erro) return res.status(barrado.status).json({ erro: barrado.erro });
  const falhou = (status, corpo) => { devolverUso(barrado.id); return res.status(status).json(corpo); };

  /* o painel de limites: não gasta pedido da Groq */
  if (acao === 'cota') {
    return res.status(200).json({
      modelos: [...RESTAM].map(([modelo, { limite }]) => ({ modelo, limite, restam: Math.min(limite, Math.floor(restamHoje(modelo))) })),
    });
  }

  if (acao === 'transcrever') {
    try {
      const { status, corpo } = await transcrever(params, key);
      return status === 200 ? res.status(200).json(corpo) : falhou(status, corpo);
    } catch (e) {
      return falhou(500, { erro: 'Falha ao transcrever.', detalhe: String(e?.message || e) });
    }
  }

  if (params.nome) params.nome = String(params.nome).slice(0, 150);
  const cfg = build(params);
  if (cfg.user.length > MAX_PEDIDO) return falhou(413, { erro: 'Texto grande demais pra IA. Mande um pedaço menor.' });
  if (acao !== 'ler_treino' && restamHoje(cfg.modelo) < RESERVA_DA_VOZ) return falhou(429, semCota('per day'));

  try {
    const { r, cheia } = await pedirGroq(GROQ, [cfg.modelo, cfg.reserva].filter(Boolean), (model) => JSON.stringify({
      model,
      temperature: cfg.temperatura ?? (cfg.json ? 0.3 : 0.4),
      max_tokens: cfg.maxTokens || 1800,
      ...(cfg.esforco ? { reasoning_effort: cfg.esforco } : {}),
      messages: [
        { role: 'system', content: cfg.system },
        { role: 'user', content: cfg.user },
      ],
      ...(cfg.json ? { response_format: cfg.formato || { type: 'json_object' } } : {}),
    }), {
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      esperar: acao !== 'classificar_videos', // a esteira do acervo espera sozinha
    });
    /* 429 passa como 429: a esteira espera e tenta de novo, em vez de
       marcar o vídeo como erro */
    if (cheia) return falhou(429, cheia);

    if (!r.ok) {
      const t = await r.text();
      return falhou(502, { erro: 'A Groq recusou a chamada.', detalhe: t.slice(0, 400) });
    }

    const data = await r.json();
    const blocos = data?.choices?.[0]?.message?.content || '';
    const texto = String(blocos).replace(/```json|```/g, '').trim();

    if (cfg.json) {
      try {
        const dados = JSON.parse(texto);
        return res.status(200).json({ ok: true, dados: acao === 'ler_treino' ? conferirTreino(dados, params) : dados });
      } catch {
        return res.status(200).json({ ok: true, texto, aviso: 'A IA não devolveu JSON válido.' });
      }
    }
    return res.status(200).json({ ok: true, texto });
  } catch (e) {
    return falhou(500, { erro: 'Falha ao falar com a IA.', detalhe: String(e?.message || e) });
  }
}
