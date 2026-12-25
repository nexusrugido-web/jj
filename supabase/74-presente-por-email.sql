-- 74: O PRESENTE DE 7 DIAS É UM POR E-MAIL. Aplicar depois do 72. Pode reaplicar.
--
-- nome+1@gmail.com e n.o.m.e@gmail.com chegam na mesma caixa: contam como a
-- mesma pessoa. Quem já ganhou continua com o que tem.
begin;

create or replace function public.email_unico(p_email text)
returns text language sql immutable set search_path = public as $$
  select case when dominio in ('gmail.com', 'googlemail.com')
              then replace(caixa, '.', '') || '@gmail.com' else caixa || '@' || dominio end
  from (select split_part(split_part(lower(trim(p_email)), '@', 1), '+', 1) as caixa,
               split_part(lower(trim(p_email)), '@', 2) as dominio) x
$$;
revoke all on function public.email_unico(text) from public, anon, authenticated;

create or replace function public.ganhar_presente()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_fim timestamptz;
begin
  if v_user is null then return null; end if;
  select fim into v_fim from public.presente_premium where user_id = v_user;
  if v_fim is not null then return jsonb_build_object('ganhou', false, 'fim', v_fim); end if;
  if exists (select 1 from public.assinatura where user_id = v_user) then return null; end if;

  select public.email_unico(email) into v_email from auth.users where id = v_user;
  /* um pedido por vez em cada e-mail, senao duas contas juntas ganham as duas */
  perform pg_advisory_xact_lock(hashtextextended('presente:' || coalesce(v_email, v_user::text), 0));
  if exists (select 1 from public.presente_premium p join auth.users u on u.id = p.user_id
             where p.user_id <> v_user and public.email_unico(u.email) = v_email) then
    return null;
  end if;

  insert into public.presente_premium (user_id, fim) values (v_user, now() + interval '7 days')
  returning fim into v_fim;
  insert into public.funil_evento (user_id, dia, passo) values (v_user, public.hoje_br(), 'presente')
  on conflict do nothing;
  return jsonb_build_object('ganhou', true, 'fim', v_fim);
end $$;
revoke all on function public.ganhar_presente() from public, anon;
grant execute on function public.ganhar_presente() to authenticated;

commit;
