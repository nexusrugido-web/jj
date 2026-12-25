/* /api/cakto: o webhook da Cakto. So repassa pro banco, que confere o
   segredo do corpo e processa (supabase/71-cakto.sql). */
const URL_BANCO = process.env.VITE_SUPABASE_URL;
const ANON = process.env.VITE_SUPABASE_ANON_KEY;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
  let r;
  try {
    r = await fetch(`${URL_BANCO}/rest/v1/rpc/webhook_cakto`, {
      method: 'POST',
      headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_corpo: req.body }),
      /* a Cakto desiste em 8 segundos */
      signal: AbortSignal.timeout(7000),
    });
  } catch (e) {
    console.error('[cakto] banco fora', e);
  }
  if (r?.ok) return res.status(200).json({ ok: true });
  const erro = r ? await r.json().catch(() => ({})) : {};
  if (erro.code === '28000') return res.status(401).json({ erro: 'Segredo inválido.' });
  console.error('[cakto]', r?.status, erro.code, erro.message);
  /* a Cakto so reenvia quando a conexao cai: resposta de erro perde a venda */
  return req.socket.destroy();
}
