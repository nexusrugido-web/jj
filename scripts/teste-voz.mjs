import { register } from 'node:module';
register('./como-vite.mjs', import.meta.url);

/* ============================================================
   FALAR O TREINO

   O que dava errado na voz: o eco do Android, a frase de legenda
   que o Whisper inventa no silêncio, a dica que volta como texto e
   o parceiro que virava outra pessoa pelo pedaço do nome.
   ============================================================ */
const { textoDaTranscricao, limparRepeticao, dicaDaTranscricao, acharPorNome, formatoDeGravacao, tecnicasDaFala, nomesDaFala, semBati, conferirTreino } = await import('../src/lib/voz.js');

let falhas = 0;
const ok = (nome, real, esperado) => {
  const bom = JSON.stringify(real) === JSON.stringify(esperado);
  if (!bom) falhas++;
  console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom ? '' : `\n      veio ${JSON.stringify(real)}, esperava ${JSON.stringify(esperado)}`}`);
};

/* transcrição */
ok('trecho normal passa', textoDaTranscricao([{ text: ' Treinei com o professor Felipe.' }, { text: ' Fiz um rola com o Maurício.' }]),
  'Treinei com o professor Felipe. Fiz um rola com o Maurício.');
ok('legenda inventada no silêncio sai', textoDaTranscricao([{ text: 'Rolei com o Ismael.' }, { text: 'Legendas pela comunidade Amara.org' }]), 'Rolei com o Ismael.');
ok('"obrigado por assistir" sai', textoDaTranscricao([{ text: 'Obrigado por assistir!' }]), '');
ok('silêncio de baixa confiança sai', textoDaTranscricao([{ text: 'Passei a guarda.' }, { text: 'Ah.', no_speech_prob: 0.9, avg_logprob: -1.4 }]), 'Passei a guarda.');
ok('fala com confiança fica mesmo com no_speech alto', textoDaTranscricao([{ text: 'Bati de triângulo.', no_speech_prob: 0.7, avg_logprob: -0.3 }]), 'Bati de triângulo.');
ok('trecho repetido em loop sai', textoDaTranscricao([{ text: 'Fiz duas quedas.' }, { text: 'Fiz duas quedas.' }, { text: 'Fiz duas quedas.' }]), 'Fiz duas quedas.');
const dica = dicaDaTranscricao({ professores: ['Felipe'], parceiros: ['Maurício', 'Ismael'] });
ok('a dica que volta como texto sai', textoDaTranscricao([{ text: 'Raspagem, passagem de guarda, montada, pegada nas costas.' }], '', dica), '');
ok('sem segmentos, usa o texto inteiro', textoDaTranscricao(null, 'Open mat de uma hora.'), 'Open mat de uma hora.');
ok('bloco repetido coladinho sai', limparRepeticao('fiz um rola fiz um rola com o Maurício'), 'fiz um rola com o Maurício');

/* a dica */
ok('a dica traz os nomes da pessoa', /Professor Felipe\. .*Rolei com Maurício, Ismael\./.test(dica), true);
const muitos = Array.from({ length: 200 }, (_, i) => `Parceiro${i}`);
ok('a dica cabe no limite do Whisper', dicaDaTranscricao({ parceiros: muitos }).length <= 600, true);
ok('com muita gente, as palavras do tatame continuam', dicaDaTranscricao({ parceiros: muitos }).includes('mata-leão'), true);

/* o cadastro pelo nome */
const gente = [{ id: 1, nome: 'Maurício Souza' }, { id: 2, nome: 'Mariana' }, { id: 3, nome: 'Ismael' }, { id: 4, nome: 'João Pedro' }, { id: 5, nome: 'João Paulo' }];
ok('nome sem acento acha', acharPorNome(gente, 'ismael')?.id, 3);
ok('primeiro nome acha quando é de uma pessoa só', acharPorNome(gente, 'Mauricio')?.id, 1);
ok('pedaço do nome não vira outra pessoa', acharPorNome(gente, 'Ana'), null);
ok('primeiro nome de duas pessoas não chuta', acharPorNome(gente, 'João'), null);
ok('sobrenome diferente é gente nova', acharPorNome(gente, 'Maurício Lima'), null);
ok('nome vazio não acha', acharPorNome(gente, ''), null);

/* o formato */
ok('iPhone grava mp4', formatoDeGravacao({ isTypeSupported: (m) => m === 'audio/mp4' }).ext, 'mp4');
ok('Chrome grava webm com opus', formatoDeGravacao({ isTypeSupported: (m) => m.startsWith('audio/webm') }).mime, 'audio/webm;codecs=opus');

/* só o que tem a ver com a fala vai pra IA */
const { SEED } = await import('../src/db/seed.js');
const tecnicas = SEED.techniques.filter((t) => !(t.tags || []).includes('posicao')).map((t) => t.pt);
const vao = (fala, ...quais) => { const l = tecnicasDaFala(fala, tecnicas); return [l.length <= 18, ...quais.map((q) => l.includes(q))]; };
ok('"raspei da X por trás" leva a raspagem certa', vao('raspei ela da X por trás', 'Raspagem de X-guard para trás'), [true, true]);
ok('"chave de braço dos cem quilos" leva o armlock dos 100kg', vao('finalizei de chave de braço dos cem quilos', 'Armlock dos 100kg'), [true, true]);
ok('erro de uma letra ainda acha', vao('peguei ele de guilotina', 'Guilhotina'), [true, true]);
ok('passei no toureando e de knee cut', vao('passei no toureando, depois de knee cut', 'Passagem toureando', 'Passagem de joelho cortando (knee cut)'), [true, true, true]);
ok('"fiz uma raspagem" sozinho não leva a lista de raspagens', tecnicasDaFala('hoje fiz uma raspagem', tecnicas), []);
const turma = ['Ismael', 'Lucas', 'Ana', 'Thiago', 'Bruna'];
ok('vai só quem foi citado, mesmo com a grafia trocada', nomesDaFala('rolei com o ismail e o Tiago, fiz duas quedas', turma).sort(), ['Ismael', 'Thiago']);
ok('ninguém citado, ninguém vai', nomesDaFala('quatro rolas, fiz duas quedas e passei uma guarda', turma), []);
ok('"bati de" vira quem foi finalizado', [semBati('Bati de mata-leão no primeiro.'), semBati('ele bateu, eu bati.'), semBati('combati bem')],
  ['fui finalizado de mata-leão no primeiro.', 'ele bateu, eu fui finalizado.', 'combati bem']);

/* o que a IA devolve vira os campos do treino */
const ev = (quem, acao, tecnica = '', vezes = 1) => ({ quem, acao, tecnica, vezes });
const t = conferirTreino({
  tipo: 'gi', professor: 'Felipe', academia: 'Alliance', tecnicas: [{ nome: 'Fuga de quadril', reps: 30 }, { nome: '' }],
  rolas: [
    { parceiro: 'Tiago', duracao: 5, eventos: [ev('eu', 'raspagem', 'Raspagem de tesoura', 2), ev('outro', 'passagem', 'técnica que não existe'), ev('eu', 'vantagem', '', 3), ev('outro', 'finalizacao', 'Triângulo', 2)] },
    { parceiro: 'Lucas', duracao: 0, eventos: [ev('eu', 'finalizacao', 'Armlock')] }],
}, { texto: 'aula do Felipe, rolei com o tiago', tecnicas, parceiros: turma, professores: ['Felipe'], academias: ['Alliance'] });
ok('nome que ninguém falou sai', [t.professor, t.academia, t.rolas[1].parceiro], ['Felipe', '', '']);
ok('técnica ganha o nome inteiro do catálogo', t.tecnicas, [{ nome: 'Fuga de quadril (shrimp)', reps: 30 }]);
ok('os acontecimentos viram os campos do rola', t.rolas[0], {
  parceiro: 'Thiago', duracao: 5, ptsMeus: ['raspagem', 'raspagem'], ptsDele: ['passagem'], tecMeus: { raspagem: ['Raspagem de tesoura'] }, tecDele: {},
  vantMinhas: 3, vantDele: 0, subsAplicadas: [], subsSofridas: ['Triângulo', 'Triângulo'],
});
const quem = (nome, parceiros) => conferirTreino({ rolas: [{ parceiro: nome, eventos: [] }] }, { texto: `rolei com ${nome}`, parceiros }).rolas[0].parceiro;
ok('grafia trocada acha o cadastro, gente parecida não', [quem('Ismail', turma), quem('Bruno', turma), quem('Marina', ['Marisa'])], ['Ismael', 'Bruno', 'Marina']);
ok('a mesma técnica não entra em dois pontos', conferirTreino({ rolas: [{ parceiro: '', eventos: [ev('eu', 'raspagem', 'Raspagem de tesoura'), ev('eu', 'costas', 'Raspagem de tesoura')] }] }, { tecnicas }).rolas[0].tecMeus, { raspagem: ['Raspagem de tesoura'] });
ok('open mat só se a pessoa disser', ['rolei com três', 'open mat hoje', 'foi treino livre'].map((texto) => conferirTreino({ tipo: 'openmat' }, { texto }).tipo), ['gi', 'openmat', 'openmat']);
ok('só o golpe fica só o golpe: o app escolhe de onde saiu', t.rolas[1].subsAplicadas, ['Armlock']);

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo');
process.exit(falhas ? 1 : 0);
