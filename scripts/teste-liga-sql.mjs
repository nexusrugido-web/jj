import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs/promises';

/* ============================================================
   QUEM CAI COM QUEM NA LIGA (supabase/75-liga-grupos.sql)

   Num Postgres de mentira, com o fechamento de verdade
   (35-liga-lesao.sql). `--antigo` roda a regra anterior, pra
   provar que este teste pega o defeito.
   ============================================================ */
const ler = (f) => fs.readFile(new URL(`../supabase/${f}`, import.meta.url), 'utf8');
const funcao = (sql, nome) => {
  const de = sql.indexOf(`create or replace function public.${nome}(`);
  return sql.slice(de, sql.indexOf('end $$;', de) + 7);
};
const antigo = process.argv.includes('--antigo');
const pg = new PGlite();
const liga = await ler('liga.sql');
await pg.exec(`
  create role anon; create role authenticated;
  create table perfil(user_id uuid primary key, participa_liga boolean default true, treinos_semana int, lesao_desde date);
  create table total_xp(user_id uuid primary key, divisao text default 'branca', semana date, xp_semana int default 0, atualizado timestamptz);
  create table pontos(user_id uuid, evento text, xp int, ref_id text, detalhe text, data date, semana date, mes text, unique(user_id, evento, ref_id));
  create table liga(id bigserial primary key, semana date, divisao text, frequencia int, sala_id bigint, comecou_em timestamptz);
  create table liga_membro(liga_id bigint, user_id uuid, xp_semana int default 0, entrou_em timestamptz default clock_timestamp(),
    posicao_final int, resultado text, divisao_antes text, divisao_depois text, primary key(liga_id, user_id));
  create table liga_fechamento(semana date primary key, subiram int, desceram int);
  create table ajuste(id text, valor int); insert into ajuste values ('liga_tamanho', 4), ('liga_corte', 1);
  create function ajuste_de(p text, d int) returns int language sql stable as $$ select coalesce((select valor from ajuste where id = p), d) $$;
  create function semana_atual() returns date language sql as $$ select '2026-12-28'::date $$;
  create function sala_da_semana(p_user uuid, p_semana date) returns bigint language sql stable as $$ select nullif(current_setting('teste.sala', true), '')::bigint $$;
`);
await pg.exec(liga.slice(liga.indexOf('create or replace function public.divisoes()'), liga.indexOf('$$;', liga.indexOf('function public.divisao_abaixo')) + 3));
const minimo = await ler('liga-resultado.sql');
const deMin = minimo.indexOf('create or replace function public.minimo_pra_subir');
await pg.exec(minimo.slice(deMin, minimo.indexOf('$$;', deMin) + 3));
await pg.exec(funcao(await ler('35-liga-lesao.sql'), 'fechar_semana'));
if (antigo) await pg.exec(funcao(await ler('sala.sql'), 'colocar_na_liga'));
else { const novo = await ler('75-liga-grupos.sql'); await pg.exec(novo); await pg.exec(novo); }

