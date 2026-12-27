import { register } from 'node:module';
import 'fake-indexeddb/auto';

/* ============================================================
   FALHOU, A PESSOA FICA SABENDO

   O servidor recusou e o app dizia "foto tirada", "notificações
   desligadas" ou "conta apagada", com o dado ainda lá.
   ============================================================ */
globalThis.ENV_DE_TESTE = { VITE_SUPABASE_URL: 'https://falso.supabase.co', VITE_SUPABASE_ANON_KEY: 'chave-falsa' };
register('./como-vite.mjs', import.meta.url);
let saiuDoCanal = 0;
const inscricao = { endpoint: 'https://push/1', unsubscribe: async () => { saiuDoCanal++; } };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true, serviceWorker: { ready: Promise.resolve({ pushManager: { getSubscription: async () => inscricao } }) } } });

let recusa = null; // pedaço do endereço que o servidor recusa
let semRede = false;
const pedidos = [];
const resposta = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url) => {
  const u = String(url?.url || url);
  if (semRede) throw new TypeError('Failed to fetch');
  pedidos.push(u);
  if (recusa && u.includes(recusa)) return resposta({ message: 'recusado', error: 'recusado', statusCode: '400' }, 400);
  if (u.includes('/midias')) return resposta([{ caminho: 'u1/video.mp4' }]);
  if (u.includes('/api/ia')) return resposta({}, 400);
  return resposta([]);
};
const { supabase, apagarMinhaConta } = await import('../src/lib/supabase.js');
supabase.auth.getSession = async () => ({ data: { session: { access_token: 'x', user: { id: 'u1' } } } });
supabase.auth.signOut = async () => ({ error: null });
const { removerFoto } = await import('../src/lib/perfil.js');
const { desligarNotificacao } = await import('../src/lib/push.js');
const { iaDisponivel } = await import('../src/lib/ai.js');
console.error = () => {};

let falhas = 0;
const ok = (nome, bom, veio) => { if (!bom) falhas++; console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `: veio ${JSON.stringify(veio)}`}`); };
const falhou = (p) => p.then(() => false, () => true);

for (const onde of ['/midias', '/object/tatame', '/object/avatares']) {
  recusa = onde; pedidos.length = 0;
  const erro = await falhou(apagarMinhaConta());
  ok(`apagar conta: ${onde} recusou, a conta não é apagada e a pessoa é avisada`, erro && !pedidos.some((p) => p.includes('apagar_minha_conta')), { erro, pedidos });
}
recusa = null; pedidos.length = 0;
ok('apagar conta: tudo certo, apaga', !(await falhou(apagarMinhaConta())) && pedidos.some((p) => p.includes('apagar_minha_conta')), pedidos);

for (const onde of ['/object/avatares', '/perfil']) { recusa = onde; ok(`tirar foto: ${onde} recusou, avisa`, await falhou(removerFoto())); }
recusa = null; ok('tirar foto: tudo certo', !(await falhou(removerFoto())));

recusa = '/push_inscricao';
ok('desligar avisos: recusou, não diz que desligou nem sai do canal', (await desligarNotificacao('u1')) === false && saiuDoCanal === 0, saiuDoCanal);
recusa = null;
ok('desligar avisos: tudo certo', (await desligarNotificacao('u1')) === true && saiuDoCanal === 1, saiuDoCanal);

semRede = true;
const sem = await iaDisponivel();
semRede = false;
ok('queda de internet não vira "IA desligada" pra sempre', sem === false && (await iaDisponivel()) === true);

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
