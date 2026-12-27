/* Vercel Function — /api/ia
   A chave da Groq fica AQUI, no servidor. Nunca vai pro navegador.
   Configure na Vercel: Settings > Environment Variables > GROQ_API_KEY

   Ações:
   - validar_tecnica : usa busca web real (groq/compound) pra checar regra IBJJF
   - autopreencher   : preenche os campos da técnica só pelo nome
   - analisar        : lê o resumo do diário e sugere foco
   - transcrever     : o áudio do treino falado vira texto (Whisper)
   - ler_treino      : transforma o treino falado em dados
   - classificar_videos : diz o que cada vídeo do acervo ensina, no
                          vocabulário de src/lib/vocab.js
*/

import { POSICOES, HABILIDADES, FORMATOS, NIVEIS, SITUACOES } from '../src/lib/vocab.js';
import { textoDaTranscricao } from '../src/lib/voz.js';

const GROQ = 'https://api.groq.com/openai/v1/chat/completions';

/* a lista que a IA pode usar, no formato "id (nome)" ou "id: descrição" */
const lista = (itens, comDesc = false) =>
  itens.map((x) => (comDesc && x.desc ? `${x.id}: ${x.desc}` : `${x.id} (${x.nome})`)).join('\n');

const MODELO_JSON = 'openai/gpt-oss-120b';
const MODELO_WEB = 'groq/compound';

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
  if (acao === 'classificar_videos' && admin !== true) return { status: 403, erro: 'Só quem administra classifica vídeo.' };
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
  return null;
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

/* sem teto por dia, uma conta em loop gasta a cota da Groq de todo mundo.
   shortcut: a conta fica na memória e zera ao publicar; passar pro banco se
   um dia houver mais de um servidor. */
const MAX_DIA = 60;
const USO_DIA = { dia: '', contas: new Map() };

