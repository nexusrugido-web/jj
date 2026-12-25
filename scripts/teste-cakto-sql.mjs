import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

/* A CAKTO (SQL 71), do webhook ate o Premium, com o SQL de verdade: so o
   livro de vendas e os avisos de WhatsApp sao de mentira. */
const ler = (f) => fs.readFile(new URL(`../supabase/${f}`, import.meta.url), 'utf8');
const funcao = (sql, nome) => sql.match(new RegExp(`create or replace function public\\.${nome}\\([\\s\\S]*?\\nend \\$\\$;`))[0];
const U = '00000000-0000-0000-0000-000000000001';
const pg = new PGlite();
await pg.exec(`
  create role anon; create role authenticated;
  create schema auth; create table auth.users(id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  insert into auth.users values ('${U}', 'aluno@teste.com'); set test.uid = '${U}';
  create table public.n8n_segredo(id int primary key, hottok text); insert into public.n8n_segredo values (1, 'h');
  create table public.link(chave text primary key, nome text, descricao text, grupo text, ordem int, fixo boolean, url text);
  insert into public.link(chave, url) values ('assinatura_anual', 'https://pay.cakto.com.br/abc'), ('assinatura_mensal', 'https://pay.hotmart.com/A93518791H?off=1');
  create table public.aula(id text, produto_hotmart text, checkout_url text);
  create table public.ativacao(codigo text, assinatura_id bigint);
  create table public.assinatura(id bigserial primary key, user_id uuid, email_compra text, codigo_assinante text, transacao text,
    produto text, plano text, status text, vence_em timestamptz, carencia_ate timestamptz, cancelada_em timestamptz, bruto jsonb,
    origem text default 'hotmart', criado_em timestamptz default now(), atualizado_em timestamptz);
  create unique index on public.assinatura(transacao) where transacao is not null;
  create function public.uri(p text) returns text language sql immutable as $$ select p $$;
  create function public.telefone_br(p text, d text default null) returns text language sql as $$ select null::text $$;
  create table public.vendas_ajuste(id int, link_base text); insert into public.vendas_ajuste values (1, 'https://jj-theta-eight.vercel.app');
  create table public.campanha(destino text); insert into public.campanha values ('assinatura');
  create table public.recebido(id text primary key, corpo jsonb);
`);
const assinatura = await ler('assinatura.sql');
await pg.exec(funcao(assinatura, 'registrar_compra'));
await pg.exec(funcao(assinatura, 'meu_acesso'));
await pg.exec(`create function public.processar_venda(p_corpo jsonb) returns table (feito text, detalhe text) language plpgsql as $$
  declare d jsonb := p_corpo -> 'data'; n int;
  begin
    insert into public.recebido values (p_corpo ->> 'id', p_corpo) on conflict do nothing;
    get diagnostics n = row_count;
    if n = 0 then return query select 'duplicado'::text, ''::text; return; end if;
    perform public.registrar_compra(d #>> '{buyer,email}', p_corpo ->> 'event', d #>> '{purchase,transaction}',
      d #>> '{subscription,subscriber,code}', d #>> '{product,id}', d #>> '{subscription,plan,name}',
      to_timestamp((d #>> '{purchase,date_next_charge}')::numeric / 1000), p_corpo);
    return query select 'ok'::text, ''::text;
  end $$;`);
const sql = await ler('71-cakto.sql');
await pg.exec(sql); await pg.exec(sql); // reexecucao segura

const chamar = async (event, data, secret = 'seg') => (await pg.query('select * from public.webhook_cakto($1)', [JSON.stringify({ secret, event, data })])).rows[0];
const premium = async () => (await pg.query('select premium from public.meu_acesso()')).rows[0].premium;
const zerar = () => pg.exec('delete from assinatura; delete from recebido');
const pedido = (id, mais = {}) => ({ id, status: 'paid', amount: 97, currency: 'BRL', paymentMethod: 'pix', installments: 1, paidAt: new Date().toISOString(),
  customer: { email: 'Aluno@Teste.com', name: 'Aluno', phone: '5571999998888' }, product: { id: 'p1', name: 'NeuroJitsu Premium' },
  offer: { id: 'o1', name: 'Anual', price: 97 }, subscription: null, ...mais });

await assert.rejects(chamar('purchase_approved', pedido('a'), null), /segredo/, 'sem segredo cadastrado ninguem entra');
await pg.exec("update n8n_segredo set cakto = 'seg'");
await assert.rejects(chamar('purchase_approved', pedido('a'), 'errado'), /segredo/);
await assert.rejects(chamar('purchase_approved', pedido('a'), null), /segredo/);
await assert.rejects(chamar('purchase_approved', [pedido('a')]), /V1/);
assert.equal(await premium(), false);

/* so gerar o Pix, ou ter o cartao recusado, nao libera */
for (const ev of ['pix_gerado', 'purchase_refused', 'refund_requested', 'evento_novo']) await chamar(ev, pedido('a', { status: 'waiting_payment' }));
assert.equal(await premium(), false, 'Pix gerado nao e Pix pago');

await chamar('purchase_approved', pedido('a'));
assert.equal(await premium(), true, 'pago libera');
assert.equal((await chamar('purchase_approved', pedido('a'))).feito, 'duplicado', 'reenvio nao conta duas vezes');
let a = (await pg.query('select * from assinatura')).rows;
assert.equal(a.length, 1);
assert.equal(a[0].origem, 'cakto');
const dias = Math.round((new Date(a[0].vence_em) - Date.now()) / 86400000);
assert.ok(dias >= 366 && dias <= 368, `um ano e a folga: ${dias}`);
const minha = async () => (await pg.query('select public.minha_assinatura() as m')).rows[0].m;
assert.equal((await minha()).renova, false, 'pagamento unico nao promete renovar');
assert.ok(!JSON.stringify((await pg.query('select * from recebido')).rows).includes('"seg"'), 'o segredo nao fica guardado');
await chamar('refund', pedido('a', { status: 'refunded' }));
assert.equal(await premium(), false, 'reembolso tira');

/* assinatura: cancelar repete o pedido pago, e o periodo pago continua */
await zerar();
const sub = { subscription: { id: 's1', next_payment_date: '2099-01-10T10:00:00-03:00' } };
await chamar('purchase_approved', pedido('b', sub));
assert.equal((await minha()).renova, true);
await chamar('subscription_canceled', pedido('b', { status: 'scheduled', subscription: { id: 's1', next_payment_date: null } }));
assert.equal(await premium(), true, 'cancelou: fica ate o fim do que pagou');
await chamar('chargeback', pedido('b', { status: 'chargedback' }));
assert.equal(await premium(), false, 'contestou o pagamento: sai');

await chamar('checkout_abandonment', { customerEmail: 'x@y.com', customerName: 'X', offer: { id: 'o1' }, product: { id: 'p1' }, createdAt: '2026-01-01' });
assert.match((await pg.query("select public.recuperacao_link('a@b.com','A','cakto:p1','carrinho',null,null) as l")).rows[0].l, /^https:\/\/pay\.cakto/);
assert.equal((await pg.query('select destino from campanha')).rows[0].destino, 'anual');
assert.equal((await pg.query("select url from link where chave = 'assinatura_mensal'")).rows[0].url, null);
assert.equal((await pg.query('select link_base from vendas_ajuste')).rows[0].link_base, 'https://app.nexusrugido.com');
console.log('ok    cakto: segredo, pagamento, reenvio, reembolso, cancelamento e abandono');
process.exit(0);
