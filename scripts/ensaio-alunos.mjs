import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs/promises';

/* ============================================================
   ENSAIO COM MUITOS ALUNOS: 50, 200 e 400, um ano de uso cada

   Num Postgres local (PGlite), nunca no banco no ar. O peso de cada
   linha é a média medida no banco no ar em 27/12/2026; a quantidade
   por aluno é suposição: 30% intensos (3 treinos por semana, 3 rolas,
   3 aulas) e 70% médios (2, 2 e 1), todos ativos o ano inteiro.
   Não entra no check. Rodar: node scripts/ensaio-alunos.mjs
   ============================================================ */
/* tabela do app: [bytes do JSON, linhas do intenso, linhas do médio] */
const REGISTROS = {
  sessions: [623, 156, 104], rolls: [816, 468, 208], aulasVistas: [397, 156, 52], videoEventos: [262, 624, 208],
  quizRespostas: [252, 104, 52], techniques: [534, 100, 40], attackPlans: [1076, 30, 8], milestones: [347, 42, 25],
  partners: [290, 15, 8], goals: [350, 10, 5], settings: [1364, 1, 1],
  /* só o ponto que a liga não confirma sobe pra cá (T3); 10% por folga */
  pontos: [315, 83, 42],
};
const PONTOS = [832, 416]; // medido na T3
const MEDIDA = [470, 160]; // 91 dias (SQL 77)
const FIXO_MB = 35.9 - 3.3; // o banco no ar sem os dados dos alunos: acervo, sistema e bancos do Supabase

const ler = (f) => fs.readFile(new URL(`../supabase/${f}`, import.meta.url), 'utf8');
const bloco = (sql, de, ate) => { const i = sql.indexOf(de); return sql.slice(i, sql.indexOf(ate, i) + ate.length); };
const pg = new PGlite();
const schema = await ler('schema.sql');
await pg.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create table auth.users(id uuid primary key, email text, created_at timestamptz not null default now(), n int);
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  create function public.hoje_br() returns date language sql stable as $$ select current_date $$;
  create function public.sou_admin() returns boolean language sql stable as $$ select true $$;
  create table public.perfil(user_id uuid primary key, nome text);
  create table public.assinatura(user_id uuid, status text);
  create table public.compra_aula(user_id uuid);
  create table public.funil_evento(user_id uuid, dia date, passo text, detalhe text default '', criado_em timestamptz default now(), primary key(user_id, dia, passo, detalhe));
  create table public.notificacao_envio(user_id uuid, tipo text, dia date, enviado_em timestamptz, corpo text, primary key(user_id, tipo, dia));
  create index on public.notificacao_envio(user_id, enviado_em desc);