let falhas = 0;
const ok = (nome, bom, veio = '') => { if (!bom) falhas++; console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `: veio ${JSON.stringify(veio)}`}`); };
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const linhas = async (q, p) => (await pg.query(q, p)).rows;
const limpar = () => pg.exec("truncate perfil, total_xp, pontos, liga, liga_membro, liga_fechamento; select set_config('teste.sala', '', false)");
const pessoa = async (n, divisao = 'branca') => {
  await pg.query('insert into perfil(user_id, treinos_semana) values ($1, $2)', [uid(n), 1 + (n % 5)]);
  await pg.query('insert into total_xp(user_id, divisao) values ($1, $2)', [uid(n), divisao]);
};
const entra = (n, semana = '2026-12-21') => pg.query('select colocar_na_liga($1, $2)', [uid(n), semana]);
const grupos = (semana = '2026-12-21') => linhas(`
  select l.id, count(*)::int as n, array_agg(distinct t.divisao) as divs from liga l
  join liga_membro m on m.liga_id = l.id join total_xp t on t.user_id = m.user_id
  where l.semana = $1 group by l.id order by l.id`, [semana]);

/* ---------- o tamanho do grupo, com 1 a 40 pessoas chegando ---------- */
await limpar();
const ruins = [];
for (let n = 1; n <= 40; n++) {
  await pessoa(n); await entra(n); await entra(n);
  const g = (await grupos()).map((x) => x.n);
  const soma = g.reduce((a, b) => a + b, 0);
  if (soma !== n || g.some((x) => x > 6) || (n >= 3 && g.some((x) => x < 3))) ruins.push({ n, g });
}
ok('de 3 a 40 pessoas: todo grupo tem de 3 a 6, e cada pessoa está em um só', !ruins.length, ruins.slice(0, 3));

/* ---------- 400 pessoas, em 4 divisões, na segunda semana ---------- */
await limpar();
const DIVS = ['branca', 'azul', 'roxa', 'marrom'];
let pior = 0;
for (let n = 1; n <= 400; n++) { await pessoa(n, DIVS[n % 4]); await entra(n, '2026-12-14'); }
for (let n = 1; n <= 400; n++) { const t = performance.now(); await entra(n); pior = Math.max(pior, performance.now() - t); }
const cheia = await grupos();
ok('400 pessoas: todas entram, cada uma num grupo só, de 3 a 6', cheia.reduce((x, y) => x + y.n, 0) === 400 && cheia.every((x) => x.n >= 3 && x.n <= 6), cheia.filter((x) => x.n < 3 || x.n > 6));
ok('e ninguém corre com outra divisão', cheia.every((x) => x.divs.length === 1), cheia.filter((x) => x.divs.length > 1).slice(0, 3));
ok('entrar na liga cheia leva menos de 1 segundo', pior < 1000, pior);

/* ---------- divisão com bastante gente corre separada ---------- */
await limpar();
for (let n = 1; n <= 24; n++) { await pessoa(n, n % 2 ? 'branca' : 'preta'); await entra(n, '2026-12-14'); }
await pessoa(25, 'marrom');
for (let n = 1; n <= 25; n++) await entra(n);
let g = await grupos();
ok('Academia e Mundial cheios não se misturam', g.every((x) => !(x.divs.includes('branca') && x.divs.includes('preta'))), g);
ok('o único do Pan corre com a divisão mais próxima, o Mundial', g.some((x) => x.divs.includes('marrom') && x.divs.includes('preta')), g);

/* ---------- pouca gente: todo mundo junto ---------- */
await limpar();
for (const [i, d] of ['preta', 'branca', 'azul', 'roxa'].entries()) { await pessoa(i + 1, d); await entra(i + 1); }
g = await grupos();
ok('4 pessoas de 4 divisões: um grupo só, pra ter corrida', g.length === 1 && g[0].n === 4, g);

/* ---------- a sala continua separada ---------- */
await pg.exec("select set_config('teste.sala', '7', false)");
await pessoa(9); await entra(9);
ok('quem tem sala vai pra sala, não pro grupo', (await linhas('select l.sala_id::int as s from liga l join liga_membro m on m.liga_id = l.id where m.user_id = $1', [uid(9)]))[0].s === 7);

/* ---------- o fechamento de ponta a ponta, com um grupo que se dividiu ---------- */
await limpar();
for (let n = 1; n <= 7; n++) { await pessoa(n, 'azul'); await entra(n); }
await pg.exec("update liga_membro set xp_semana = 100 + right(user_id::text, 2)::int * 10");
await pg.exec('select * from fechar_semana()');
const fim = await linhas(`select liga_id, resultado, xp_semana, divisao_depois from liga_membro order by liga_id, xp_semana desc`);
const por = Object.values(Object.groupBy(fim, (x) => x.liga_id));
ok('7 pessoas: em cada grupo, um sobe pro Nacional e um desce pra Academia', por.length === 2 && por.every((x) =>
  x[0].resultado === 'subiu' && x[0].divisao_depois === 'roxa' && x.at(-1).resultado === 'desceu' && x.at(-1).divisao_depois === 'branca'
  && x.slice(1, -1).every((y) => y.resultado === 'ficou')), fim);
ok('semana fechada não recebe mais ninguém', (await pessoa(8), (await entra(8)).rows[0].colocar_na_liga === null));

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
