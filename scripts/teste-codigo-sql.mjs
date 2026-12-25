import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

/* CÓDIGO DE ATIVAÇÃO (SQL 72): vale uma vez e trava depois de 10 tentativas por hora. */
const [A, B] = ['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b'];
const pg = new PGlite();
await pg.exec(`
  create role anon; create role authenticated;
  create schema auth; create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  insert into auth.users values ('${A}'), ('${B}');
  create table public.assinatura(id bigserial primary key, user_id uuid, atualizado_em timestamptz);
  create table public.ativacao(codigo text primary key, assinatura_id bigint, usado_por uuid, usado_em timestamptz, expira_em timestamptz default now() + interval '1 day');
  insert into assinatura default values; insert into ativacao(codigo, assinatura_id) values ('CERTO123', 1), ('OUTRO123', 1);
  create function public.tem_premium(p uuid) returns boolean language sql as 'select true';
  create function public.minha_sala_id(p uuid) returns uuid language sql as 'select p';
  create function public.sala_da_semana(p uuid, d date) returns uuid language sql as 'select p';
  create function public.sao_amigos(a uuid, b uuid) returns boolean language sql as 'select true';
`);
const sql = await fs.readFile(new URL('../supabase/72-seguranca-codigo.sql', import.meta.url), 'utf8');
await pg.exec(sql); await pg.exec(sql); // reexecucao segura

const usar = async (quem, codigo) => {
  await pg.exec(`set test.uid = '${quem}'`);
  return (await pg.query('select * from public.ativar_codigo($1)', [codigo])).rows[0];
};
assert.equal((await usar(A, ' certo123 ')).ok, true);
assert.equal((await pg.query('select user_id from assinatura')).rows[0].user_id, A);
assert.match((await usar(B, 'CERTO123')).mensagem, /já foi usado/);
for (let i = 0; i < 9; i++) assert.match((await usar(B, `ERRADO${i}`)).mensagem, /não encontrado/);
assert.match((await usar(B, 'OUTRO123')).mensagem, /Muitas tentativas/, 'travado nem com o codigo certo');
await pg.exec("update ativacao_tentativa set em = now() - interval '61 minutes'");
assert.equal((await usar(B, 'OUTRO123')).ok, true, 'uma hora depois volta a valer');

await pg.exec('set role authenticated');
await assert.rejects(pg.query('select public.tem_premium($1)', [A]), /permission denied/);
await assert.rejects(pg.query('delete from public.ativacao_tentativa'), /permission denied/);
await pg.exec('reset role; set role anon');
await assert.rejects(pg.query("select * from public.ativar_codigo('x')"), /permission denied/);
console.log('ok    código de ativação: uso único, limite de tentativas e funções internas fechadas');
