-- ============================================================
-- 77. PARES SO PELO SERVIDOR E AVISO COM 15 s DE ESPERA
--
-- Pode rodar de novo sem problema.
--
--   1. parear_semana: quem nao tem conta (anon) conseguia chamar e
--      refazer os pares. So o agendamento e o servidor podem.
--   2. notificar leva de 3 a 10 s e o banco so esperava 5: marcava
--      falha em aviso que tinha saido.
-- ============================================================

revoke all on function public.parear_semana(date) from public, anon, authenticated;

select cron.alter_job(
  jobid,
  command := regexp_replace(command, '(body\s*:=\s*''\{\}''::jsonb)', '\1, timeout_milliseconds := 15000'))
from cron.job
where jobname in ('notificar', 'notificar-reta-final')
  and command not like '%timeout_milliseconds%';
