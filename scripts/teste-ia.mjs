import { register } from 'node:module';
register('./como-vite.mjs', import.meta.url);
/* ============================================================
   QUEM PODE USAR A IA

   O /api/ia paga a Groq. Sem conta, ninguém usa; a Análise IA é
   do premium quando a cobrança está ligada; classificar vídeo é
   de quem administra. O Supabase e a Groq são de mentira aqui:
   o que se testa é a porta, não a resposta da IA.
   ============================================================ */
process.env.GROQ_API_KEY = 'teste';
process.env.VITE_SUPABASE_URL = 'https://supa.teste';
process.env.VITE_SUPABASE_ANON_KEY = 'anon';

let cobranca = false;
let enviado = null; /* o que foi pro Whisper */
let pedido = ''; /* o que foi pra IA de texto */
let cota = null; /* (modelo) => resposta da Groq sem cota, ou null pra atender */
const modelos = []; /* os que a Groq recebeu, em ordem */
globalThis.fetch = async (url, opts = {}) => {
  const token = String(opts.headers?.Authorization || '').replace('Bearer ', '');
  const json = (corpo, ok = true) => ({ ok, status: ok ? 200 : 401, json: async () => corpo, text: async () => JSON.stringify(corpo) });
  if (url.includes('/auth/v1/user')) return json({ id: token }, ['aluno', 'premium', 'admin', 'insistente', 'loop', 'livro', 'cota', 'cota2'].includes(token));
  if (url.includes('/rpc/sou_admin')) return json(token === 'admin');
  if (url.includes('/rest/v1/chave')) return json([{ ligada: cobranca }]);
  if (url.includes('/rpc/meu_acesso')) return json([{ premium: token === 'premium' }]);
  if (url.includes('groq.com')) {
    const modelo = typeof opts.body === 'string' ? JSON.parse(opts.body).model : opts.body.get('model');
    modelos.push(modelo);
    const r = cota?.(modelo);
    if (r) return r;
  }
  if (url.includes('audio/transcriptions')) {
    enviado = opts.body;
    return json({ text: 'x', segments: [{ text: ' Rolei com o Maurício.' }, { text: ' Legendas pela comunidade Amara.org' }] });
  }
  if (url.includes('groq.com')) pedido = JSON.parse(opts.body).messages.map((m) => m.content).join('');
  if (url.includes('groq.com')) return json({ choices: [{ message: { content: '{"ok":1}' } }] });
  throw new Error(`fetch inesperado: ${url}`);
};

const { default: handler } = await import('../api/ia.js');

