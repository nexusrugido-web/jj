-- 71: A CAKTO. Aplicar depois do 42. Pode reaplicar.
--
-- A Cakto chama o site (/api/cakto), que repassa pra ca. O segredo vem no
-- corpo e e conferido aqui. Cada evento vira o formato da Hotmart e cai no
-- mesmo processar_venda: liberar, desfazer, livro de vendas e recuperacao
-- de carrinho valem igual. Usar o webhook V1 (o V2 manda lista).
begin;

alter table public.n8n_segredo add column if not exists cakto text;

insert into public.link (chave, nome, descricao, grupo, ordem, fixo) values
  ('gerenciar_cakto', 'Minhas compras na Cakto',
   'Onde quem comprou pela Cakto gerencia ou pede reembolso.', 'venda', 6, true)
on conflict (chave) do nothing;

create or replace function public.webhook_cakto(p_corpo jsonb)
returns table (feito text, detalhe text)
language plpgsql security definer set search_path = public as $$
declare
  v_segredo text;
  ev      text := p_corpo ->> 'event';
  d       jsonb := coalesce(p_corpo -> 'data', '{}'::jsonb);
  v_ev    text;
  v_ref   text;
  v_vence timestamptz;
  r       record;
begin
  select cakto into v_segredo from public.n8n_segredo where id = 1;
  if nullif(v_segredo, '') is null or p_corpo ->> 'secret' is distinct from v_segredo then
    raise exception 'segredo da cakto invalido' using errcode = '28000';
  end if;
  if jsonb_typeof(d) <> 'object' then
    raise exception 'webhook V2 da cakto: use o V1' using errcode = '22023';
  end if;

  v_ev := case ev
    when 'purchase_approved' then 'PURCHASE_APPROVED'
    when 'subscription_renewed' then 'PURCHASE_APPROVED'
    when 'subscription_canceled' then 'SUBSCRIPTION_CANCELLATION'
    when 'refund' then 'PURCHASE_REFUNDED'
    when 'chargeback' then 'PURCHASE_CHARGEBACK'
    when 'checkout_abandonment' then 'PURCHASE_OUT_OF_SHOPPING_CART'
    when 'pix_gerado' then 'PURCHASE_BILLET_PRINTED'
    when 'boleto_gerado' then 'PURCHASE_BILLET_PRINTED'
    when 'purchase_refused' then 'PURCHASE_EXPIRED'
    else 'CAKTO_' || upper(coalesce(ev, 'sem_evento'))
  end;

  /* o abandono nao tem pedido */
  v_ref := coalesce(nullif(d ->> 'id', ''), md5(concat_ws('|', d ->> 'customerEmail', d #>> '{offer,id}', d ->> 'createdAt')));

  /* a assinatura diz a proxima cobranca; a compra avulsa e o anual. Dois
     dias de folga pra renovacao chegar */
  if v_ev = 'PURCHASE_APPROVED' then
    v_vence := coalesce(nullif(d #>> '{subscription,next_payment_date}', '')::timestamptz,
                        coalesce(nullif(d ->> 'paidAt', '')::timestamptz, now()) + interval '1 year')
               + interval '2 days';
  end if;

  select * into r from public.processar_venda(jsonb_build_object(
    'id', 'cakto:' || coalesce(ev, '?') || ':' || v_ref,
    'event', v_ev,
    'origem', 'cakto',
    'creation_date', (extract(epoch from now()) * 1000)::bigint::text,
    /* o livro de vendas guarda o corpo: sem o segredo */
    'cakto', p_corpo - 'secret',
    'data', jsonb_build_object(
      'buyer', jsonb_build_object(
        'email', lower(coalesce(d #>> '{customer,email}', d ->> 'customerEmail')),
        'name', coalesce(d #>> '{customer,name}', d ->> 'customerName'),
        'phone', coalesce(d #>> '{customer,phone}', d ->> 'customerCellphone')),
      'product', jsonb_build_object('id', 'cakto:' || coalesce(d #>> '{product,id}', '?'), 'name', d #>> '{product,name}'),
      'purchase', jsonb_strip_nulls(jsonb_build_object(
        /* o cancelamento repete o id do pedido pago: com ele, o periodo ja
           pago seria cortado na hora. Sem ele vira linha nova, como na Hotmart */
        'transaction', case when v_ev <> 'SUBSCRIPTION_CANCELLATION' then 'cakto:' || v_ref end,
        'status', d ->> 'status',
        'price', jsonb_build_object('value', d ->> 'amount', 'currency_value', coalesce(d ->> 'currency', 'BRL')),
        'payment', jsonb_build_object('type', d ->> 'paymentMethod', 'installments_number', d ->> 'installments'),
        'origin', jsonb_build_object('src', d ->> 'utm_source', 'sck', coalesce(d ->> 'sck', d ->> 'utm_campaign')),
        'offer', jsonb_build_object('code', d #>> '{offer,id}', 'coupon_code', d ->> 'couponCode'),
        'date_next_charge', ((extract(epoch from v_vence) * 1000)::bigint)::text
      )),
      'subscription', jsonb_build_object(
        'subscriber', jsonb_build_object('code', 'cakto:' || nullif(d #>> '{subscription,id}', '')),
        'plan', jsonb_build_object('name', coalesce(d #>> '{offer,name}', d #>> '{product,name}')))
    )
  ));

  update public.assinatura set origem = 'cakto'
  where origem is distinct from 'cakto'
    and (transacao like 'cakto:%' or codigo_assinante like 'cakto:%');

  return query select r.feito, r.detalhe;
end $$;
revoke all on function public.webhook_cakto(jsonb) from public;
grant execute on function public.webhook_cakto(jsonb) to anon;

create or replace function public.recuperacao_link(
  p_email text, p_nome text, p_produto text, p_fluxo text, p_origem text, p_cupom text
)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_link text;
begin
  select coalesce(
    case when p_fluxo = 'renovacao'
         then (select nullif(url, '') from public.link where chave = 'atualizar_pagamento') end,
    (select checkout_url from public.aula where produto_hotmart = p_produto and checkout_url is not null limit 1),
    /* carrinho que veio da Getfy volta pro checkout da Getfy */
    case when p_produto like 'getfy:%'
         then (select nullif(url, '') from public.link where chave = 'checkout_getfy') end,
    (select nullif(url, '') from public.link where chave = 'assinatura_anual'),
    (select nullif(url, '') from public.link where chave = 'assinatura_mensal')
  ) into v_link;

  if v_link is null then return null; end if;

  -- a pagina de atualizar pagamento nao e checkout: vai limpa
  if p_fluxo = 'renovacao' and v_link = (select url from public.link where chave = 'atualizar_pagamento') then
    return v_link;
  end if;

  return v_link || case when v_link like '%?%' then '&' else '?' end
    || 'email=' || public.uri(lower(coalesce(p_email, '')))
    || coalesce('&name=' || public.uri(nullif(p_nome, '')), '')
    || '&sck=recuperacao'
    || coalesce('&src=' || public.uri(nullif(p_origem, '')), '')
    || coalesce('&offDiscount=' || public.uri(nullif(p_cupom, '')), '');
end $$;
revoke all on function public.recuperacao_link(text, text, text, text, text, text) from public, anon, authenticated;

-- so existe o plano anual: os links de divulgacao seguem pra ele, e o
-- endereco mensal, que abria outro produto (OS MESTRES DA MENTE), sai
update public.campanha set destino = 'anual' where destino = 'assinatura';
update public.link set url = null
  where chave = 'assinatura_mensal' and url like 'https://pay.hotmart.com/A93518791H%';

-- o app mudou de casa: os links curtos novos saem com o endereco novo
alter table public.vendas_ajuste alter column link_base set default 'https://app.nexusrugido.com';
update public.vendas_ajuste set link_base = 'https://app.nexusrugido.com'
  where link_base = 'https://jj-theta-eight.vercel.app';

create or replace function public.minha_assinatura()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_user   uuid := auth.uid();
  v_ultima public.assinatura%rowtype;
  v_faturas jsonb := '[]'::jsonb;
begin
  if v_user is null then return null; end if;

  select * into v_ultima from public.assinatura
  where user_id = v_user
  order by criado_em desc, id desc
  limit 1;

  if v_ultima.id is null then
    return jsonb_build_object('renova', false, 'faturas', '[]'::jsonb);
  end if;

  if to_regclass('public.hotmart_evento') is not null then
    select coalesce(jsonb_agg(f order by f->>'data' desc), '[]'::jsonb) into v_faturas
    from (
      select jsonb_build_object(
        'data', e.criado_em,
        'valor', e.valor,
        'moeda', e.moeda,
        'pagamento', e.pagamento,
        'parcelas', e.parcelas,
        'recorrencia', e.recorrencia,
        'produto', e.produto_nome,
        'reembolsada', exists (
          select 1 from public.hotmart_evento r
          where r.transacao = e.transacao
            and r.evento in ('PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK'))
      ) as f
      from public.hotmart_evento e
      where e.evento = 'PURCHASE_APPROVED'
        and (e.produto is null or e.produto not in (
              select id from public.produto_hotmart where tipo = 'fora'))
        and (e.transacao in (select a.transacao from public.assinatura a
                             where a.user_id = v_user and a.transacao is not null)
             or e.assinante in (select a.codigo_assinante from public.assinatura a
                                where a.user_id = v_user and a.codigo_assinante is not null)
             or lower(e.email) in (select lower(a.email_compra) from public.assinatura a
                                   where a.user_id = v_user))
      order by e.criado_em desc
      limit 36
    ) x;
  end if;

  return jsonb_build_object(
    /* anual pago uma vez na Cakto nao tem assinante e nao renova */
    'renova',       v_ultima.status = 'ativa'
                    and (v_ultima.origem is distinct from 'cakto' or v_ultima.codigo_assinante is not null),
    'origem',       v_ultima.origem,
    'cancelada_em', v_ultima.cancelada_em,
    'faturas',      v_faturas
  );
end $$;

commit;

-- Depois, com o segredo que a Cakto mostra ao criar o webhook:
--   update public.n8n_segredo set cakto = 'COLE_AQUI' where id = 1;
