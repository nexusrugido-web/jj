import React, { useMemo, useState, useEffect } from 'react';
import Capa from '../components/Capa';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Play, Check, BookOpen, ChevronRight, Layers, Lock, Crown, Sparkles, Star,
} from 'lucide-react';
import { db } from '../db/db';
import Player from '../components/Player';
import { useApp } from '../contexto';
import {
  Card, Btn, Chip, Empty, Sheet, Busca, Seg, useToast, Diamante,
} from '../components/UI';
import {
  aulasDoTema, resumoAcervo, capa, duracaoTexto, registrarAulaVista, aulasDeEntrada,
} from '../lib/aulas';
import { aulasPara } from '../lib/motor';
import { pedidoDaRec, DIFICULDADES, PEDIDO_DO_ESTILO, descreverPedido } from '../lib/necessidades';
import { medir, origem as origemDe } from '../lib/medir';
import { TEMAS_AULA } from '../db/aulas';
import { EscolherDificuldades, MAX_DIFICULDADES } from '../components/Dificuldades';
import { acervo, acervoAberto } from '../lib/acervo';
import AulaQueDestrava, { exclusivaPara } from '../components/AulaQueDestrava';
import { minhasTecnicas, meusBuracos } from '../lib/graus';
import { recomendacoesDoAluno, chaveDaRec } from '../lib/recomendar';
import { estiloPorId } from '../db/scoring';
import { analisarJogo } from '../lib/game';
import { relativo } from '../lib/utils';
import Quiz from '../components/Quiz';
import { Linha } from '../components/Guia';
import { PERGUNTAS } from '../db/quiz';
import { useLimite } from '../components/Limite';
import { podeVer, LIMITES, RECOMENDACOES_NA_TELA, pedirOferta } from '../lib/plano';
import { Vitrine } from '../components/Plano';
import { jaComprou, ehLivre } from '../lib/pago';
import { EVENTOS, tetoEstudoSemana } from '../lib/xp';

const NENHUMA = [];

