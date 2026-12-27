import { register } from 'node:module';
import 'fake-indexeddb/auto';

/* ============================================================
   DUAS SINCRONIZAÇÕES JUNTAS NÃO DOBRAM O TREINO

   Na volta do Google, a abertura do app e o aviso de login pedem a
   sincronização ao mesmo tempo. Cada treino da nuvem entra uma vez.
   ============================================================ */
globalThis.ENV_DE_TESTE = { VITE_SUPABASE_URL: 'https://falso.supabase.co', VITE_SUPABASE_ANON_KEY: 'chave-falsa' };
register('./como-vite.mjs', import.meta.url);

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

const linhas = Array.from({ length: 28 }, (_, i) => ({ id: `t${i}`, user_id: 'u1', tabela: 'sessions', dados: { uid: `t${i}`, data: '2026-10-01' }, updated_at: new Date(Date.UTC(2026, 9, 1, 0, i)).toISOString(), deleted_at: null }));
let desceu = 0;
globalThis.fetch = async (url, op) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  const lendo = u.pathname.endsWith('/registros') && (op?.method || 'GET') === 'GET';
  if (lendo) desceu++;
  await new Promise((r) => setTimeout(r, 30));
  const desde = u.searchParams.get('updated_at')?.replace('gt.', '') || '';
  return new Response(JSON.stringify(lendo ? linhas.filter((l) => Date.parse(l.updated_at) > Date.parse(desde)) : []), { status: 200, headers: { 'content-type': 'application/json' } });
};

const { supabase } = await import('../src/lib/supabase.js');
supabase.auth.getSession = async () => ({ data: { session: { access_token: 'x', user: { id: 'u1' } } } });
const { db } = await import('../src/db/db.js');
const { sincronizar } = await import('../src/lib/sync.js');
const r = await Promise.all([sincronizar({ forcar: true }), sincronizar({ forcar: true }), sincronizar()]);
const n = await db.sessions.count();
const bom = n === 28 && desceu >= 2 && r[0].ok && r[1].ok && r[2].motivo === 'ja_rodando';
console.log(`${bom ? 'ok   ' : 'FALHA'} 28 treinos na nuvem, ${n} no aparelho, ${desceu} descidas, ${JSON.stringify(r.map((x) => x.motivo || x.ok))}`);
if (!bom) for (const x of r) if (x.erro) console.log(x.erro);
process.exit(bom ? 0 : 1);