function cabeNoDia(id) {
  const dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  if (USO_DIA.dia !== dia) { USO_DIA.dia = dia; USO_DIA.contas.clear(); }
  const usos = USO_DIA.contas.get(id) || 0;
  if (usos >= MAX_DIA) return false;
  USO_DIA.contas.set(id, usos + 1);
  return true;
}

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

  const form = new FormData();
  form.append('file', new Blob([audio], { type: String(p.tipo || `audio/${ext}`).split(';')[0] }), `treino.${ext}`);
  form.append('model', 'whisper-large-v3');
  form.append('language', 'pt');
  form.append('temperature', '0');
  form.append('response_format', 'verbose_json');
  if (dica) form.append('prompt', dica);

  const r = await fetch(WHISPER, { signal: AbortSignal.timeout(60000), method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  if (!r.ok) {
    const t = await r.text();
    return { status: r.status === 429 ? 429 : 502, corpo: { erro: 'A transcrição falhou.', detalhe: t.slice(0, 400) } };
  }
  const data = await r.json();
  return { status: 200, corpo: { ok: true, texto: textoDaTranscricao(data?.segments, data?.text, dica) } };
}

const PROMPTS = {
  ler_treino: (p) => ({
    modelo: MODELO_JSON,
    json: true,
    system: `Você lê o relato falado de um treino de jiu-jitsu brasileiro e transforma em dados.

A pessoa fala de forma natural, com pausa, repetição e correção ("não, foi o Ismael"). A transcrição
pode vir com erro de grafia. Entenda o sentido, não a letra. Vale a última versão do que ela disse.

Devolva SOMENTE o JSON, sem texto antes ou depois:
{
  "duracao": 60,
  "tipo": "gi",
  "academia": "nome ou vazio",
  "professor": "nome ou vazio",
  "evento": "nome do campeonato ou vazio",
  "colocacao": "ouro, prata, bronze, participou ou vazio",
  "posicoes": ["de_la_riva"],
  "tecnicas": [{ "nome": "Raspagem de gancho", "reps": 0 }],
  "nota": "o relato limpo, em primeira pessoa, sem repetição",
  "rolas": [
    {
      "parceiro": "nome ou vazio",
      "duracao": 5,
      "ptsMeus": ["queda", "passagem", "montada"],
      "ptsDele": ["raspagem"],
      "tecMeus": { "passagem": ["Passagem toureando"] },
      "tecDele": {},
      "vantMinhas": 0,
      "vantDele": 0,
      "subsAplicadas": [],
      "subsSofridas": ["Armlock da guarda fechada"]
    }
  ]
}

REGRAS DE INTERPRETAÇÃO

Tipo do treino (um só):
- gi: aula com kimono. É o padrão quando não falar.
- nogi: "sem kimono", "no gi", "de rash guard".
- drill: o treino INTEIRO foi repetição de técnica, sem rola. Se teve rola, é gi ou nogi.
- openmat: "open mat", "treino livre", sem aula.
- privada: "aula particular", "particular", "aula privada".
- competicao: "campeonato", "competi", "torneio", "lutei no", "copa".

Quem é quem:
- "treinei com o professor X", "aula do X", "o mestre X", "o sensei X" => professor
- "na academia Z", "lá na Z", "no CT Z" => academia
- "rolei com Y", "lutei com Y", "peguei o Y", "caí com o Y", "fiz um rola com o Y" => parceiro daquele rola
- Na competição, cada luta é um rola e "parceiro" é o nome do adversário.
- Se o nome estiver nas listas de cadastrados, use exatamente como está lá, mesmo que a fala tenha
  escrito diferente ("ismail", "ysmael" => "Ismael").
- Nome que não está na lista é gente nova: devolva como foi falado, com a primeira letra maiúscula.
- Nunca troque um nome por outro parecido que é de outra pessoa.
- A mesma pessoa não é professor e parceiro ao mesmo tempo, a menos que a fala diga que rolou com o professor.
- Cada parceiro citado é um rola diferente, a menos que a fala diga vários com a mesma pessoa ("dois rolas com o Marcão" => 2 rolas).

O que ele fez (ptsMeus) e o que sofreu (ptsDele), um item por vez que aconteceu:
- ids válidos, exatamente estes: queda, raspagem, joelho, passagem, montada, costas
- "ganhei a queda", "derrubei", "botei pra baixo" => ptsMeus: queda
- "raspei ele", "inverti" => ptsMeus: raspagem
- "passei a guarda", "passei por cima" => ptsMeus: passagem
- "joelho na barriga", "botei o joelho" => ptsMeus: joelho
- "cheguei na montada", "montei nele" => ptsMeus: montada
- "peguei as costas", "pus os ganchos" => ptsMeus: costas
- "tomei uma raspagem", "ele me raspou" => ptsDele: raspagem
- "ele me passou", "passou minha guarda" => ptsDele: passagem
- "ele me derrubou", "tomei queda" => ptsDele: queda
- "ele me montou", "pegou minhas costas" => ptsDele: montada / costas
- "duas vezes" => o item aparece duas vezes.
- "vantagem" => conte em vantMinhas ou vantDele.
- Se a pessoa disser COMO fez o ponto, ponha a técnica em tecMeus (ou tecDele), com a chave do ponto:
  "raspei da X por trás" => tecMeus: { "raspagem": ["Raspagem de X-guard para trás"] };
  "passei no toureando" => tecMeus: { "passagem": ["Passagem toureando"] }.
  Só com nome EXATO da lista de técnicas. Se não tiver certeza de qual é, deixe de fora: o ponto já vale.

Finalizações:
- "finalizei", "peguei de", "bateu pra mim", "fiz ele bater" => subsAplicadas
- "fui finalizado", "bati", "tomei um", "ele me pegou de" => subsSofridas
- Use o nome EXATO da lista de finalizações quando reconhecer ("mata leão" => "Mata-leão").
  Se não reconhecer, use como foi falado.
- O mesmo golpe tem uma versão por posição ("Armlock da montada", "Armlock dos 100kg").
  "Chave de braço" é o mesmo que armlock.
  Quando a pessoa disser de onde saiu ("armlock da montada"), use a versão daquela posição.
  Quando NÃO disser, devolva só o nome do golpe como foi falado ("Armlock", "Kimura"): o app escolhe
  a posição pelo resto do rola. Nunca invente a posição.
- Cada finalização que aconteceu é um item: "finalizei ele duas vezes de triângulo" => o item duas vezes.

Posição da aula (posicoes):
- O tema da aula: "a aula foi de De La Riva", "semana de guarda X", "treinamos passagem" => o id da
  posição, exatamente como na lista de posições. Pode ser mais de uma. Vazio quando não falar.
- Posição não é técnica: "De La Riva", "Guarda X", "Montada" vão em posicoes, não em tecnicas.

Técnicas da aula (tecnicas):
- O que o professor passou na aula ou o que foi drillado: "a aula foi de raspagem de gancho",
  "drillei armlock da guarda 50 vezes" => { "nome": "...", "reps": 50 }.
- Use o nome EXATO da lista de técnicas quando reconhecer. reps é 0 quando não falar.
- Finalização que aconteceu no rola não entra aqui.

Duração:
- Se não falar, use 60 para treino e 5 para cada rola (6 na competição).
- "uma hora" = 60, "hora e meia" = 90, "duas horas" = 120.

Competição:
- evento: o nome do campeonato, se falar.
- colocacao: "fui campeão", "ouro" => ouro; "vice", "prata" => prata; "bronze", "terceiro" => bronze;
  "não subi no pódio", "perdi na primeira" => participou.

A nota:
- Reescreva o relato de forma limpa e em primeira pessoa, mantendo o que a pessoa sentiu e onde travou.
- NUNCA repita frases. Se a transcrição veio com eco, escreva uma vez só.
- Não invente nada que não foi dito.

Se não conseguir identificar nenhum rola, devolva "rolas": [].`,
    user: `Relato falado:
${String(p.texto || '').slice(0, 6000)}

Parceiros cadastrados: ${(p.parceiros || []).slice(0, 300).join(', ') || 'nenhum'}
Professores cadastrados: ${(p.professores || []).slice(0, 50).join(', ') || 'nenhum'}
Academias cadastradas: ${(p.academias || []).slice(0, 50).join(', ') || 'nenhuma'}
Finalizações conhecidas: ${(p.finalizacoes || []).slice(0, 300).join(', ')}
Técnicas conhecidas: ${(p.tecnicas || []).slice(0, 700).join(', ')}
Posições (id: nome): ${(p.posicoes || []).slice(0, 60).join('; ') || 'nenhuma'}`,
  }),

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

  validar_tecnica: (p) => ({
    modelo: MODELO_WEB,
    json: false,
    system:
      'Você é um árbitro e professor de Jiu-Jitsu. Consulte as regras atuais da IBJJF na web quando precisar. ' +
      'Responda em português do Brasil, no máximo 4 frases, tom direto. ' +
      'Comece com um veredito em MAIÚSCULA: LEGAL, ILEGAL ou ATENÇÃO. Depois explique por quê e cite a fonte encontrada.',
    user: `Um praticante FAIXA ${String(p.faixa || 'branca').toUpperCase()} cadastrou a técnica "${p.nome}" ${p.modo === 'nogi' ? 'para No-Gi' : p.modo === 'gi' ? 'para Gi' : '(gi e no-gi)'}. Essa técnica é permitida para essa faixa nas regras atuais da IBJJF? Se for uma chave de perna, seja bem específico.`,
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
  if (!build && acao !== 'transcrever') return res.status(400).json({ erro: `Ação desconhecida: ${acao}` });

  /* o Supabase não respondeu: ninguém passa, e a pessoa recebe um aviso */
  const barrado = await barrar(acao, req).catch((e) => {
    console.error('[ia] conta', e);
    return { status: 503, erro: 'Não consegui conferir a sua conta agora. Tente de novo.' };
  });
  if (barrado) return res.status(barrado.status).json({ erro: barrado.erro });

  if (acao === 'transcrever') {
    try {
      const { status, corpo } = await transcrever(params, key);
      return res.status(status).json(corpo);
    } catch (e) {
      return res.status(500).json({ erro: 'Falha ao transcrever.', detalhe: String(e?.message || e) });
    }
  }

  if (params.nome) params.nome = String(params.nome).slice(0, 150);
  const cfg = build(params);
  if (cfg.user.length > MAX_PEDIDO) return res.status(413).json({ erro: 'Texto grande demais pra IA. Mande um pedaço menor.' });

  try {
    const r = await fetch(GROQ, {
      signal: AbortSignal.timeout(60000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: cfg.modelo,
        temperature: cfg.json ? 0.3 : 0.4,
        max_tokens: cfg.maxTokens || 1800,
        ...(cfg.esforco ? { reasoning_effort: cfg.esforco } : {}),
        messages: [
          { role: 'system', content: cfg.system },
          { role: 'user', content: cfg.user },
        ],
        ...(cfg.json ? { response_format: { type: 'json_object' } } : {}),
      }),
    });

    if (!r.ok) {
      const t = await r.text();
      /* 429 passa como 429: a esteira do acervo espera e tenta de
         novo, em vez de marcar o vídeo como erro */
      return res.status(r.status === 429 ? 429 : 502).json({ erro: 'A Groq recusou a chamada.', detalhe: t.slice(0, 400) });
    }

    const data = await r.json();
    const blocos = data?.choices?.[0]?.message?.content || '';
    const texto = String(blocos).replace(/```json|```/g, '').trim();

    if (cfg.json) {
      try {
        return res.status(200).json({ ok: true, dados: JSON.parse(texto) });
      } catch {
        return res.status(200).json({ ok: true, texto, aviso: 'A IA não devolveu JSON válido.' });
      }
    }
    return res.status(200).json({ ok: true, texto });
  } catch (e) {
    return res.status(500).json({ erro: 'Falha ao falar com a IA.', detalhe: String(e?.message || e) });
  }
}
