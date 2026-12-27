-- 79: PAINEL DE LIMITES. Só leitura, só o admin.
--
-- banco        a mesma conta do painel do Supabase: soma todos os bancos do
--              projeto, não só o do app
-- dos_alunos   as tabelas que têm user_id, com índices
-- ativos       contas com registro novo ou mudado nos últimos 30 dias
-- cresceu_30d  estimativa: a parte dos registros criada nos últimos 30 dias,
--              aplicada a dos_alunos
-- Pode rodar de novo.
create or replace function public.limites_do_app()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_alunos bigint;
begin
  if not public.sou_admin() then raise exception 'so administrador'; end if;
  select coalesce(sum(pg_total_relation_size(c.oid)), 0) into v_alunos
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r';
  return (
    select jsonb_build_object(
      'banco', (select sum(pg_database_size(datname)) from pg_database),
      'dos_alunos', v_alunos,
      'ativos', count(distinct user_id) filter (where updated_at > now() - interval '30 days'),
      'cresceu_30d', coalesce(round(v_alunos * (count(*) filter (where created_at > now() - interval '30 days'))::numeric / nullif(count(*), 0)), 0))
    from public.registros);
end $$;
revoke all on function public.limites_do_app() from public, anon;
grant execute on function public.limites_do_app() to authenticated;
