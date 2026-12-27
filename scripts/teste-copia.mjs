import { PGlite } from '@electric-sql/pglite';
import { copiar, sqlDeRestaurar, sobrando } from './copia-do-banco.mjs';

/* ============================================================
   A CÓPIA DO BANCO TEM QUE VOLTAR IGUAL

   Copia um banco de mentira, restaura num vazio e compara: dados,
   regras de acesso, gatilhos e contadores.
   ============================================================ */
let falhas = 0;
const ok = (nome, bom, veio = '') => { if (!bom) falhas++; console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `: veio ${JSON.stringify(veio)}`}`); };
const vazio = async () => {
  const pg = new PGlite();
  await pg.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, encrypted_password text, phone text, confirmed_at timestamptz generated always as (null::timestamptz) stored);
    create table auth.identities(id uuid primary key, user_id uuid, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;`);
  return pg;
};
const linhas = (pg) => async (q) => (await pg.query(q)).rows;

const a = await vazio();
await a.exec(`
  create table public.registros(id bigint generated always as identity primary key, user_id uuid references auth.users(id) on delete cascade, dados jsonb, tags text[], grande bigint, criado timestamptz default now(), "Nome Estranho" text);
  create table public.log(id bigserial primary key, n int check (n > 0));
  create index registros_dono on public.registros(user_id);
  create function public.anota() returns trigger language plpgsql as $$ begin insert into public.log(n) values (1); return new; end $$;
  create function public.secreta() returns int language sql security definer as $$ select count(*)::int from public.registros $$;
  revoke all on function public.secreta() from public;
  create trigger tg after insert on public.registros for each row execute function public.anota();
  create view public.resumo with (security_invoker=true) as select count(*) as n from public.registros;
  alter table public.registros enable row level security;
  create policy "só o dono" on public.registros for select to authenticated using (user_id = auth.uid());
  grant select on public.registros to authenticated;
  insert into auth.users(id, email, encrypted_password) values ('00000000-0000-4000-8000-000000000001', 'a@b.c', '$2a$10$x');
  insert into public.registros(user_id, dados, tags, grande, "Nome Estranho") values
    ('00000000-0000-4000-8000-000000000001', '{"nota":"d''água \\\\ \\"aspas\\"\\n$$ ação 🥋"}', array['x,y', null, ''], 9007199254740993, E'linha\\nnova''; drop table x; --'),
    ('00000000-0000-4000-8000-000000000001', null, null, null, null);`);
const copia = JSON.parse(JSON.stringify(await copiar(linhas(a))));
const b = await vazio();
await b.exec(sqlDeRestaurar(copia));
const volta = await copiar(linhas(b));
ok('os dados voltam idênticos, com acento, aspas, emoji e número grande', JSON.stringify(volta.tabelas) === JSON.stringify(copia.tabelas), volta.tabelas);
ok('a estrutura volta idêntica', JSON.stringify(volta.estrutura) === JSON.stringify(copia.estrutura), volta.estrutura.filter((x, i) => x.sql !== copia.estrutura[i]?.sql).slice(0, 2));
const [p] = await linhas(b)("select has_function_privilege('anon', 'public.secreta()', 'execute') as chama, has_table_privilege('anon', 'public.registros', 'select') as le");
ok('quem não podia chamar nem ler continua sem poder', !p.chama && !p.le, p);
await b.exec("set role authenticated; set t.uid = '00000000-0000-4000-8000-000000000002'");
ok('um aluno não vê o treino do outro depois de restaurar', (await linhas(b)('select * from public.registros')).length === 0);
await b.exec('reset role; insert into public.registros(grande) values (1)');
ok('registro novo não repete o número, e o gatilho funciona', (await linhas(b)('select max(id)::int as m, (select count(*)::int from log) as l from registros')).every((x) => x.m === 3 && x.l === 3));

const dias = Array.from({ length: 70 }, (_, i) => `banco-${new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10)}-1200.json.gz`);
const apaga = sobrando([...dias, 'outra-coisa.zip', 'neurojitsu-2026-01-01.dump']);
ok('guarda as 30 mais novas e a primeira de cada mês, e só mexe nas suas', apaga.length === 38 && !apaga.includes(dias[0]) && !apaga.includes(dias[31]) && apaga.every((f) => f.startsWith("banco-")), apaga.length);
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
