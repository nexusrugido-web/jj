/* ============================================================
   TODA CHAMADA DE REDE TEM LIMITE

   O fetch espera pra sempre. No sinal ruim, uma resposta que nunca
   vinha segurava a sincronização e deixava botão girando até a pessoa
   fechar o app. Passou do limite, vira erro, e quem chamou trata como
   falta de internet. O relógio continua até o corpo terminar de chegar.
   (AbortSignal.timeout não existe no iPhone com iOS 15.)
   ============================================================ */
export function buscar(url, op = {}, ms = 30000) {
  const c = new AbortController();
  const e = new Error('A internet demorou demais pra responder. Tente de novo.');
  e.name = 'AbortError'; // com este nome o Supabase não repete a chamada sozinho
  setTimeout(() => c.abort(e), ms);
  if (op.signal?.aborted) c.abort(op.signal.reason);
  op.signal?.addEventListener('abort', () => c.abort(op.signal.reason));
  return fetch(url, { ...op, signal: c.signal });
}

/* o fetch do Supabase: vídeo e foto subindo podem levar minutos */
export const buscarSupabase = (url, op = {}) => {
  const subindo = String(url?.url || url).includes('/storage/v1/') && (op.method || 'GET') !== 'GET';
  return buscar(url, op, subindo ? 10 * 60 * 1000 : 30000);
};
