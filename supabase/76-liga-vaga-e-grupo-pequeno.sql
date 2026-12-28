-- ============================================================
-- 76. A VAGA PASSA ADIANTE E GRUPO PEQUENO SE JUNTA
--
-- Pode rodar de novo sem problema. Pontos nao mudam.
--
--   1. fechar_semana: a vaga de subir vai pro primeiro que PODE
--      subir. Antes o 1o no Mundial, lesionado ou sem o minimo
--      gastava a vaga e ninguem subia. Quem subiu nao desce.
--   2. juntar_grupos_pequenos: de sexta a domingo, de hora em hora,
--      grupo de 1 ou 2 entra no grupo da divisao mais proxima. Assim
--      ele vale, e da tempo de ver com quem se esta correndo. Quem
--      chega sozinho depois da ultima rodada de domingo nao sobe
--      nem desce, como sempre.
--   3. zona_da_liga (aviso de domingo): olha a divisao da pessoa.
--
-- Pra desfazer: select cron.unschedule('juntar-grupos'); e rode
-- fechar_semana do 35 e zona_da_liga do 40.
-- ============================================================

create or replace function public.fechar_semana()
returns table (semana_fechada date, subiram int, desceram int, grupos int)
language plpgsql security definer set search_path = public as $$
declare
  v_corte int := public.ajuste_de('liga_corte', 3);
  v_sem   date;
  v_liga  bigint;
  v_n     int;
  v_c     int;
  v_sobe  int;
  v_desce int;
  v_g     int;
  v_linha record;
begin
  for v_sem in
    select distinct l.semana from public.liga l
    where l.semana < public.semana_atual()
      and not exists (select 1 from public.liga_fechamento f where f.semana = l.semana)
    order by 1
  loop
    v_sobe := 0; v_desce := 0; v_g := 0;

    for v_liga in select l.id from public.liga l where l.semana = v_sem loop
      select count(*) into v_n from public.liga_membro where liga_id = v_liga;

      /* a foto do grupo antes de mexer em qualquer divisao */
      update public.liga_membro m set
        posicao_final = r.pos,
        divisao_antes = r.divisao,
        divisao_depois = r.divisao,
        resultado = case when v_n < 2 then 'sozinho' when v_n < 3 then 'poucos'
                         when r.protegido then 'protegido' else 'ficou' end
      from (
        select x.user_id, coalesce(t.divisao, 'branca') as divisao,
               coalesce(p.lesao_desde <= v_sem + 6, false) as protegido,
               row_number() over (order by x.xp_semana desc, x.entrou_em, x.user_id) as pos
        from public.liga_membro x
        left join public.total_xp t on t.user_id = x.user_id
        left join public.perfil p on p.user_id = x.user_id
        where x.liga_id = v_liga
      ) r
      where m.liga_id = v_liga and m.user_id = r.user_id;

      continue when v_n < 3;
      v_g := v_g + 1;
      v_c := greatest(1, least(v_corte, v_n / 3));

      /* os primeiros entre os que PODEM subir: quem esta no Mundial, sem o
         minimo da divisao dele ou com lesao impeditiva nao gasta a vaga */
      for v_linha in
        select m.user_id from public.liga_membro m
        where m.liga_id = v_liga and m.xp_semana > 0
          and m.divisao_antes <> 'preta' and m.resultado <> 'protegido'
          and m.xp_semana >= coalesce(public.minimo_pra_subir(m.divisao_antes), 2147483647)
        order by m.xp_semana desc, m.entrou_em, m.user_id
        limit v_c
      loop
        update public.total_xp set divisao = public.divisao_acima(divisao), atualizado = now()
        where user_id = v_linha.user_id;
        if found then
          v_sobe := v_sobe + 1;
          update public.liga_membro set resultado = 'subiu' where liga_id = v_liga and user_id = v_linha.user_id;
        end if;
      end loop;

      if v_n >= v_c * 2 + 1 then
        for v_linha in
          select m.user_id, m.resultado from public.liga_membro m
          where m.liga_id = v_liga
          order by m.xp_semana asc, m.entrou_em desc, m.user_id
          limit v_c
        loop
          /* a vaga que passou adiante pode cair em quem fecha a fila: quem subiu nao desce */
          continue when v_linha.resultado = 'subiu';
          update public.total_xp set divisao = public.divisao_abaixo(divisao), atualizado = now()
          where user_id = v_linha.user_id and divisao <> 'branca'
            /* nem desce: ninguem treina machucado pra salvar a divisao */
            and not coalesce((select p.lesao_desde <= v_sem + 6 from public.perfil p where p.user_id = v_linha.user_id), false);
          if found then
            v_desce := v_desce + 1;
            update public.liga_membro set resultado = 'desceu' where liga_id = v_liga and user_id = v_linha.user_id;
          end if;
        end loop;
      end if;

      /* a divisao com que cada um sai da semana */
      update public.liga_membro m set divisao_depois = coalesce(t.divisao, 'branca')
      from public.total_xp t
      where m.liga_id = v_liga and t.user_id = m.user_id;
    end loop;

    insert into public.liga_fechamento (semana, subiram, desceram) values (v_sem, v_sobe, v_desce);

    /* quem subiu ganha +30 no total. Entra depois do fechamento da
       semana, entao o gatilho dos pontos soma no total e nao mexe em
       corrida nenhuma. Rodar de novo nao da de novo (ref_id unico). */
    insert into public.pontos (user_id, evento, xp, ref_id, detalhe, data, semana, mes)
    select m.user_id, 'divisao', 30, 'divisao:' || v_sem, m.divisao_depois,
           v_sem + 6, v_sem, to_char(v_sem + 6, 'YYYY-MM')
    from public.liga_membro m join public.liga l on l.id = m.liga_id
    where l.semana = v_sem and m.resultado = 'subiu'
    on conflict (user_id, evento, ref_id) do nothing;
    return query select v_sem, v_sobe, v_desce, v_g;
  end loop;

  /* quem ainda nao pontuou na semana nova comeca do zero */
  update public.total_xp set xp_semana = 0, semana = public.semana_atual()
  where total_xp.semana is distinct from public.semana_atual();