export default function Estudo() {
  const { settings, salvarSettings, rolls, partners, sessions, techniques, gradings, ligada, acesso, acervoVer } = useApp();
  const toast = useToast();
  const { liberarVideo, aviso } = useLimite(acesso);
  const faixa = settings.faixa || 'branca';

  const assistidas = useLiveQuery(() => db.aulasVistas.toArray(), [], []) || [];
  const feitas = useLiveQuery(() => db.recFeitas.toArray(), [], []) || [];
  const vistas = useMemo(() => assistidas.map((a) => a.videoId), [assistidas]);

  /* "Pra você" sai dos rolas e é do premium: no grátis a tela abre em Por tema */
  const praVoceLivre = podeVer(acesso, 'recomendacoes');
  const [aba, setAba] = useState(praVoceLivre ? 'pravoce' : 'temas');
  const [vistasNaTela, setVistasNaTela] = useState(12);
  const [ajudaPontos, setAjudaPontos] = useState(false);
  const [tema, setTema] = useState(null);
  const [busca, setBusca] = useState('');

  /* Quando outra tela manda pra cá com um tema, abre direto nele.
     Chegar na lista inteira depois de clicar em "ver aulas sobre
     isso" faz a pessoa procurar de novo o que ela já pediu. */
  useEffect(() => {
    const t = new URLSearchParams(location.search).get('tema');
    if (t) { setAba('temas'); setTema(t); }
  }, []);
  const [tipo, setTipo] = useState('todos');
  const [pagina, setPagina] = useState(0);
  const [tocando, setTocando] = useState(null);

  /* antes de abrir, o app pergunta duas coisas: este vídeo é
     vendido à parte, e ainda cabe um hoje no plano grátis */
  async function tocar(a, origem = origemDe('estudo', aba)) {
    if (!a) return;
    /* a origem vai junto com o vídeo, pra conclusão saber de onde veio */
    if (await liberarVideo(a, origem)) setTocando({ ...a, origem });
  }
  const [dorAberta, setDorAberta] = useState(null);
  const [editandoDif, setEditandoDif] = useState(false);
  const minhas = settings.dificuldades || NENHUMA;
  const marcarDificuldades = (lista) => salvarSettings({ dificuldades: lista.slice(-MAX_DIFICULDADES) });

  const resumo = useMemo(() => resumoAcervo(vistas), [vistas, acervoVer]);

  const tecnicas = useMemo(
    () => minhasTecnicas(rolls, partners, sessions, techniques, faixa, gradings, settings.graus || 0),
    [rolls, partners, sessions, techniques, faixa, gradings, settings.graus]
  );
  /* o estilo que sai dos rolas manda; o do teste só vale antes disso,
     igual ao Meu jogo */
  const estiloDosRolas = useMemo(
    () => analisarJogo(rolls, partners, sessions, faixa).estilo?.id || null,
    [rolls, partners, sessions, faixa]
  );
  const estilo = estiloDosRolas || settings.estiloDeclarado;
  const buracos = useMemo(() => meusBuracos(rolls, partners, sessions, faixa, 8, techniques), [rolls, partners, sessions, faixa, techniques]);
  const todasRecs = useMemo(
    () => recomendacoesDoAluno({ tecnicas, buracos, partners, sessions, rolls, faixa, feitas, limite: RECOMENDACOES_NA_TELA }),
    [tecnicas, buracos, partners, sessions, rolls, faixa, feitas]
  );

  const recs = todasRecs;

  /* o que o app acha que você precisa ver agora */
  const paraVoce = useMemo(() => {
    const blocos = [];
    const usados = new Set();
    /* o Pra você é do premium: só aula longa (com as "só assinantes"), nada de aula rápida */
    /* a exclusiva do Premium não entra na lista comum: ela ganha o cartão
       dourado da aula que destrava (AulaQueDestrava), em cada assunto */
    const longas = acervo().filter((a) => a.k === 'aula' && a.acesso !== 'assinantes');

    /* Cada recomendação puxa aula do assunto dela, pelo que o
       vídeo ensina, e nenhum vídeo se repete entre os blocos. */
    /* cada bloco diz de onde veio, e se caiu na reserva por não ter
       vídeo do assunto: é o que o painel mostra como pauta de gravação */
    /* a exclusiva do Premium que vai direto no assunto (nunca a mesma em dois) */
    const destravas = new Set();
    const bloco = (b, pedido, lista) => {
      const destrava = exclusivaPara(pedido, { faixa, vistas, excluir: [...destravas, ...lista.map((a) => a.id)] });
      /* sem aula grátis do assunto, a exclusiva sozinha já segura o bloco:
         é justamente o caso em que só o app tem a resposta */
      if (!lista.length && !destrava) return;
      if (destrava) destravas.add(destrava.id);
      blocos.push({
        ...b, aulas: lista, destrava, faltou: lista.every((a) => a.reserva || a.generico), pedidoTexto: descreverPedido(pedido),
      });
    };

    for (const r of recs) {
      const pedido = pedidoDaRec(r, techniques);
      const lista = aulasPara(pedido, {
        faixa,
        vistas,
        excluir: [...usados],
        quantidade: 2,
        lista: longas,
      });
      for (const a of lista) usados.add(a.id);
      bloco({ motivo: r.titulo, texto: r.texto, origem: origemDe('estudo', 'rec', chaveDaRec(r)) }, pedido, lista);
    }

    /* o que a pessoa disse que trava. Vale desde o primeiro dia,
       antes de existir rola registrado pra o app ler. */
    for (const id of minhas) {
      const d = DIFICULDADES.find((x) => x.id === id);
      if (!d) continue;
      const lista = aulasPara(d.pedido, { faixa, vistas, excluir: [...usados], quantidade: 3, lista: longas });
      for (const a of lista) usados.add(a.id);
      {
        bloco({
          motivo: d.nome,
          texto: 'Você marcou que isso te trava. Estas aulas vão direto nisso.',
          origem: origemDe('estudo', 'dificuldade', d.id),
        }, d.pedido, lista);
      }
    }

    if (PEDIDO_DO_ESTILO[estilo]) {
      const pedido = PEDIDO_DO_ESTILO[estilo];
      const lista = aulasPara(pedido, {
        faixa, vistas, excluir: [...usados], quantidade: 4, lista: longas,
      });
      {
        bloco({
          motivo: `Combina com o seu jogo`,
          texto: estiloDosRolas
            ? `Nos seus rolas, o seu estilo é ${estiloPorId(estilo).nome}. Estas aulas puxam pra esse lado.`
            : `No teste você marcou ${estiloPorId(estilo).nome}. Estas aulas puxam pra esse lado.`,
          origem: origemDe('estudo', 'estilo', estilo),
        }, pedido, lista);
      }
    }
    return blocos;
  }, [recs, faixa, vistas, estilo, estiloDosRolas, minhas, acervoVer, techniques]);

  /* quem ainda não registrou nada precisa de algo pra ver hoje,
     e não de um aviso dizendo que a tela enche depois */
  const entrada = useMemo(
    () => aulasDeEntrada({ faixa, vistas, quantidade: RECOMENDACOES_NA_TELA }),
    [faixa, vistas, acervoVer]
  );

  /* quantas aulas e quantas vistas em cada tema, numa passada só */
  const contagemTemas = useMemo(() => {
    const v = new Set(vistas);
    const c = {};
    for (const a of acervoAberto()) {
      for (const t of a.tm) {
        c[t] = c[t] || { n: 0, vistos: 0 };
        c[t].n += 1;
        if (v.has(a.id)) c[t].vistos += 1;
      }
    }
    return c;
  }, [vistas, acervoVer]);

  const doTema = useMemo(
    () => (tema ? aulasDoTema(tema, { faixa, vistas, busca, tipo, pagina }) : null),
    [tema, faixa, vistas, busca, tipo, pagina, acervoVer]
  );

  const aulasDaDor = useMemo(() => {
    const d = DIFICULDADES.find((x) => x.id === dorAberta);
    return d ? aulasPara(d.pedido, { faixa, vistas, quantidade: 5, lista: acervoAberto() }) : [];
  }, [dorAberta, faixa, vistas, acervoVer]);

  /* o que o app mostrou, pra o painel saber se a recomendação vira
     vídeo aberto. Conta uma vez por dia (src/lib/medir.js). */
  useEffect(() => {
    if (aba !== 'pravoce') return;
    const lista = paraVoce.length ? paraVoce : [{ origem: origemDe('estudo', 'entrada'), aulas: entrada }];
    for (const b of lista) {
      for (const a of b.aulas) medir('exibiu', { origem: b.origem, videoId: a.id });
      if (b.faltou) medir('faltou', { origem: b.origem, detalhe: b.pedidoTexto });
    }
  }, [aba, paraVoce, entrada]);

  useEffect(() => {
    if (aba !== 'dores' || !dorAberta) return;
    const o = origemDe('estudo', 'aba-dificuldade', dorAberta);
    for (const a of aulasDaDor) medir('exibiu', { origem: o, videoId: a.id });
    if (aulasDaDor.every((a) => a.reserva)) {
      medir('faltou', { origem: o, detalhe: DIFICULDADES.find((x) => x.id === dorAberta)?.nome });
    }
  }, [aba, dorAberta, aulasDaDor]);

  async function marcarVista(a, segundos) {
    const r = await registrarAulaVista(a, segundos);
    toast(r.xp ? `+${r.xp} pontos` : `${r.revisao ? 'Revisto' : 'Aula concluída'}${r.noTeto ? '. O estudo já deu os pontos desta semana' : ''}`);
  }


  return (
    <div className="page">
      <div className="page-head">
        <div className="row" style={{ gap: 10, alignItems: 'center' }}>
          <h1 className="h-page">Estudo</h1>
          <button className="ajuda" onClick={() => setAjudaPontos(true)} aria-label="Quanto vale cada aula">?</button>
        </div>
      </div>

      <PontosDoEstudo aberto={ajudaPontos} onClose={() => setAjudaPontos(false)} cobrando={ligada('cobranca')} />

      <Seg value={aba} onChange={(v) => { setAba(v); setTema(null); setPagina(0); }} options={[
        { id: 'pravoce', nome: <>Pra você <Diamante size={12} /></> },
        { id: 'temas', nome: 'Por tema' },
        { id: 'dores', nome: 'Por dificuldade' },
        ...(ligada('quiz') ? [{ id: 'quiz', nome: 'Quiz' }] : []),
        { id: 'vistas', nome: `Vistas (${resumo.vistas})` },
      ]} />
      <div style={{ height: 14 }} />

      {/* ---------- pra você ---------- */}
      {/* o que trava o aluno: um convite curto que pisca até ele responder,
          e as opções num popup, em vez da lista inteira aberta na tela */}
      {aba === 'pravoce' && praVoceLivre && (!minhas.length ? (
        <Card style={{ marginBottom: 14 }}>
          <div className="eyebrow">pro app escolher melhor</div>
          <p className="tiny muted" style={{ margin: '6px 0 12px', lineHeight: 1.6 }}>
            Pra uma melhor experiência nas recomendações, conte o que está pegando no seu jogo.
          </p>
          <button type="button" className="trava-convite" onClick={() => setEditandoDif(true)}>
            <span className="trava-pulso" aria-hidden="true" />
            O que mais te trava hoje?
            <ChevronRight size={18} />
          </button>
        </Card>
      ) : (
        <div className="row wrap" style={{ gap: 7, marginBottom: 14, alignItems: 'center' }}>
          <span className="micro muted">O que te trava:</span>
          {minhas.map((id) => <Chip key={id} tone="warn">{DIFICULDADES.find((d) => d.id === id)?.nome}</Chip>)}
          <button className="btn ghost xs" onClick={() => setEditandoDif(true)}>Mudar</button>
        </div>
      ))}
      <Sheet
        aberto={editandoDif} onClose={() => setEditandoDif(false)} titulo="O que mais te trava hoje?"
        subtitulo="Marque até três. As aulas do Pra você passam a começar por aí."
        footer={<Btn variant="primary" onClick={() => setEditandoDif(false)} style={{ width: '100%' }}>Pronto</Btn>}
      >
        <EscolherDificuldades valor={minhas} onChange={marcarDificuldades} />
      </Sheet>

      {aba === 'pravoce' && <ExclusivasDoApp vistas={vistas} excluir={paraVoce.map((b) => b.destrava?.id).filter(Boolean)} onTocar={(a, tipo) => tocar(a, origemDe('estudo', tipo))} />}

      {aba === 'pravoce' && (
        paraVoce.length === 0 ? (
          <Card>
            <div className="card-head">
              <div>
                <div className="eyebrow">por onde começar</div>
                <h2 className="h-sec">Comece por estas</h2>
              </div>
            </div>
            <p className="tiny muted" style={{ marginBottom: 14, lineHeight: 1.65 }}>
              Depois que você registrar alguns rolas, esta lista muda: o app passa a escolher a aula que ataca
              exatamente o que está te travando. Por enquanto, estas são as que mais destravam quem está
              chegando.
            </p>
            <ListaAulas aulas={entrada} vistas={vistas} onTocar={(a) => tocar(a, origemDe('estudo', 'entrada'))} />
          </Card>
        ) : !praVoceLivre ? (
          /* no grátis: a aula que destrava o assunto dele, com cadeado, e o
             primeiro assunto real borrado embaixo */
          <>
          {paraVoce.find((b) => b.destrava) && (
            <div style={{ marginBottom: 14 }}>
              <AulaQueDestrava
                aula={paraVoce.find((b) => b.destrava).destrava}
                motivo={paraVoce.find((b) => b.destrava).motivo.toLowerCase()}
                livre={false}
                onAbrir={(a) => tocar(a, origemDe('estudo', 'destrava'))}
              />
            </div>
          )}
          <Vitrine
            recurso="recomendacoes"
            fundo={(
              <Card>
                <div className="eyebrow">por causa disso</div>
                <h2 className="h-sec">{paraVoce[0].motivo}</h2>
                <p className="tiny muted" style={{ marginTop: 8, lineHeight: 1.65 }}>{paraVoce[0].texto}</p>
              </Card>
            )}
            titulo="Aulas completas, escolhidas pelo seu jogo"
            texto={`Seus rolas apontaram ${paraVoce.length} ${paraVoce.length === 1 ? 'assunto' : 'assuntos'}, cada um com a sua própria aula completa. E parte desse material é exclusiva: não está em nenhum outro lugar além do app.`}
            itens={[
              'Só aula completa, com o passo a passo inteiro',
              'Aulas exclusivas de assinante, que você não acha no YouTube nem em lugar nenhum além do app',
              'Escolhidas pelo que mais te pega, e trocadas conforme você evolui no tatame',
            ]}
            onAssinar={() => pedirOferta('aulasIlimitadas')}
          />
          </>
        ) : (
          <div className="col" style={{ gap: 16 }}>
            <p className="micro muted" style={{ lineHeight: 1.6 }}>
              Aqui é só aula completa, escolhida pelo seu jogo. As marcadas como exclusiva você não acha em nenhum outro lugar além do app.
            </p>
            {paraVoce.map((b, i) => (
              <Card key={i}>
                <div className="card-head">
                  <div>
                    <div className="eyebrow">por causa disso</div>
                    <h2 className="h-sec">{b.motivo}</h2>
                  </div>
                </div>
                <p className="tiny muted" style={{ marginBottom: 14, lineHeight: 1.65 }}>{b.texto}</p>
                {b.aulas.length > 0 && <ListaAulas aulas={b.aulas} vistas={vistas} onTocar={(a) => tocar(a, b.origem)} paraVoce />}
                {b.destrava && (
                  <div style={{ marginTop: 12 }}>
                    <AulaQueDestrava aula={b.destrava} motivo={b.motivo.toLowerCase()} livre onAbrir={(a) => tocar(a, origemDe('estudo', 'destrava'))} />
                  </div>
                )}
              </Card>
            ))}

          </div>
        )
      )}

      {/* ---------- por tema ---------- */}
      {/* no grátis, as outras abas lembram do que o Pra você tem */}
      {!praVoceLivre && ['temas', 'dores'].includes(aba) && (
        <button type="button" className="valida atencao" onClick={() => setAba('pravoce')} style={{ width: '100%', textAlign: 'left', marginBottom: 14 }}>
          <Lock size={14} className="valida-ico" style={{ color: 'var(--roar)' }} />
          <p className="micro muted" style={{ lineHeight: 1.6 }}>
            <b style={{ color: 'var(--chalk)' }}>As aulas completas escolhidas pelo seu jogo ficam no Pra você.</b> E tem aula lá que você não acha em nenhum outro lugar além do app.
          </p>
        </button>
      )}

      {aba === 'temas' && (
        !tema ? (
          <div className="grid g-cards">
            {TEMAS_AULA.map((t) => {
              const { n = 0, vistos = 0 } = contagemTemas[t.id] || {};
              return (
                <button key={t.id} className="card hover tema-card" onClick={() => { setTema(t.id); setPagina(0); setBusca(''); }}>
                  <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                    <span className="stat-ico"><BookOpen size={16} /></span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontFamily: 'var(--display)', fontSize: 15.5 }}>{t.nome}</div>
                      <p className="micro muted" style={{ marginTop: 4 }}>{t.desc}</p>
                      <div className="row wrap" style={{ gap: 6, marginTop: 9 }}>
                        <Chip>{n} aulas</Chip>
                        {vistos > 0 && <Chip tone="jade">{vistos} vistas</Chip>}
                      </div>
                    </div>
                    <ChevronRight size={16} className="muted" />
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <>
            <Card style={{ marginBottom: 14 }}>
              <div className="row" style={{ gap: 10, marginBottom: 12 }}>
                <button className="btn ghost sm" onClick={() => setTema(null)}>Voltar</button>
                <div style={{ flex: 1 }}>
                  <div className="h-sec">{TEMAS_AULA.find((t) => t.id === tema)?.nome}</div>
                  <div className="micro muted">{doTema.total} aulas</div>
                </div>
              </div>
              <Busca value={busca} onChange={(v) => { setBusca(v); setPagina(0); }} placeholder="Buscar no tema" />
              <div className="seletor-pill" style={{ marginTop: 10 }}>
                {[{ id: 'todos', nome: 'Tudo' }, { id: 'aula', nome: 'Aulas completas' }, { id: 'short', nome: 'Aulas rápidas' }].map((o) => (
                  <button key={o.id} className={tipo === o.id ? 'on' : ''} onClick={() => { setTipo(o.id); setPagina(0); }}>{o.nome}</button>
                ))}
              </div>
            </Card>
            <ListaAulas aulas={doTema.itens} vistas={vistas} onTocar={(a) => tocar(a, origemDe('estudo', 'tema', tema))} />
            {doTema.temMais && (
              <Btn onClick={() => setPagina(pagina + 1)} style={{ width: '100%', marginTop: 14 }}>
                Ver mais
              </Btn>
            )}
          </>
        )
      )}

      {/* ---------- por dificuldade ---------- */}
      {aba === 'dores' && (
        <>
          <Card style={{ marginBottom: 14 }}>
            <p className="tiny muted" style={{ lineHeight: 1.7 }}>
              Estas são as dificuldades que os alunos mais contam. Escolha a que parece com a sua e o app monta
              uma trilha em cima dela.
            </p>
          </Card>
          <div className="col" style={{ gap: 12 }}>
            {DIFICULDADES.map((d) => (
              <Card key={d.id} className="hover">
                <button
                  className="row"
                  style={{ width: '100%', gap: 12, textAlign: 'left' }}
                  onClick={() => setDorAberta(dorAberta === d.id ? null : d.id)}
                >
                  <span className="stat-ico"><Layers size={15} /></span>
                  <span className="tiny" style={{ flex: 1, fontWeight: 600 }}>{d.nome}</span>
                  {minhas.includes(d.id) && <Chip tone="warn">sua</Chip>}
                  <ChevronRight size={16} className="muted" style={{ transform: dorAberta === d.id ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }} />
                </button>
                {dorAberta === d.id && (
                  <div style={{ marginTop: 14 }}>
                    <button
                      className="btn ghost xs"
                      style={{ marginBottom: 12 }}
                      onClick={() => marcarDificuldades(minhas.includes(d.id) ? minhas.filter((x) => x !== d.id) : [...minhas, d.id])}
                    >
                      {minhas.includes(d.id) ? 'Não me trava mais' : 'Isso me trava'}
                    </button>
                    <ListaAulas aulas={aulasDaDor} vistas={vistas} onTocar={(a) => tocar(a, origemDe('estudo', 'aba-dificuldade', d.id))} />
                  </div>
                )}
              </Card>
            ))}
          </div>
        </>
      )}

      {/* ---------- quiz ---------- */}
      {aba === 'quiz' && (
        <>
          <Card style={{ marginBottom: 14 }}>
            <div className="card-head">
              <div>
                <div className="eyebrow">{PERGUNTAS.length} perguntas de princípio</div>
                <h2 className="h-sec">Teste o que você entendeu</h2>
              </div>
            </div>
            <p className="tiny muted" style={{ lineHeight: 1.7 }}>
              Nenhuma pergunta aqui é de decorar nome de golpe. Todas mostram uma situação e perguntam o princípio,
              porque é isso que sai no rola. Errar vale ponto se você ler a explicação.
            </p>
          </Card>
          <Quiz faixa={faixa} onSair={() => setAba('pravoce')} />
        </>
      )}

      {/* ---------- vistas ---------- */}
      {aba === 'vistas' && (
        assistidas.length === 0 ? (
          <Card><Empty icon={Check} titulo="Nada assistido ainda" texto="As aulas que você concluir ficam guardadas aqui." /></Card>
        ) : (
          <div className="col" style={{ gap: 10 }}>
            <ListaAulas
              aulas={[...assistidas]
                .sort((a, b) => (b.ultima || '').localeCompare(a.ultima || ''))
                .slice(0, vistasNaTela)
                .map((a) => ({ id: a.videoId, t: a.titulo, d: a.duracao, k: a.tipo, vezes: a.vezes, ultima: a.ultima }))}
              vistas={vistas}
              onTocar={(a) => tocar(a, origemDe('estudo', 'vistas'))}
              rodape={(a) => (
                <>
                  {a.vezes > 1 && <Chip tone="jade">visto {a.vezes}x</Chip>}
                  {a.ultima && <span className="micro muted">{relativo(a.ultima)}</span>}
                </>
              )}
            />
            {assistidas.length > vistasNaTela && (
              <Btn variant="ghost" onClick={() => setVistasNaTela((n) => n + 12)} style={{ alignSelf: 'center' }}>
                Mostrar mais ({assistidas.length - vistasNaTela})
              </Btn>
            )}
          </div>
        )
      )}

      <Player aula={tocando} onClose={() => setTocando(null)} onConcluir={marcarVista} />
      {aviso}
    </div>
  );
}

/* ---------- quanto vale estudar ----------
   A pessoa vê o "+15 pontos" depois da aula e não sabe de onde saiu.
   Aqui está a tabela inteira, com o teto de cada dia e o porquê de
   cada valor. Sai do mesmo cadastro que dá os pontos, então nunca
   fica desencontrado. */
function PontosDoEstudo({ aberto, onClose, cobrando }) {
  const itens = Object.values(EVENTOS).filter((e) => e.familia === 'estudo' && !e.antigo);
  return (
    <Sheet
      aberto={aberto} onClose={onClose}
      titulo="Quanto vale estudar" subtitulo="o que cada coisa dá de ponto, e por quê"
    >
      <div className="col" style={{ gap: 8 }}>
        {itens.map((e) => (
          <Linha
            key={e.id}
            nome={e.premium ? `${e.nome} · Premium` : e.nome}
            valor={`+${e.xp}`}
            detalhe={`${e.desc} Até ${e.tetoDia} ${e.tetoDia === 1 ? 'vez' : 'vezes'} por dia.`}
          />
        ))}
      </div>
      <p className="micro muted" style={{ lineHeight: 1.7 }}>
        Os pontos contam na liga da semana, que fecha segunda ao meio-dia.
        Aulas e quiz somam no máximo {tetoEstudoSemana()} pontos por semana: o resto vem do tatame.
        {' '}Estudar continua gerando XP. A ofensiva semanal acompanha os treinos realizados no tatame e não depende desses pontos.
        {cobrando ? ` No plano grátis dá pra ver ${LIMITES.aulasPorDia} aula completa e ${LIMITES.shortsPorDia} aula rápida por dia.` : ''}
      </p>
    </Sheet>
  );
}

/* ---------- lista de aulas ----------
   Sempre com a capa grande, em qualquer aba: a aula é o produto,
   e miniatura de lado ao texto some no meio da tela. */
/* o tipo da aula na cara do cartão: dourado é do Premium (só no app),
   roxo é a particular (vendida à parte), verde é a grátis que o app
   escolheu pro seu jogo (no Pra você) */
function seloDaAula(a, paraVoce) {
  if (a.acesso === 'assinantes') return { classe: 'premium', icone: Crown, nome: 'Premium' };
  if (a.acesso === 'avulso') return { classe: 'particular', icone: Star, nome: 'Particular' };
  if (paraVoce) return { classe: 'pravoce', icone: Sparkles, nome: 'Pra você' };
  return null;
}

function ListaAulas({ aulas, vistas, onTocar, rodape = null, paraVoce = false }) {
  const v = new Set(vistas);
  if (!aulas.length) return <p className="tiny muted">Nenhuma aula pra mostrar aqui.</p>;
  return (
    <div className="grid g-cards" style={{ gap: 12 }}>
      {aulas.map((a) => {
        const selo = seloDaAula(a, paraVoce);
        const Icone = selo?.icone;
        return (
        <button key={a.id} className={`aula-card ${selo?.classe || ''}`} onClick={() => onTocar(a)}>
          <div className="aula-capa">
            <Capa id={a.id} propria={a.capa} tamanho="sd" particular={a.acesso === 'avulso'} />
            {selo && <span className={`aula-selo ${selo.classe}`}><Icone size={10} /> {selo.nome}</span>}
            <span className="aula-dur">{duracaoTexto(a.d)}</span>
            {v.has(a.id) && <span className="aula-visto"><Check size={11} /></span>}
            <span className="aula-play">{!ehLivre(a) && !jaComprou(a.id) ? <Lock size={15} /> : <Play size={16} />}</span>
          </div>
          <div className="aula-txt">
            <div className="aula-titulo">{a.t}</div>
            <div className="row wrap" style={{ gap: 5, marginTop: 6 }}>
              {a.k === 'short' ? <Chip>aula rápida</Chip> : <Chip tone="warn">aula</Chip>}
              {!ehLivre(a) && jaComprou(a.id) && <Chip tone="roar">sua</Chip>}
              {a.tm?.includes('logica') && <Chip tone="ice">lógica</Chip>}
            </div>
            {a.porque?.length > 0 && (
              <div className="micro muted" style={{ marginTop: 6 }}>
                {a.generico ? 'em geral: ' : 'ensina '}{a.porque.join(' · ')}
              </div>
            )}
            {rodape && <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>{rodape(a)}</div>}
          </div>
        </button>
        );
      })}
    </div>
  );
}

/* ---------- só no app: as exclusivas do Premium e as particulares ----------
   Ficam no topo do Pra você pra todo mundo. Quem é grátis vê o que
   tem do outro lado (o toque abre o convite); quem assina, assiste. */
function ExclusivasDoApp({ vistas, onTocar, excluir = [] }) {
  const todas = acervo();
  /* a que já virou a aula que destrava um assunto não repete aqui */
  const exclusivas = todas.filter((a) => a.acesso === 'assinantes' && !excluir.includes(a.id)).slice(0, 6);
  const particulares = todas.filter((a) => a.acesso === 'avulso').slice(0, 6);
  if (!exclusivas.length && !particulares.length) return null;
  return (
    <div className="col" style={{ gap: 14, marginBottom: 16 }}>
      {exclusivas.length > 0 && (
        <Card className="faixa-premium">
          <div className="card-head">
            <div>
              <div className="eyebrow">só no app</div>
              <h2 className="h-sec">Exclusivas do Premium</h2>
            </div>
          </div>
          <p className="tiny muted" style={{ marginBottom: 12, lineHeight: 1.6 }}>
            Aulas que você não acha no YouTube nem em lugar nenhum além daqui.
          </p>
          <ListaAulas aulas={exclusivas} vistas={vistas} onTocar={(a) => onTocar(a, 'exclusivas')} />
        </Card>
      )}
      {particulares.length > 0 && (
        <Card className="faixa-particular">
          <div className="card-head">
            <div>
              <div className="eyebrow">aula particular</div>
              <h2 className="h-sec">Do professor pra você</h2>
            </div>
          </div>
          <p className="tiny muted" style={{ marginBottom: 12, lineHeight: 1.6 }}>
            Compra única: depois de comprada, a aula fica sua pra sempre.
          </p>
          <ListaAulas aulas={particulares} vistas={vistas} onTocar={(a) => onTocar(a, 'particulares')} />
        </Card>
      )}
    </div>
  );
}

/* ---------- o player ---------- */
