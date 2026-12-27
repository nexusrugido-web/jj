/* Vercel Function — /r/<codigo>
   O link curto que vai na bio, no Reels, na descricao do video e
   na mensagem de recuperacao. Conta o clique e manda a pessoa pro
   checkout da Hotmart ja com a origem marcada (sck, src, UTMs).

   Quem decide pra onde vai e o banco (link_destino, vendas.sql).
   Aqui so pergunta, e nao conta clique de robo: o WhatsApp, o
   Instagram e o Facebook abrem o link sozinhos pra montar a
   previa, e isso nao e gente clicando.

   A chave abaixo e a publica do app, a mesma que ja vai no site.
*/

const URL_BANCO = process.env.VITE_SUPABASE_URL || 'https://ddtdnufgafwotgdchedr.supabase.co';
const ANON = process.env.VITE_SUPABASE_ANON_KEY
  || 'sb_publishable_AyQ49r0UjuMiNiCHNj-cwg_cb7T_JuJ';

/* previa de link e robo de busca. O navegador de dentro do
   Instagram e do Facebook e gente de verdade, entao nao entra. */
const ROBO = /^WhatsApp\/|facebookexternalhit|facebot|bot\b|bot\/|crawler|spider|preview|slack|discord|telegram|embedly|curl|wget|python|headless/i;

export default async function handler(req, res) {
  const codigo = String(req.query.c || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 48);
  const robo = ROBO.test(String(req.headers['user-agent'] || ''));

  let destino = null;
  if (codigo.length >= 2) {
    try {
      const r = await fetch(`${URL_BANCO}/rest/v1/rpc/link_destino`, {
        signal: AbortSignal.timeout(7000),
        method: 'POST',
        headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_codigo: codigo, p_contar: !robo }),
      });
      if (r.ok) destino = await r.json();
    } catch (e) {
      console.error('[r]', e);
    }
  }

  /* so manda pra endereco seguro. Link que nao existe cai no app. */
  const ok = typeof destino === 'string' && /^https:\/\//.test(destino);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Location', ok ? destino : '/');
  res.status(302).end();
}