end $$;
revoke all on function public.fechar_semana() from public, anon, authenticated;

create or replace function public.juntar_grupos_pequenos(p_semana date)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_teto  int := greatest(3, public.ajuste_de('liga_tamanho', 10)) + 2;
  v_de    record;
  v_para  bigint;
  v_junto int := 0;
begin
  /* a mesma trava de colocar_na_liga: ninguem entra num grupo que esta sendo juntado */
  perform pg_advisory_xact_lock(hashtext('liga:' || p_semana::text));
  if exists (select 1 from public.liga_fechamento where semana = p_semana) then return 0; end if;

  /* cada volta esvazia um grupo, entao termina */
  loop
    select l.id, l.divisao, count(*) as n into v_de
    from public.liga l join public.liga_membro m on m.liga_id = l.id
    where l.semana = p_semana and l.sala_id is null
    group by l.id having count(*) < 3
    order by count(*), l.id desc limit 1;
    exit when not found;

    /* com lugar, se der; senao passa do teto, que e melhor do que nao valer */
    select l.id into v_para
    from public.liga l join public.liga_membro m on m.liga_id = l.id
    where l.semana = p_semana and l.sala_id is null and l.id <> v_de.id
    group by l.id
    order by (count(*) + v_de.n <= v_teto) desc,
             abs(array_position(public.divisoes(), l.divisao) - array_position(public.divisoes(), v_de.divisao)),
             count(*), l.id
    limit 1;
    exit when v_para is null;

    update public.liga_membro set liga_id = v_para where liga_id = v_de.id;
    update public.liga set comecou_em = now() where id = v_para and comecou_em is null;
    v_junto := v_junto + 1;
  end loop;
  return v_junto;
end $$;
revoke all on function public.juntar_grupos_pequenos(date) from public, anon, authenticated;

create or replace function public.zona_da_liga(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_liga bigint; v_div text; v_n int; v_c int; v_pos int; v_meu int; v_acima int;
begin
  /* a divisao da pessoa, nao a do grupo: o grupo pode juntar divisoes */
  select l.id, coalesce(t.divisao, 'branca') into v_liga, v_div
  from public.liga_membro m join public.liga l on l.id = m.liga_id
  left join public.total_xp t on t.user_id = m.user_id
  where m.user_id = p_user and l.semana = public.semana_atual()
  limit 1;
  if v_liga is null or v_div = 'branca' then return null; end if;
  select count(*) into v_n from public.liga_membro where liga_id = v_liga;
  if v_n < 3 then return null; end if;
  v_c := greatest(1, least(public.ajuste_de('liga_corte', 3), v_n / 3));
  if v_n < v_c * 2 + 1 then return null; end if;
  if coalesce((select p.lesao_desde <= public.semana_atual() + 6 from public.perfil p where p.user_id = p_user), false) then
    return null;
  end if;
  select x.pos, x.xp_semana into v_pos, v_meu from (
    select m.user_id, m.xp_semana,
           row_number() over (order by m.xp_semana asc, m.entrou_em desc, m.user_id) as pos
    from public.liga_membro m where m.liga_id = v_liga
  ) x where x.user_id = p_user;
  if v_pos is null or v_pos > v_c then return null; end if;
  select x.xp_semana into v_acima from (
    select m.xp_semana,
           row_number() over (order by m.xp_semana asc, m.entrou_em desc, m.user_id) as pos
    from public.liga_membro m where m.liga_id = v_liga
  ) x where x.pos = v_c + 1;
  return jsonb_build_object('falta', greatest(1, coalesce(v_acima, 0) - v_meu + 1));
end $$;
revoke all on function public.zona_da_liga(uuid) from public, anon, authenticated;

/* domingo 23h10 em Brasilia ja e segunda 2h10 no relogio do servidor */
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('juntar-grupos', '10 * * * 0,1,5,6',
      'select public.juntar_grupos_pequenos(public.semana_atual()) where extract(isodow from public.hoje_br()) >= 5');
  end if;
end $$;
