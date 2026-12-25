-- 70: SOMENTE LEITURA. Por que o aviso parou, conta por conta.
-- Cole no SQL Editor do Supabase, rode e mande o resultado.
select p.nome,
       p.notificar as avisos_ligados,
       (select count(*) from public.push_inscricao i where i.user_id = p.user_id) as aparelhos,
       (select max(i.falhas) from public.push_inscricao i where i.user_id = p.user_id) as falhas,
       (select max(i.criado_em)::date from public.push_inscricao i where i.user_id = p.user_id) as inscrito_em,
       (select max(n.enviado_em) from public.notificacao_envio n where n.user_id = p.user_id) as ultimo_aviso,
       (select count(*) from public.notificacao_envio n where n.user_id = p.user_id) as avisos_120_dias,
       (select count(*) from public.notificacao_envio n where n.user_id = p.user_id and n.respondeu) as respondidos,
       (select max(r.start_time) from cron.job_run_details r join cron.job j on j.jobid = r.jobid
        where j.jobname = 'notificar') as relogio_rodou_em,
       (select r.status from cron.job_run_details r join cron.job j on j.jobid = r.jobid
        where j.jobname = 'notificar' order by r.start_time desc limit 1) as relogio_status
from public.perfil p
order by ultimo_aviso desc nulls last;
