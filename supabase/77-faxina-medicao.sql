-- 77: A FAXINA TAMBÉM LIMPA A MEDIÇÃO DO ESTUDO
--
-- estudo_medida cresce a cada vídeo mostrado e ninguém lê o velho: o painel
-- vai até "90 dias" (src/components/Medicao.jsx). Ficam 91, pra esse botão
-- continuar certo. O resto da faxina é igual ao SQL 46, e o horário não muda.
--
-- Pode rodar de novo. Não tem volta: o que passou de 91 dias é apagado.

begin;

create or replace function public.faxina()
returns text language plpgsql security definer set search_path = public as $$
declare
  agendador int := 0;
  avisos    int := 0;
  medidas   int := 0;
begin
  delete from cron.job_run_details where end_time < now() - interval '7 days';
  get diagnostics agendador = row_count;
  delete from public.notificacao_envio where enviado_em < now() - interval '120 days';
  get diagnostics avisos = row_count;
  delete from public.estudo_medida where dia < public.hoje_br() - 91;
  get diagnostics medidas = row_count;
  return agendador || ' linhas do agendador, ' || avisos || ' avisos e ' || medidas || ' medidas antigas apagados';
end $$;

revoke all on function public.faxina() from public, anon, authenticated;

commit;

select public.faxina() as primeira_faxina;
