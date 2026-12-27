-- 78: BASE DE LEADS, SÓ COM PERMISSÃO
--
-- Uma linha em lead = a pessoa pediu pra receber novidades. Quem não pediu
-- não tem linha; quem sai tem a linha apagada, com o número junto. Apagar a
-- conta apaga o lead (cascade).
--
-- guardar_lead   a própria pessoa entra ou sai
-- leads_do_app   só o admin: contagem por etapa de todo mundo (só números)
--                e a lista de quem aceitou. Quem não aceitou não sai daqui.
--
-- Pode rodar de novo.
begin;

create table if not exists public.lead (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  whatsapp   text check (whatsapp ~ '^[0-9]{10,15}$'),
  aceitou_em timestamptz not null default now()
);
alter table public.lead enable row level security;
revoke all on public.lead from anon, authenticated;
grant select on public.lead to authenticated;

drop policy if exists lead_leitura on public.lead;
create policy lead_leitura on public.lead
  for select to authenticated using (user_id = (select auth.uid()));
-- sem policy de escrita: quem grava é a função abaixo.

/* menor de 18 pelo ano que a pessoa informou no app. Sem ano, vale o que
   ela declarou ao marcar ("tenho 18 anos ou mais"). */
create or replace function public.menor_de_18(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.registros r
    where r.user_id = p_user and r.tabela = 'settings' and r.deleted_at is null
      and r.dados->>'anoNascimento' ~ '^[0-9]{4}$'
      and extract(year from public.hoje_br())::int - (r.dados->>'anoNascimento')::int < 18);
$$;
revoke all on function public.menor_de_18(uuid) from public, anon, authenticated;

/* mudar só o número não mexe na data em que a pessoa aceitou. Número null
   deixa o que já está; '' apaga. */
create or replace function public.guardar_lead(p_quero boolean, p_whatsapp text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'sem conta'; end if;
  if p_quero is not true then
    delete from public.lead where user_id = v_user;
    return;
  end if;
  if public.menor_de_18(v_user) then raise exception 'menor de 18'; end if;
  insert into public.lead (user_id, whatsapp) values (v_user, nullif(p_whatsapp, ''))
  on conflict (user_id) do update set
    whatsapp = case when p_whatsapp is null then lead.whatsapp else excluded.whatsapp end;
end $$;
revoke all on function public.guardar_lead(boolean, text) from public, anon;
grant execute on function public.guardar_lead(boolean, text) to authenticated;

/* a etapa é uma só por pessoa, a primeira que servir nesta ordem:
   comprou, parou (treinou, mas não nos últimos 14 dias), viu a oferta,
   treinou, criou conta */
create or replace function public.leads_do_app()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sou_admin() then raise exception 'so administrador'; end if;
  return (
    with treino as (
      select user_id, max(dados->>'data') as ultimo from public.registros
      where tabela = 'sessions' and deleted_at is null and dados->>'data' <= public.hoje_br()::text
      group by user_id
    ), gente as (
      select u.id, u.email::text as email, u.created_at, p.nome, t.ultimo, l.whatsapp, l.aceitou_em,
        l.user_id is not null and not public.menor_de_18(u.id) as aceitou,
        case
          when exists (select 1 from public.assinatura a where a.user_id = u.id and a.status <> 'reembolsada')
            or exists (select 1 from public.compra_aula c where c.user_id = u.id) then 'comprou'
          when t.ultimo < (public.hoje_br() - 14)::text then 'parou'
          when exists (select 1 from public.funil_evento f where f.user_id = u.id and f.passo = 'oferta_vista') then 'viu_oferta'
          when t.ultimo is not null then 'treinou'
          else 'criou_conta'
        end as etapa
      from auth.users u
      left join public.perfil p on p.user_id = u.id
      left join treino t on t.user_id = u.id
      left join public.lead l on l.user_id = u.id
    )
    select jsonb_build_object(
      'etapas', coalesce((
        select jsonb_object_agg(e.etapa, jsonb_build_object('contas', e.contas, 'aceitaram', e.aceitaram))
        from (select etapa, count(*) as contas, count(*) filter (where aceitou) as aceitaram from gente group by etapa) e
      ), '{}'::jsonb),
      'leads', coalesce((
        select jsonb_agg(jsonb_build_object(
          'user_id', g.id, 'nome', g.nome, 'email', g.email, 'whatsapp', g.whatsapp, 'etapa', g.etapa,
          'aceitou_em', g.aceitou_em, 'criou_em', g.created_at, 'ultimo_treino', g.ultimo) order by g.aceitou_em desc)
        from gente g where g.aceitou
      ), '[]'::jsonb)));
end $$;
revoke all on function public.leads_do_app() from public, anon;
grant execute on function public.leads_do_app() to authenticated;

commit;
