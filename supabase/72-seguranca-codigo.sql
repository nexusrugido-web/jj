-- 72: SEGURANÇA. Aplicar depois do 71. Pode reaplicar.
--
-- 1. ativar_codigo: 10 tentativas por hora em cada conta, e o mesmo código
--    não vale duas vezes nem com dois pedidos ao mesmo tempo.
-- 2. Quatro funções internas respondiam a qualquer um sobre outra conta
--    (é premium? em que sala está? é amigo de quem?). Só o banco usa.
begin;

create table if not exists public.ativacao_tentativa (
  user_id uuid not null references auth.users(id) on delete cascade,
  em timestamptz not null default now()
);
create index if not exists ativacao_tentativa_user on public.ativacao_tentativa (user_id, em);
alter table public.ativacao_tentativa enable row level security;
revoke all on public.ativacao_tentativa from anon, authenticated;

create or replace function public.ativar_codigo(p_codigo text)
returns table (ok boolean, mensagem text)
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_at public.ativacao%rowtype;
begin
  if v_user is null then
    return query select false, 'Entre com a sua conta primeiro.'::text; return;
  end if;

  /* um pedido por vez em cada conta, senao varios juntos furam a contagem */
  perform pg_advisory_xact_lock(hashtextextended('ativar:' || v_user, 0));
  delete from public.ativacao_tentativa where user_id = v_user and em < now() - interval '1 hour';
  if (select count(*) from public.ativacao_tentativa where user_id = v_user) >= 10 then
    return query select false, 'Muitas tentativas. Espere 1 hora e tente de novo.'::text; return;
  end if;
  insert into public.ativacao_tentativa (user_id) values (v_user);

  select * into v_at from public.ativacao
  where codigo = upper(trim(p_codigo)) limit 1
  for update;

  if v_at.codigo is null then
    return query select false, 'Código não encontrado. Confira se digitou certo.'::text; return;
  end if;
  if v_at.usado_por is not null then
    return query select false, 'Esse código já foi usado.'::text; return;
  end if;
  if v_at.expira_em < now() then
    return query select false, 'Esse código expirou. Fale com o suporte.'::text; return;
  end if;

  update public.assinatura set user_id = v_user, atualizado_em = now()
  where id = v_at.assinatura_id;

  update public.ativacao set usado_por = v_user, usado_em = now()
  where codigo = v_at.codigo;

  return query select true, 'Pronto, acesso liberado.'::text;
end $$;
revoke all on function public.ativar_codigo(text) from public, anon;
grant execute on function public.ativar_codigo(text) to authenticated;

revoke all on function public.tem_premium(uuid) from public, anon, authenticated;
revoke all on function public.minha_sala_id(uuid) from public, anon, authenticated;
revoke all on function public.sala_da_semana(uuid, date) from public, anon, authenticated;
revoke all on function public.sao_amigos(uuid, uuid) from public, anon, authenticated;

commit;
