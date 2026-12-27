-- ============================================================
-- 75. OS GRUPOS DA LIGA
--
-- Troca so a montagem dos grupos. Pontos, divisoes e fechamento
-- continuam iguais. Pode rodar de novo sem problema.
--
-- Antes: todo mundo caia no unico grupo com vaga, entao a divisao
-- nunca pesava, e quem chegava com o grupo cheio ficava sozinho.
--
-- Agora:
--   1. divisao com 10 pessoas ou mais nas duas semanas anteriores
--      corre so entre ela. Divisao com menos gente corre junto com
--      a mais proxima que tenha 10 (ou todo mundo junto, se
--      nenhuma tiver);
--   2. o grupo aceita ate 2 alem do tamanho do painel. Lotou, ele
--      se divide: os 2 ultimos que entraram vao com quem chegou.
--      Com 3 pessoas ou mais na corrida, ninguem fica em grupo de
--      1 ou 2, que nao vale subida.
--
-- Pra desfazer: rode de novo a parte 3 de supabase/sala.sql.
-- ============================================================

-- com quem a divisao corre nesta semana. Olha so as semanas
-- anteriores, pra resposta nao mudar no meio da corrida.
-- shortcut: com 10 na divisao e so 1 ou 2 pontuando na semana, eles ficam sem corrida valendo; subir o 10 se acontecer
create or replace function public.divisao_da_corrida(p_div text, p_semana date)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((
    select g.d
    from (
      select coalesce(t.divisao, 'branca') as d
      from public.liga_membro m
      join public.liga l on l.id = m.liga_id
      join public.perfil p on p.user_id = m.user_id and p.participa_liga
      left join public.total_xp t on t.user_id = m.user_id
      where l.semana >= p_semana - 14 and l.semana < p_semana
      group by 1
      having count(distinct m.user_id) >= 10
    ) g
    order by abs(array_position(public.divisoes(), g.d) - coalesce(array_position(public.divisoes(), p_div), 1)),
             array_position(public.divisoes(), g.d)
    limit 1
  ), 'branca');
$$;
revoke all on function public.divisao_da_corrida(text, date) from public, anon, authenticated;

create or replace function public.colocar_na_liga(p_user uuid, p_semana date)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_tam   int := greatest(3, public.ajuste_de('liga_tamanho', 10));
  v_div   text;
  v_freq  int;
  v_liga  bigint;
  v_cheia bigint;
  v_sala  bigint;
begin
  if not exists (select 1 from public.perfil where user_id = p_user and participa_liga) then
    return null;
  end if;
  if exists (select 1 from public.liga_fechamento where semana = p_semana) then
    return null;
  end if;

  select m.liga_id into v_liga
  from public.liga_membro m join public.liga l on l.id = m.liga_id
  where m.user_id = p_user and l.semana = p_semana
  limit 1;
  if v_liga is not null then return v_liga; end if;

  /* duas pessoas pontuando no mesmo instante nao podem abrir dois
     grupos sozinhos: uma espera a outra terminar */
  perform pg_advisory_xact_lock(hashtext('liga:' || p_semana::text));

  /* a mesma pessoa em dois aparelhos: enquanto esperava, o outro
     ja pode ter colocado ela num grupo */
  select m.liga_id into v_liga
  from public.liga_membro m join public.liga l on l.id = m.liga_id
  where m.user_id = p_user and l.semana = p_semana
  limit 1;
  if v_liga is not null then return v_liga; end if;

  insert into public.total_xp (user_id) values (p_user) on conflict (user_id) do nothing;
  select coalesce(t.divisao, 'branca') into v_div from public.total_xp t where t.user_id = p_user;
  select p.treinos_semana into v_freq from public.perfil p where p.user_id = p_user;

  v_sala := public.sala_da_semana(p_user, p_semana);

  if v_sala is not null then
    select l.id into v_liga from public.liga l where l.semana = p_semana and l.sala_id = v_sala limit 1;
    if v_liga is null then
      insert into public.liga (semana, divisao, frequencia, sala_id)
      values (p_semana, v_div, v_freq, v_sala)
      returning id into v_liga;
    end if;
  else
    v_div := public.divisao_da_corrida(v_div, p_semana);

    /* primeiro quem ainda nao tem 3, depois quem tem vaga, e o ritmo desempata */
    select g.id into v_liga
    from (
      select l.id, l.frequencia,
             (select count(*) from public.liga_membro x where x.liga_id = l.id) as n
      from public.liga l
      where l.semana = p_semana and l.sala_id is null and l.divisao = v_div
    ) g
    where g.n < v_tam + 2
    order by
      (g.n < 3) desc,
      (g.n < v_tam) desc,
      case when v_freq is null or g.frequencia is null then 99 else abs(g.frequencia - v_freq) end,
      g.n,
      g.id
    limit 1;

    if v_liga is null then
      /* todos lotados: um deles se divide, e ninguem comeca sozinho */
      select l.id into v_cheia
      from public.liga l
      where l.semana = p_semana and l.sala_id is null and l.divisao = v_div
      order by case when v_freq is null or l.frequencia is null then 99 else abs(l.frequencia - v_freq) end, l.id
      limit 1;

      insert into public.liga (semana, divisao, frequencia)
      values (p_semana, v_div, v_freq)
      returning id into v_liga;

      update public.liga_membro set liga_id = v_liga
      where liga_id = v_cheia and user_id in (
        select user_id from public.liga_membro where liga_id = v_cheia
        order by entrou_em desc, user_id limit 2
      );
    end if;
  end if;

  insert into public.liga_membro (liga_id, user_id, xp_semana)
  values (v_liga, p_user, (
    select coalesce(sum(xp), 0) from public.pontos where user_id = p_user and semana = p_semana
  ))
  on conflict do nothing;

  update public.liga set comecou_em = now()
  where id = v_liga and comecou_em is null
    and (select count(*) from public.liga_membro where liga_id = v_liga) >= 2;

  return v_liga;
end $$;
revoke all on function public.colocar_na_liga(uuid, date) from public, anon, authenticated;