`);
await pg.exec(schema.slice(schema.indexOf('-- ---------- helper'), schema.indexOf('-- ---------- perfil')));
await pg.exec('drop index if exists registros_user_idx, registros_dados_gin'); // no ar não existem mais
await pg.exec(bloco(await ler('comunidade.sql'), 'create table if not exists public.pontos', ');'));
await pg.exec('create index if not exists pontos_user_semana on pontos(user_id, semana); create index if not exists pontos_user_mes on pontos(user_id, mes)');
await pg.exec(bloco(await ler('medicao.sql'), 'create table if not exists public.estudo_medida', 'estudo_medida (video_id, dia);'));
await pg.exec(await ler('78-leads.sql'));
await pg.exec(await ler('79-limites.sql'));

const colunas = (await pg.query("select column_name c from information_schema.columns where table_name = 'pontos'")).rows.map((r) => r.c);
const extra = ['semana', 'mes'].filter((c) => colunas.includes(c));

async function encher(de, ate) {
  await pg.exec(`insert into auth.users(id, email, n) select gen_random_uuid(), 'aluno' || n || '@exemplo.com', n from generate_series(${de}, ${ate}) n`);
  const quem = `auth.users u where u.n between ${de} and ${ate}`;
  const q = (i, m) => `generate_series(1, case when u.n % 10 < 3 then ${i} else ${m} end) g`;
  /* em ordem de dia, com os alunos misturados, como chega de verdade */
  const partes = Object.entries(REGISTROS).map(([t, [b, i, m]]) => `select u.id, '${t}' t, ${b} b, now() - random() * interval '365 days' em from auth.users u, ${q(i, m)} where u.n between ${de} and ${ate}`);
  await pg.exec(`insert into registros(id, user_id, tabela, dados, created_at, updated_at)
    select gen_random_uuid(), id, t, jsonb_build_object('data', to_char(em, 'YYYY-MM-DD'), 'x', repeat('x', b - 40)), em, em
    from (${partes.join(' union all ')}) x order by em`);
  await pg.exec(`insert into pontos(user_id, evento, xp, ref_id, detalhe, data${extra.map((c) => `, ${c}`).join('')})
    select id, 'rola', 12, gen_random_uuid()::text, 'Rola completo', d${extra.includes('semana') ? ", date_trunc('week', d)::date" : ''}${extra.includes('mes') ? ", to_char(d, 'YYYY-MM')" : ''}
    from (select u.id, (now() - random() * interval '365 days')::date d from auth.users u, ${q(...PONTOS)} where u.n between ${de} and ${ate}) x order by d`);
  await pg.exec(`insert into estudo_medida(user_id, dia, evento, tela, tipo, alvo, video_id)
    select u.id, current_date - (random() * 91)::int, 'exibiu', 'estudo', 'rec', 'passar-guarda', substr(md5(random()::text), 1, 11) from auth.users u, ${q(...MEDIDA)} where u.n between ${de} and ${ate}`);
  await pg.exec(`insert into notificacao_envio select u.id, 'dia', current_date - g, now() - g * interval '1 day', repeat('x', 110) from auth.users u, generate_series(1, 120) g where u.n between ${de} and ${ate}`);
  await pg.exec(`insert into perfil select u.id, 'Aluno ' || u.n from ${quem}`);
  await pg.exec(`insert into funil_evento(user_id, dia, passo) select u.id, current_date - g * 15, 'oferta_vista' from auth.users u, generate_series(1, 20) g where u.n between ${de} and ${ate}`);
  await pg.exec(`insert into lead(user_id) select u.id from ${quem} and u.n % 2 = 0`);
  /* 1 em cada 5 linhas foi editada depois: a versão velha deixa buraco no disco */
  await pg.exec(`update registros r set dados = dados || '{"ed":1}' from auth.users u where u.id = r.user_id and u.n between ${de} and ${ate} and abs(hashtext(r.id::text)) % 5 = 0`);
  await pg.exec('vacuum analyze');
}

const tempo = async (sql) => { const t = performance.now(); await pg.query(sql); return Math.round(performance.now() - t); };
const saida = []; const tempos = [];
let tem = 0;
for (const n of [50, 200, 400]) {
  await encher(tem + 1, n); tem = n;
  const v = (await pg.query('select public.limites_do_app() v')).rows[0].v;
  const mb = v.dos_alunos / 1048576;
  saida.push({ alunos: n, 'MB dos alunos': +mb.toFixed(1), 'MB por aluno': +(mb / n).toFixed(2), 'banco em 12 meses': Math.round(FIXO_MB + mb), 'com 25% de folga': Math.round(FIXO_MB + mb * 1.25) });
  const eu = (await pg.query('select id from auth.users where n = 1')).rows[0].id;
  tempos.push({
    alunos: n,
    'aparelho novo baixa tudo (ms)': await tempo(`select * from registros where user_id = '${eu}' order by updated_at`),
    'só o que mudou (ms)': await tempo(`select * from registros where user_id = '${eu}' and updated_at > now() - interval '1 day'`),
    'Admin, limites (ms)': await tempo('select public.limites_do_app()'),
    'Admin, leads (ms)': await tempo('select public.leads_do_app()'),
  });
}
console.table(saida);
console.table(tempos);
console.table((await pg.query(`select relname tabela, round(pg_total_relation_size(oid) / 1048576.0, 1)::float mb, round(pg_indexes_size(oid) / 1048576.0, 1)::float indices
  from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace order by 2 desc limit 5`)).rows);
process.exit(0);
