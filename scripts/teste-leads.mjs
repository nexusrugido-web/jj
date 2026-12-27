import { register } from 'node:module';
register('./como-vite.mjs', import.meta.url);
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs/promises';

/* ============================================================
   LEADS (SQL 78)

   Só o admin lê a lista, quem não aceitou não aparece nela, sair e
   apagar a conta apagam o lead, menor de 18 fica fora, e a etapa de
   cada pessoa sai certa. Roda como usuário logado, com RLS ligada.
   ============================================================ */
const { limparWhatsapp, ETAPAS } = await import('../src/lib/leads.js');
let falhas = 0;
const ok = (nome, real, esperado) => {
  const bom = JSON.stringify(real) === JSON.stringify(esperado);
  if (!bom) falhas++;
  console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `\n      veio ${JSON.stringify(real)}, esperava ${JSON.stringify(esperado)}`}`);
};

ok('whatsapp: com DDD ganha o 55, com país fica, vazio vale, torto não',
  ['(11) 91234-5678', '011 91234-5678', '+351 912 345 678', '5511912345678', ' ', '1234', 'abc'].map(limparWhatsapp),
  ['5511912345678', '5511912345678', '351912345678', '5511912345678', '', null, null]);

const pg = new PGlite();
await pg.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create table auth.users(id uuid primary key, email text, created_at timestamptz not null default now());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  create function public.hoje_br() returns date language sql stable as $$ select current_date $$;
  create function public.sou_admin() returns boolean language sql stable as $$ select current_setting('test.admin',true)='on' $$;
  create table public.registros(id uuid primary key default gen_random_uuid(), user_id uuid, tabela text, dados jsonb, deleted_at timestamptz);
  create table public.perfil(user_id uuid primary key, nome text);
  create table public.assinatura(user_id uuid, status text);
  create table public.compra_aula(user_id uuid);
  create table public.funil_evento(user_id uuid, passo text);
  alter default privileges in schema public grant all on tables to anon, authenticated; -- como o Supabase faz
`);
const sql = await fs.readFile(new URL('../supabase/78-leads.sql', import.meta.url), 'utf8');
await pg.exec(sql);
await pg.exec(sql); // reexecução segura

const nomes = ['nova', 'treina', 'viu', 'pagou', 'parou', 'muda', 'menor', 'devolveu'];
const id = Object.fromEntries(nomes.map((n, i) => [n, `00000000-0000-0000-0000-00000000a00${i}`]));
for (const n of nomes) await pg.query('insert into auth.users(id, email) values ($1, $2)', [id[n], `${n}@x.com`]);
const dia = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const reg = (n, tabela, dados) => pg.query('insert into registros(user_id, tabela, dados) values ($1,$2,$3)', [id[n], tabela, JSON.stringify(dados)]);
for (const [n, d] of [['treina', 2], ['viu', 2], ['pagou', 60], ['parou', 40], ['muda', 1]]) await reg(n, 'sessions', { data: dia(d) });
await reg('nova', 'sessions', { data: dia(-10) }); // marcado pro futuro não é treino
await pg.query("insert into funil_evento values ($1,'oferta_vista'),($2,'oferta_vista')", [id.viu, id.parou]);
await pg.query("insert into assinatura values ($1,'ativa'),($2,'reembolsada')", [id.pagou, id.devolveu]);

const como = async (n, admin = false) => {
  await pg.exec(`reset role; set test.uid='${n ? id[n] : ''}'; set test.admin='${admin ? 'on' : 'off'}'; set role ${n ? 'authenticated' : 'anon'}`);
};
const erro = async (q, p) => { try { await pg.query(q, p); return null; } catch (e) { return e.message; } };
const guardar = (quero, zap = null) => erro('select public.guardar_lead($1,$2)', [quero, zap]);
const lista = async () => { await como('nova', true); return (await pg.query('select public.leads_do_app() v')).rows[0].v; };

for (const n of ['nova', 'treina', 'viu', 'pagou', 'parou']) { await como(n); ok(`${n} aceita`, await guardar(true, n === 'viu' ? '5511912345678' : null), null); }
await como('menor'); await guardar(true);

let v = await lista();
const etapa = Object.fromEntries(v.leads.map((l) => [l.email.split('@')[0], l.etapa]));
ok('a etapa de cada um', [etapa.nova, etapa.treina, etapa.viu, etapa.pagou, etapa.parou],
  ['criou_conta', 'treinou', 'viu_oferta', 'comprou', 'parou']);
ok('quem não aceitou não sai na lista', JSON.stringify(v).includes('muda@'), false);
ok('mas conta no número da etapa', v.etapas.treinou, { contas: 2, aceitaram: 1 });
ok('reembolsado não conta como comprou', v.etapas.comprou.contas, 1);
ok('toda etapa do servidor tem nome no app', Object.keys(v.etapas).every((e) => ETAPAS.some(([x]) => x === e)), true);

await pg.exec('reset role');
await reg('menor', 'settings', { anoNascimento: new Date().getFullYear() - 15 });
v = await lista();
ok('menor de 18 que marcou mesmo assim sai da lista', JSON.stringify(v).includes('menor@'), false);
await como('menor');
ok('e o servidor não aceita de novo', await guardar(true), 'menor de 18');
ok('mas deixa sair', await guardar(false), null);

await como('viu');
ok('cada um só lê a própria linha', (await pg.query('select user_id from lead')).rows.map((r) => r.user_id), [id.viu]);
ok('ninguém escreve direto na tabela', [
  await erro("insert into lead(user_id) values ($1)", [id.muda]),
  await erro("update lead set whatsapp = '5500000000000'"),
  await erro('delete from lead'),
].every((e) => /permission denied/.test(e)), true);
ok('quem não é admin não lê a lista', await erro('select public.leads_do_app()'), 'so administrador');
ok('número torto não entra', /check constraint/.test(await guardar(true, '<script>')), true);

const minha = async () => (await pg.query('select whatsapp, aceitou_em::text from lead')).rows[0];
const antes = await minha();
await guardar(true);
ok('aceitar de novo sem número mantém o número e a data', await minha(), antes);
await guardar(true, '');
ok('apagar o número mantém a data', await minha(), { ...antes, whatsapp: null });
await guardar(false);
ok('sair apaga a linha', await minha(), undefined);

await como(null);
ok('sem login não grava nem lê', [await guardar(true), await erro('select public.leads_do_app()'), await erro('select * from lead')]
  .every((e) => /permission denied/.test(e)), true);

await pg.exec('reset role');
await pg.query('delete from auth.users where id = $1', [id.pagou]);
ok('apagar a conta apaga o lead', (await pg.query('select 1 from lead where user_id = $1', [id.pagou])).rows.length, 0);

/* a planilha: nome é texto do aluno, não pode virar fórmula no Excel */
let csv = '';
globalThis.document = { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } };
const criar = URL.createObjectURL;
URL.createObjectURL = (b) => { csv = b; return 'blob:x'; };
const { baixarPlanilha } = await import('../src/lib/planilha.js');
baixarPlanilha('x', [['a', 'A'], ['b', 'B'], ['c', 'C']], [{ a: '=HYPERLINK("http://x")', b: '+55 11 91234-5678', c: -3.5 }]);
URL.createObjectURL = criar;
ok('fórmula vira texto; telefone e número ficam iguais', (await csv.text()).split('\r\n')[1], `"'=HYPERLINK(""http://x"")";+55 11 91234-5678;-3.5`);

console.log(falhas ? `\n${falhas} falha(s)` : '\nleads: tudo certo');
process.exit(falhas ? 1 : 0);