let ip = 0;
let corpo = null;
async function chamar(acao, token, extra = {}) {
  let status = 0;
  const res = { status(s) { status = s; return this; }, json(c) { corpo = c; return this; }, end() { return this; } };
  ip++; /* cada chamada diz vir de um IP diferente: o limite é por conta e não pode cair nessa */
  await handler({
    method: 'POST',
    headers: { 'x-forwarded-for': `10.0.0.${ip}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: { acao, texto: 'x', nome: 'x', resumo: {}, videos: [], ...extra },
  }, res);
  return status;
}

let falhas = 0;
const ok = (nome, real, esperado) => {
  const bom = real === esperado;
  if (!bom) falhas++;
  console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : ` (veio ${real}, esperava ${esperado})`}`);
};

ok('o teste de "IA ligada" continua respondendo 400', await chamar('__ping'), 400);
ok('sem conta, a IA não atende', await chamar('ler_treino'), 401);
ok('token inventado não passa', await chamar('ler_treino', 'falso'), 401);
ok('aluno logado lê o treino falado', await chamar('ler_treino', 'aluno'), 200);
ok('ação que saiu do app não existe mais', await chamar('revisar_dieta', 'aluno'), 400);

cobranca = false;
ok('cobrança desligada: Análise IA pra quem tem conta', await chamar('analisar', 'aluno'), 200);
cobranca = true;
ok('cobrança ligada: Análise IA barra quem não assina', await chamar('analisar', 'aluno'), 402);
ok('cobrança ligada: assinante usa', await chamar('analisar', 'premium'), 200);
ok('cobrança ligada: admin usa', await chamar('analisar', 'admin'), 200);

let ultimo;
for (let i = 0; i < 21; i++) ultimo = await chamar('autopreencher', 'insistente');
ok('a 21ª chamada da mesma conta no minuto é barrada, mesmo trocando de IP', ultimo, 429);
ok('e as outras contas seguem usando', await chamar('analisar', 'premium'), 200);

/* o teto por dia: o relógio anda 1 minuto por chamada, pra não cair no limite do minuto */
const relogio = Date.now;
let andou = 0;
Date.now = () => relogio() + andou;
const emLoop = async (quem, acao) => { let certas = 0; for (let i = 0; i < 65; i++) { andou += 61_000; if (await chamar(acao, quem) === 200) certas++; } return certas; };
ok('a mesma conta usa a IA 12 vezes no dia, e para', await emLoop('loop', 'autopreencher'), 12);
ok('e o aviso diz que é o limite do dia', /por hoje/.test(corpo.erro), true);
ok('admin não tem teto por dia', await emLoop('admin', 'classificar_videos'), 65);
Date.now = relogio;

cobranca = false;
const livro = 'x'.repeat(200_000);
ok('um livro no resumo não vai pra Groq', await chamar('analisar', 'livro', { resumo: { livro } }), 413);
ok('um livro escondido na lista de técnicas também não', await chamar('ler_treino', 'livro', { tecnicas: [livro] }) === 200 && pedido.length < 7000, true);
ok('nome gigante é cortado e segue', await chamar('autopreencher', 'livro', { nome: livro }), 200);
ok('diário cheio de verdade passa', await chamar('ler_treino', 'livro', {
  texto: 'x'.repeat(6000), tecnicas: Array(900).fill('Raspagem da meia-guarda profunda'), parceiros: Array(300).fill('Joao da Silva Pereira'),
  finalizacoes: Array(300).fill('Estrangulamento com a lapela'), posicoes: Array(60).fill('meia-guarda: Meia-guarda profunda'),
}), 200);

const { SEED } = await import('../src/db/seed.js');
await chamar('ler_treino', 'livro', { texto: 'Rolei com o Ismael, passei no toureando e bati de armlock da montada.', tecnicas: SEED.techniques.map((t) => t.pt), parceiros: ['Ismael', 'Lucas'] });
ok('com a biblioteca inteira, vai pra IA só o que tem a ver com a fala',
  [pedido.length < 7500, pedido.includes('Passagem toureando'), pedido.includes('Lucas'), pedido.includes('Berimbolo')].join(), 'true,true,false,false');

/* registrar falando é do Premium, a transcrição e a leitura */
cobranca = true;
const audio = Buffer.alloc(4000, 7).toString('base64');
ok('cobrança ligada: transcrever barra quem não assina', await chamar('transcrever', 'aluno', { audio }), 402);
ok('cobrança ligada: ler o treino falado barra quem não assina', await chamar('ler_treino', 'aluno'), 402);
ok('cobrança ligada: assinante transcreve', await chamar('transcrever', 'premium', { audio, ext: 'mp4', tipo: 'audio/mp4', dica: 'Treino de jiu-jitsu.' }), 200);
ok('o áudio vai pro Whisper grande, em português, com a dica', [enviado?.get('model'), enviado?.get('language'), enviado?.get('prompt'), enviado?.get('file')?.name].join('|'),
  'whisper-large-v3|pt|Treino de jiu-jitsu.|treino.mp4');
ok('a legenda que o Whisper inventa não chega no app', corpo?.texto, 'Rolei com o Maurício.');
ok('gravação vazia não vai pra Groq', await chamar('transcrever', 'premium', { audio: '' }), 400);
cobranca = false;
ok('cobrança desligada: quem tem conta transcreve', await chamar('transcrever', 'aluno', { audio }), 200);
ok('sem conta, não transcreve', await chamar('transcrever', null, { audio }), 401);

ok('classificar vídeo: aluno não', await chamar('classificar_videos', 'aluno'), 403);
ok('classificar vídeo: admin sim', await chamar('classificar_videos', 'admin'), 200);

/* ---------- a cota é do app inteiro ---------- */
const cheia = (texto, seg = 0.01) => new Response(JSON.stringify({ error: { message: texto } }), { status: 429, headers: { 'retry-after': String(seg) } });
const DIA = 'Rate limit reached on requests per day (RPD): Limit 100';
const MINUTO = 'Rate limit reached on tokens per minute (TPM): Limit 8000';
const [GRANDE, PEQUENO] = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
const comCota = async (fn, ...args) => { cota = fn; modelos.length = 0; const s = await chamar(...args); cota = null; return s; };

let vez = 0;
ok('passou do minuto: o servidor espera e tenta de novo', [await comCota(() => (vez++ < 2 ? cheia(MINUTO) : null), 'ler_treino', 'cota'), ...modelos].join(), [200, GRANDE, GRANDE, GRANDE].join());
ok('espera longa demais: vai pro modelo de reserva', [await comCota((m) => (m === GRANDE ? cheia(MINUTO, 50) : null), 'ler_treino', 'cota'), ...modelos].join(), [200, GRANDE, PEQUENO].join());
ok('acabou o dia: a voz vai pro modelo de reserva', [await comCota((m) => (m === GRANDE ? cheia(DIA) : null), 'ler_treino', 'cota'), ...modelos].join(), [200, GRANDE, PEQUENO].join());
ok('o áudio também', [await comCota((m) => (m === 'whisper-large-v3' ? cheia(DIA) : null), 'transcrever', 'cota', { audio }), ...modelos].join(), '200,whisper-large-v3,whisper-large-v3-turbo');
ok('a análise não gasta a reserva da voz', [await comCota(() => cheia(DIA), 'analisar', 'cota'), ...modelos].join(), [429, GRANDE].join());
let recusas = 0;
for (let i = 0; i < 15; i++) if (await comCota(() => cheia(DIA), 'ler_treino', 'cota2') === 429) recusas++;
ok('sem cota nenhuma, a mensagem diz que é o limite de hoje', /limite de uso por hoje/.test(corpo.erro), true);
ok('e o que a Groq recusou não conta no limite da pessoa', [recusas, await chamar('ler_treino', 'cota2')].join(), '15,200');
ok('a esteira do acervo não espera no servidor e lê o motivo', [await comCota(() => cheia(MINUTO), 'classificar_videos', 'admin'), modelos.length, /per minute/.test(corpo.detalhe)].join(), '429,1,true');
const restam = (n) => () => new Response('{"choices":[{"message":{"content":"{}"}}]}', { headers: { 'x-ratelimit-remaining-requests': String(n), 'x-ratelimit-limit-requests': '100' } });
await comCota(restam(12), 'ler_treino', 'cota');
ok('aluno não vê a cota do app', await chamar('cota', 'aluno'), 403);
modelos.length = 0;
ok('o admin vê o que resta, sem gastar pedido', [await chamar('cota', 'admin'), modelos.length, corpo.modelos.some((m) => m.restam === 12 && m.limite === 100)].join(), '200,0,true');
ok('restam poucos: a análise para antes, a voz continua', [await comCota(null, 'analisar', 'premium'), modelos.length, await chamar('ler_treino', 'cota')].join(), '429,0,200');
andou = 6 * 3600_000; Date.now = () => relogio() + andou;
ok('a cota volta aos poucos: 6 horas depois a análise volta', await chamar('analisar', 'premium'), 200);
Date.now = relogio;

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
