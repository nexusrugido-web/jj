import { register } from 'node:module';
register('./como-vite.mjs', import.meta.url);

import 'fake-indexeddb/auto';

/* ============================================================
   O QUE CADA COISA VALE

   O estudo sozinho não pode subir ninguém de divisão, o bônus de
   ritmo é da semana do treino (e não da semana em que a pessoa
   registrou), e quem salva um treino vê o que entrou e o que faltou.
   ============================================================ */
const { db } = await import('../src/db/db.js');
const xp = await import('../src/lib/xp.js');
const { MINIMO_PRA_SUBIR } = await import('../src/lib/liga.js');
const { hoje, addDias } = await import('../src/lib/utils.js');

let falhas = 0;
const ok = (nome, real, esperado) => {
  const bom = JSON.stringify(real) === JSON.stringify(esperado);
  if (!bom) falhas++;
  console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `: veio ${JSON.stringify(real)}, esperado ${JSON.stringify(esperado)}`}`);
};
await db.open();

/* ---------- só estudando ---------- */
const seg = xp.semanaDe();
for (let d = 0; d < 7; d++) {
  for (let i = 0; i < 6; i++) await xp.darXp('quizAcerto', { refId: `q${d}:${i}`, data: addDias(seg, d) });
  for (let i = 0; i < 2; i++) await xp.darXp('aula', { refId: `a${d}:${i}`, data: addDias(seg, d) });
}
const soma = (await db.pontos.toArray()).reduce((a, p) => a + p.xp, 0);
ok('a semana inteira de estudo para em 60', soma, 60);
ok('só estudo não chega no mínimo de nenhuma divisão', soma < Math.min(...Object.values(MINIMO_PRA_SUBIR)), true);
ok('o app sabe dizer que o estudo chegou no limite', await xp.estudoNoTeto('aula', seg), true);
ok('treino não tem esse limite', await xp.estudoNoTeto('treino', seg), false);
ok('"Revisão no prazo" não aparece como coisa que dá ponto', !!xp.EVENTOS.revisao && !xp.EVENTOS.revisao.antigo, false);

/* ---------- o ritmo da semana do treino ---------- */
await db.pontos.clear();
const passada = addDias(seg, -1); // domingo da semana passada
const antes = [2, 3, 4].flatMap((n) => [0, 1].map((k) => ({ data: addDias(seg, -7 * n + k) })));
const bonus = await xp.checarConsistencia([{ data: passada }, { data: addDias(seg, -7) }, ...antes], passada);
ok('treino de domingo registrado na segunda ganha o ritmo da semana dele', [bonus?.xp, bonus?.semana], [25, addDias(seg, -7)]);

/* ---------- o que entrou e o que faltou ---------- */
await db.pontos.clear();
const cheio = { partnerId: 1, ptsMeus: ['queda'] };
const semParceiro = { ptsMeus: ['queda'] };
const semLance = { partnerId: 1 };
const premiar = (extra) => xp.premiarTreino({ s: { data: hoje(), tipo: 'gi' }, id: 1, rolas: [], sessions: [], ...extra });
const r1 = await premiar({ rolas: [cheio, cheio, semParceiro, semLance] });
ok('dois rolas completos: +24', [r1.total, r1.ganhos.map((g) => g.xp)], [24, [24]]);
ok('falta a anotação, o parceiro e o lance', r1.faltas.map((f) => f.xp), [20, 12, 12]);
const r2 = await premiar({ s: { data: hoje(), tipo: 'gi', nota: 'segurei a base na meia-guarda' }, rolas: [cheio, cheio, cheio, semLance] });
ok('completou depois: só entra o que faltava', [r2.total, r2.faltas.map((f) => f.xp)], [32, [12]]);
const r3 = await premiar({ id: 2, rolas: [cheio, cheio, semLance, semLance] });
ok('segundo treino do dia não promete ponto que o limite do dia já fechou', [r3.total, r3.faltas], [24, []]);
await db.pontos.clear();
const r4 = await premiar({ s: { data: hoje(), tipo: 'drill' }, rolas: [semLance] });
ok('drill não cobra rola', r4.faltas.map((f) => f.xp), [20]);
await db.pontos.clear();
const r5 = await premiar({ s: { data: hoje(), tipo: 'competicao', competicao: { evento: 'Copa' } }, competicao: true, rolas: [{ adversario: 'Zé', ptsMeus: ['queda'] }, {}] });
ok('competição: 30 mais a luta, e a luta em branco não é cobrada', [r5.total, r5.faltas.map((f) => f.xp)], [42, [20]]);

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
