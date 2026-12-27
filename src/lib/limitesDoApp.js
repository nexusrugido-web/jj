/* A conta do painel de limites (supabase/79-limites.sql). */
const MB = 1024 * 1024;
export const BANCO_MB = 500; // plano grátis do Supabase

export function contaDoBanco({ banco, dos_alunos, ativos, cresceu_30d }) {
  const mb = banco / MB;
  const parte = mb / BANCO_MB;
  return {
    mb,
    parte,
    aviso: parte >= 0.7,
    porAtivo: ativos ? dos_alunos / MB / ativos : null,
    /* null: não cresceu, então não dá pra prever */
    meses: cresceu_30d > 0 ? Math.max(0, (BANCO_MB - mb) / (cresceu_30d / MB)) : null,
  };
}
