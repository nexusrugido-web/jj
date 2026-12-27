import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { contaDoBanco } from '../src/lib/limitesDoApp.js';

/* PAINEL DE LIMITES (SQL 79): só o admin lê, e a conta dos 70% e dos meses. */
const MB = 1048576;
const conta = (mb, resto = {}) => contaDoBanco({ banco: mb * MB, dos_alunos: 30 * MB, ativos: 20, cresceu_30d: 10 * MB, ...resto });
assert.equal(conta(349).aviso, false);
assert.equal(conta(350).aviso, true);
assert.equal(conta(400).meses, 10);
assert.equal(conta(600).meses, 0);
assert.equal(conta(100).porAtivo, 1.5);
assert.equal(conta(100, { cresceu_30d: 0 }).meses, null);
assert.equal(conta(100, { ativos: 0 }).porAtivo, null);

const pg = new PGlite();
await pg.exec(`
  create role anon; create role authenticated;
  create function public.sou_admin() returns boolean language sql stable as $$ select current_setting('test.admin',true)='on' $$;
  create table public.registros(id serial, user_id int, created_at timestamptz, updated_at timestamptz);
  insert into registros(user_id, created_at, updated_at) values
    (1, now() - interval '90 days', now()), (1, now(), now()), (2, now() - interval '90 days', now() - interval '90 days'), (2, now() - interval '90 days', now() - interval '90 days');
`);
const sql = await fs.readFile(new URL('../supabase/79-limites.sql', import.meta.url), 'utf8');
await pg.exec(sql); await pg.exec(sql);
const ler = async () => (await pg.query('select public.limites_do_app() v')).rows[0].v;
await pg.exec("set role authenticated; set test.admin='off'");
await assert.rejects(ler, /so administrador/);
await pg.exec("set test.admin='on'");
const v = await ler();
assert.equal(v.ativos, 1);
assert.equal(v.cresceu_30d, Math.round(v.dos_alunos / 4));
assert.ok(v.banco > v.dos_alunos && v.dos_alunos > 0);
await pg.exec('set role anon');
await assert.rejects(ler, /permission denied/);
console.log('limites do app: tudo certo');
process.exit(0);
