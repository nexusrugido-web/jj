import React, { useEffect, useState, useCallback, useRef, Suspense, startTransition } from 'react';
import { AppCtx } from './contexto';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, ensureSeed, getMeta, setMeta, DEFAULT_SETTINGS, registrarSync, limparDuplicados, limparTreinosRepetidos, juntarAcademiasRepetidas, migrarGameplans, migrarCompeticoes, renomearAntigos, consertarAulasVistas, consertarContextoDoDrill, migrarRolasDosPlanos, depoisDe } from './db/db';
import { ToastProvider } from './components/UI';
import Layout from './components/Layout';
import InstallPrompt from './components/InstallPrompt';
import Tour from './components/Tour';
import { marcarEngajamento , vigiarAtualizacao, versaoDoAparelho } from './lib/pwa';
import { supabase, supabaseConfigurado, sessaoAtual, voltaDoGoogle } from './lib/supabase';
import { enfileirar, iniciarSync, onSync, garantirNuvem, juntarCopias, conferirDono, enfileirarAjustes } from './lib/sync';
import { resumo as calcResumo } from './lib/stats';
import { minhasTecnicas, resumoGraus } from './lib/graus';
import { guardarLead } from './lib/leads';
import { idadeDe } from './lib/regras';
import { sincronizarAcesso, acessoLocal, guardarCodigoDaUrl } from './lib/plano';
import Renovacao from './components/Renovacao';
import PremiumNoApp from './components/PremiumNoApp';
import PerguntaIdade from './components/PerguntaIdade';
import { subirPerfil, mexeuNoPerfil } from './lib/perfil';
import { acervoLocal, sincronizarAcervo, observarAcervo } from './lib/acervo';
import { subirPraLiga, restaurarPontos } from './lib/liga';
import { enviarMedidas } from './lib/medir';
import { carregarCompras } from './lib/pago';
import { carregarAjustes, observarAjustes } from './lib/ajustes';
import { carregarLinks, observarLinks } from './lib/links';
import { registrarErro, erroDeAcesso } from './lib/monitor';
import { carregarChaves, carregarRecado, souAdmin, ligada, observarChaves, todasAsChaves, chavesAntesDaTela } from './lib/chaves';
import { sincronizarMarcos, primeirasVezes } from './lib/milestones';
import { abriuOApp } from './lib/push';
import useOfensivaSemanal from './lib/useOfensivaSemanal';
import { analisarJogo } from './lib/game';
import { somarPontos } from './db/scoring';

import Painel from './pages/Painel';
import Aceite, { VERSAO_DOCS } from './components/Aceite';
import { lazy } from './lib/lazy';
import { conviteDaURL } from './lib/sala';

/* convite de sala guardado antes de qualquer tela: o login (inclusive
   o do Google, que volta sem o código no endereço) não pode perder */
const conviteInicial = conviteDaURL();

/* Só o Painel e a tela de treinos vêm no primeiro carregamento.
   O resto chega quando você abre, o que deixa a abertura bem mais
   leve em celular mais simples. O lazy daqui recarrega sozinho
   quando uma versão nova sumiu com o arquivo da tela. */
const Estudo = lazy(() => import('./pages/Estudo'));
const Analise = lazy(() => import('./pages/Analise'));
const Academia = lazy(() => import('./pages/Academia'));
const Nutricao = lazy(() => import('./pages/Nutricao'));
const Lesoes = lazy(() => import('./pages/Lesoes'));
const Parceiros = lazy(() => import('./pages/Parceiros'));
const Admin = lazy(() => import('./pages/Admin'));
const Termos = lazy(() => import('./pages/Legal').then((m) => ({ default: m.Termos })));
const Privacidade = lazy(() => import('./pages/Legal').then((m) => ({ default: m.Privacidade })));
const MeuJogo = lazy(() => import('./pages/MeuJogo'));
const Planos = lazy(() => import('./pages/Planos'));
const Metas = lazy(() => import('./pages/Metas'));
const LigaPagina = lazy(() => import('./pages/Liga'));
const AmigosPagina = lazy(() => import('./pages/Amigos'));
const Dominio = lazy(() => import('./pages/Dominio'));
import Treinos from './pages/Treinos';
import Conquistas, { Celebracao } from './pages/Conquistas';
import Ajustes from './pages/Ajustes';
import Login from './pages/Login';
import Onboarding from './pages/Onboarding';

/* o contexto vive em contexto.js pra não criar ciclo com as telas */

const PAGINAS = {
  painel: Painel, treinos: Treinos,
  estudo: Estudo, liga: LigaPagina, amigos: AmigosPagina, admin: Admin,
  termos: Termos, privacidade: Privacidade, dominio: Dominio, meujogo: MeuJogo, planos: Planos, analise: Analise, conquistas: Conquistas,
  metas: Metas, parceiros: Parceiros,
  academia: Academia, nutricao: Nutricao,
  lesoes: Lesoes, ajustes: Ajustes,
};

/* liga os hooks do banco na fila de sincronização */
registrarSync(enfileirar);

function rotaDaURL(abrindo = false) {
  const pedida = new URLSearchParams(location.search).get('go');
  /* a Jornada virou a Liga: notificação e link antigos ainda mandam ?go=jornada. (lint-copy-ok)
     Convite de sala abre em Amigos (inclusive o link antigo com ?go=liga),
     só na abertura: voltar de tela depois não pode cair lá de novo */
  const p = abrindo && conviteInicial ? 'amigos' : pedida === 'jornada' ? 'liga' : pedida === 'tecnicas' ? 'dominio' : pedida; // lint-copy-ok
  return PAGINAS[p] ? p : 'painel';
}

/* Cada tela chega num arquivo separado, pra o app abrir rápido.
   Quando alguma coisa trava no meio do caminho, isto aparece em
   vez de uma tela em branco.

   A tela não fala em erro nem em quebra. Quem está pra registrar
   o treino depois de sair do tatame não quer saber que o app
   falhou, quer o botão de volta. Ela tenta sozinha uma vez,
   porque a causa quase sempre é o arquivo da tela que ainda não
   chegou, e isso se resolve recarregando. */
class RedeDaPagina extends React.Component {
  constructor(p) { super(p); this.state = { erro: null, tentou: false }; }
  static getDerivedStateFromError(erro) { return { erro }; }

  /* trocar de tela começa do zero: o erro de uma não segura a outra */
  componentDidUpdate(antes) {
    if (antes.rota !== this.props.rota && this.state.erro) this.setState({ erro: null, tentou: false });
  }

  componentDidCatch(erro) {
    console.error('[tela]', erro);
    registrarErro(erro, { tipo: 'tela' });

    /* uma tentativa automática, e só uma. Se a segunda também
       falhar, é problema de verdade e insistir só piora. */
    if (!this.state.tentou) {
      this.setState({ tentou: true });
      this.recarregar = setTimeout(() => this.setState({ erro: null }), 600);
    }
  }

  componentWillUnmount() { clearTimeout(this.recarregar); }

  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <div className="page" style={{ display: 'grid', placeItems: 'center', minHeight: '50svh' }}>
        <div className="col center" style={{ alignItems: 'center', gap: 14, textAlign: 'center', maxWidth: 320 }}>
          <span className="brand-mark pulse" style={{ width: 44, height: 44, borderRadius: 14 }} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Carregando esta tela</div>
            <p className="tiny muted" style={{ marginTop: 6, lineHeight: 1.6 }}>
              Está demorando mais que o normal. Se você tem o app aberto em outra aba, feche ela: duas abas
              disputando o banco do aparelho seguram tudo.
            </p>
          </div>
          <button className="btn primary" onClick={() => location.reload()}>Abrir de novo</button>
        </div>
      </div>
    );
  }
}

/* a ordem importa: as cópias antes das outras limpezas, que não sabem que a
   cópia é o mesmo registro */
const FAXINA = [
  ['juntar cópias', juntarCopias], ['limpar duplicados', limparDuplicados], ['treinos repetidos', limparTreinosRepetidos],
  ['migrar planos', migrarGameplans], ['migrar campeonatos', migrarCompeticoes], ['renomear posições', renomearAntigos],
  ['consertar aulas vistas', consertarAulasVistas], ['contexto do drill', consertarContextoDoDrill], ['rola aponta pela peça', migrarRolasDosPlanos],
];

export default function App() {
  const [pronto, setPronto] = useState(false);
  const [demorou, setDemorou] = useState(false);
  const [rota, setRota] = useState(() => rotaDaURL(true));
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [instalarAberto, setInstalarAberto] = useState(false);
  const [sessao, setSessao] = useState(null);
  const [telaLogin, setTelaLogin] = useState(false);
  const [modoLogin, setModoLogin] = useState('entrar');
  const [erroLogin, setErroLogin] = useState('');
  const [erroBoot, setErroBoot] = useState([]);
  const [onboarding, setOnboarding] = useState(false);
  const [precisaAceitar, setPrecisaAceitar] = useState(false);
  const [tourAberto, setTourAberto] = useState(false);
  const [atualizar, setAtualizar] = useState(null);
  /* tocou em Atualizar: a tela de atualizando aparece antes de recarregar */
  const [atualizando, setAtualizando] = useState(false);
  const [atualizado, setAtualizado] = useState(() => {
    try { const v = sessionStorage.getItem('acabou-de-atualizar'); sessionStorage.removeItem('acabou-de-atualizar'); return !!v; } catch { return false; }
  });
  useEffect(() => { if (atualizado) { const t = setTimeout(() => setAtualizado(false), 2600); return () => clearTimeout(t); } return undefined; }, [atualizado]);
  const [acesso, setAcesso] = useState({ premium: false, status: 'checando' });
  const [chaves, setChaves] = useState(todasAsChaves);
  const [ehAdmin, setEhAdmin] = useState(false);
  /* o admin escolhe ver o app como grátis ou como premium, só neste aparelho */
  const [verComo, setVerComo] = useState(() => { try { return localStorage.getItem('verComo'); } catch { return null; } });
  const [recado, setRecado] = useState(null);
  const [sync, setSync] = useState({ ligado: false, rodando: false, pendentes: 0 });
  const [celebrar, setCelebrar] = useState(null);
  const marcosChecados = useRef(false);

  useEffect(() => vigiarAtualizacao((aplicar) => setAtualizar(() => aplicar)), []);
  /* no Android a versão nova costuma entrar sozinha ao abrir o app, sem
     barra de atualizar: compara com a última versão vista neste aparelho
     e avisa que atualizou */
  useEffect(() => {
    const conferir = () => versaoDoAparelho().then((v) => {
      if (!v) return;
      let antes = null;
      try { antes = localStorage.getItem('versao-vista'); localStorage.setItem('versao-vista', v); } catch { return; }
      if (antes && antes !== v) setAtualizado(true);
    });
    conferir();
    navigator.serviceWorker?.addEventListener('controllerchange', conferir);
    return () => navigator.serviceWorker?.removeEventListener('controllerchange', conferir);
  }, []);

  /* As chaves de recurso mudam no painel do administrador, e a tela
     precisa reagir na hora. Sem este ouvinte, ligar a liga só
     aparecia depois de fechar e abrir o app. */
  useEffect(() => observarChaves(setChaves), []);

  /* o acervo chega do servidor depois da tela montar. Sem este
     aviso, o Estudo fica com a lista velha até alguém recarregar. */
  const [acervoVer, setAcervoVer] = useState(0);
  useEffect(() => observarAcervo(() => setAcervoVer((n) => n + 1)), []);
  useEffect(() => observarAjustes(() => setAcervoVer((n) => n + 1)), []);
  useEffect(() => observarLinks(() => setAcervoVer((n) => n + 1)), []);
  const ligadaAgora = useCallback(
    (id) => (chaves ? (chaves[id] ?? ligada(id)) : ligada(id)),
    [chaves]
  );

  /* ---------- boot ---------- */
  /* Rede de segurança: demorou, a pessoa fica sabendo e pode tentar de novo. */
  useEffect(() => {
    const t = setTimeout(() => {
      /* nunca abre sem os dados: tela vazia parece que os treinos sumiram */
      setDemorou(true);
    }, 12000);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    (async () => {
      /* Nada aqui pode impedir o app de abrir. Se qualquer etapa falhar,
         o app entra mesmo assim e mostra o erro em Ajustes. */
      const comTempo = (fn, ms) => Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, rej) => setTimeout(() => rej(new Error(`demorou mais de ${ms / 1000}s`)), ms)),
      ]);

      const passo = async (nome, fn, ms = 12000) => {
        try { return await comTempo(fn, ms); }
        catch (e) {
          console.error('[boot]', nome, e);
          setErroBoot((a) => [...a, `${nome}: ${e?.message || e}`]);
          return null;
        }
      };

      /* na primeira abertura as chaves vêm do servidor: pede já, enquanto a biblioteca é montada */
      const chavesCedo = chavesAntesDaTela(4500);
      /* A faxina do banco é pra quando muda a versão. Rodar em toda abertura
         segurava a tela por muitos segundos no celular. Fora da troca de
         versão ela roda uma vez por dia, com o app já aberto. */
      const feita = await passo('manutenção', () => getMeta('manutencao', null));
      const precisa = import.meta.env.DEV || feita?.build !== import.meta.url;
      if (precisa) await passo('seed', ensureSeed);
      /* o link do WhatsApp que libera o Premium (?ativar=): guarda antes de qualquer tela */
      await passo('código de ativação', guardarCodigoDaUrl, 2000);
      /* a cópia local do acervo entra antes da primeira tela, senão
         o Estudo abre com o acervo velho e troca na cara da pessoa */
      await passo('acervo', acervoLocal);
      const faxina = async () => {
        let certo = true;
        for (const [nome, fn] of FAXINA) {
          await fn().catch((e) => { certo = false; console.error('[faxina]', nome, e); });
        }
        if (certo) await setMeta('manutencao', { build: import.meta.url, em: Date.now() });
      };
      let juntouAcademias = 0;
      if (precisa) {
        await passo('faxina', faxina, 60000);
        juntouAcademias = await passo('academias repetidas', juntarAcademiasRepetidas);
      } else if (Date.now() - feita.em > 86400000) setTimeout(() => faxina().catch(() => {}), 30000);

      const s = await passo('config', () => getMeta('settings', DEFAULT_SETTINGS), 60000);
      /* não leu: para aqui. Seguir com as de fábrica levava pro primeiro
         acesso e gravava elas por cima das configurações da pessoa */
      if (!s) { setDemorou(true); return; }
      const completo = {
        ...DEFAULT_SETTINGS, ...s,
        mostrarNoDash: { ...DEFAULT_SETTINGS.mostrarNoDash, ...(s.mostrarNoDash || {}) },
      };
      settingsRef.current = completo;
      setSettings(completo);
      if (juntouAcademias) enfileirarAjustes(completo).catch(() => {});

      let sessaoAberta = null;
      if (supabaseConfigurado) {
        const params = new URLSearchParams(location.search);
        const querRecuperar = params.get('recuperar') === '1' ||
          location.hash.includes('type=recovery');
        /* falhou a volta do Google: a tela de login explica, em vez de abrir sem conta e calado */
        await comTempo(voltaDoGoogle, 15000).catch((e) => {
          console.error('[google]', e);
          setErroLogin('Não deu pra entrar com o Google. Tenta de novo.');
          setTelaLogin(true);
        });
        const sess = await passo('sessão', sessaoAtual, 8000);
        /* entrou outra conta: a página recarrega já sem os dados da anterior */
        if (sess && await passo('conta', () => conferirDono(sess.user.id), 20000)) return;
        setSessao(sess);
        sessaoAberta = sess;
        if (querRecuperar) { setModoLogin('nova_senha'); setTelaLogin(true); }
        const jaViu = await getMeta('viu_login', false);
        if (!sess && !jaViu) setTelaLogin(true);
        if (sess) {
          iniciarSync();
          /* em segundo plano: a nuvem não segura a abertura do app */
          /* os pontos depois dela: antes, o que ainda ia descer entrava em dobro */
          garantirNuvem().catch(() => {}).then(() => restaurarPontos()).catch(() => {});
        }
      }

      /* o que decide o que a tela mostra entra antes dela: as chaves, o
         acesso e se é admin, do que está guardado no aparelho */
      await passo('chaves', () => chavesCedo, 5000);
      setChaves(todasAsChaves());
      const acessoGuardado = await passo('acesso', acessoLocal, 3000);
      if (acessoGuardado) setAcesso(acessoGuardado);
      if (sessaoAberta) setEhAdmin(!!(await getMeta('sou_admin', false)));

      /* o app já pode abrir. O resto chega quando chegar. */
      if (!s?.aceite || s.aceite.versao !== VERSAO_DOCS) setPrecisaAceitar(true);
      else if (!s?.onboardingFeito) setOnboarding(true);
      else if (!s?.tourVisto) setTimeout(() => setTourAberto(true), 800);
      setPronto(true);

      carregarChaves()
        .then(() => carregarRecado())
        .then(setRecado)
        .catch(() => {});
      souAdmin().then(setEhAdmin).catch(() => {});
      /* o perfil sobe antes dos pontos: é a frequência dele que
         escolhe o grupo quando o primeiro ponto da semana chega */
      subirPerfil(s).catch(() => {}).then(() => subirPraLiga()).catch(() => {});
      enviarMedidas().catch(() => {});
      sincronizarAcervo().catch(() => {});
      carregarCompras().catch(() => {});
      carregarAjustes().catch(() => {});
      carregarLinks().catch(() => {});
      sincronizarAcesso().then(setAcesso).catch(erroDeAcesso);
      marcarEngajamento();
    })();
  }, []);

  /* Abriu: limpa a bolinha do ícone e avisa que o aviso
     funcionou. É isso que faz o servidor parar de mandar pra
     quem nunca abre: sete sem resposta e ele cala a boca,
     antes que o Chrome casse a permissão por conta própria. */
  useEffect(() => {
    if (sessao) abriuOApp(sessao.user?.id).catch(() => {});
  }, [sessao]);

  /* O vídeo novo também chega quando o app volta pra frente. No
     celular o app instalado fica dias aberto sem recarregar, e só
     buscar na abertura deixava o aluno sem as aulas novas. Busca só
     a diferença, e no máximo a cada 10 minutos. */
  useEffect(() => {
    let ultima = Date.now();
    const aoVoltar = () => {
      /* saindo da tela: o que o Estudo mediu sobe antes */
      if (document.visibilityState !== 'visible') { enviarMedidas().catch(() => {}); return; }
      enviarMedidas().catch(() => {});
      /* os pontos da liga só sobem se mudou alguma coisa */
      subirPraLiga().catch(() => {});
      if (Date.now() - ultima < 10 * 60 * 1000) return;
      ultima = Date.now();
      sincronizarAcervo().catch(() => {});
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, []);

  /* ---------- auth listener ---------- */
  useEffect(() => {
    if (!supabaseConfigurado) return;
    const { data } = supabase.auth.onAuthStateChange(async (evento, sess) => {
      setSessao(sess);
      if (evento === 'PASSWORD_RECOVERY') {
        setModoLogin('nova_senha');
        setTelaLogin(true);
        return;
      }
      if (evento === 'SIGNED_IN') {
        /* o link de recuperar senha também entra: a tela de senha nova
           tem que ficar até a pessoa salvar */
        if (new URLSearchParams(location.search).get('recuperar') !== '1') setTelaLogin(false);
        if (await conferirDono(sess.user.id).catch((e) => { console.error('[conta]', e); return false; })) return;
        await setMeta('viu_login', true);
        iniciarSync();
        /* o plano é da conta: quem assina e entra já entra no Premium */
        sincronizarAcesso().then(setAcesso).catch(erroDeAcesso);
        souAdmin().then(setEhAdmin).catch(() => {});
        /* sem await: o signIn só termina quando este aviso volta, e a primeira
           descida da nuvem passa dos 15 s que a volta do Google espera */
        garantirNuvem().catch(() => {}).then(() => {
          restaurarPontos().catch(() => {});
          subirPraLiga().catch(() => {});
        });
      }
    });
    return () => data?.subscription?.unsubscribe?.();
  }, []);

  /* transição: o aviso da sincronização espera o toque da pessoa, não o contrário */
  useEffect(() => onSync((st) => startTransition(() => setSync(st))), []);

  /* o registro do treino e o cadastro de academia baixam antes do toque: na
     internet lenta o primeiro toque não respondia, e sem internet nem abria */
  useEffect(() => {
    if (!pronto) return undefined;
    const t = setTimeout(() => {
      import('./pages/Treinos').catch(() => {});
      import('./pages/Parceiros').catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
  }, [pronto]);

  /* ---------- rotas ---------- */
  useEffect(() => {
    const pop = () => startTransition(() => setRota(rotaDaURL()));
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  const irPara = useCallback((id, params = {}) => {
    /* Cada tela chega num arquivo separado. Sem avisar que isto é
       uma transição, o React entende o toque como entrada direta,
       e se o arquivo ainda não baixou ele derruba a tela em vez de
       esperar. No celular, que é mais lento, isso acontece sempre. */
    startTransition(() => setRota(id));
    const url = new URL(location.href);
    url.searchParams.set('go', id);
    url.searchParams.delete('novo');
    url.searchParams.delete('abrir');
    url.searchParams.delete('drillPlano');
    for (const k of ['usoPlano', 'usoTreino', 'usoRola']) url.searchParams.delete(k);
    for (const [k, v] of Object.entries(params)) {
      if (v === null || v === undefined) url.searchParams.delete(k);
      else url.searchParams.set(k, String(v));
    }
    history.pushState({}, '', url);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  /* Guarda o que está gravado no banco, não o que está na tela.
     Se salvar usando uma cópia velha, tudo que o usuário já tinha
     configurado some, e ele perde faixa, nome e preferências. */
  const settingsRef = useRef(null);

  const salvarSettings = useCallback(async (patch) => {
    /* lê do banco antes de escrever. É uma leitura a mais, e ela
       impede de apagar configuração por acidente. */
    let atual = settingsRef.current;
    if (!atual) {
      try { atual = await getMeta('settings', DEFAULT_SETTINGS); }
      catch { atual = DEFAULT_SETTINGS; }
    }

    const novo = { ...DEFAULT_SETTINGS, ...atual, ...patch, updatedAt: depoisDe(atual) };
    settingsRef.current = novo;
    setSettings(novo);
    try { await setMeta('settings', novo).catch(() => setMeta('settings', novo)); } catch (e) {
      registrarErro(e, { tipo: 'settings' });
      window.dispatchEvent(new CustomEvent('avisar-erro', { detail: 'Não consegui guardar essa mudança no aparelho. Feche e abra o app e tente de novo.' }));
    }
    /* as configurações vão pra conta, pra voltarem num celular novo */
    enfileirarAjustes(novo).catch(() => {});

    /* faixa, graus, nome e ritmo aparecem pros outros na liga.
       Só sobe quando um deles muda, pra não falar com o servidor
       toda vez que alguém fecha o tour. */
    if (mexeuNoPerfil(patch)) subirPerfil(novo).catch(() => {});

    return novo;
  }, []);

  /* configurações que chegaram da nuvem (num celular novo, por exemplo):
     a tela recarrega e, se a pessoa já tinha feito o primeiro acesso,
     não passa por ele de novo */
  useEffect(() => {
    const chegou = (e) => {
      const novo = { ...DEFAULT_SETTINGS, ...e.detail };
      settingsRef.current = novo;
      setSettings(novo);
      if (novo.onboardingFeito) setOnboarding(false);
    };
    window.addEventListener('ajustes-da-nuvem', chegou);
    return () => window.removeEventListener('ajustes-da-nuvem', chegou);
  }, []);

  /* ---------- dados globais ---------- */
  const positions = useLiveQuery(() => db.positions.filter((p) => !p.arquivada).sortBy('ordem'), [], []);
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.arquivada).sortBy('ordem'), [], []);
  const techniques = useLiveQuery(() => db.techniques.filter((t) => !t.arquivada).toArray(), [], []);
  const ofaSemanal = useOfensivaSemanal();
  /* sem valor inicial: undefined é "ainda lendo", não "nenhum treino" */
  const partners = useLiveQuery(() => db.partners.filter((p) => !p.arquivada).toArray(), []);
  const goals = useLiveQuery(() => db.goals.toArray(), []);
  const sessions = useLiveQuery(() => db.sessions.orderBy('data').reverse().toArray(), []);
  const rolls = useLiveQuery(() => db.rolls.toArray(), []);
  /* as graduações entram no grau das técnicas: o que foi conquistado
     com a régua da faixa anterior não volta (lib/graus, grauGuardado) */
  const gradings = useLiveQuery(() => db.gradings.toArray(), [], []);

  /* ---------- tema ---------- */
  useEffect(() => {
    document.documentElement.dataset.belt = settings.faixa || 'branca';
    if (settings.acento && settings.acento !== 'belt') document.documentElement.dataset.accent = settings.acento;
    else delete document.documentElement.dataset.accent;
    /* preto neutro é o padrão; 'cor' tinge o fundo com a cor de destaque */
    document.documentElement.dataset.fundo = settings.fundo === 'cor' ? 'cor' : 'preto';
  }, [settings.faixa, settings.acento, settings.fundo]);

  /* ---------- marcos (o lugar do XP) ---------- */
  useEffect(() => {
    if (!pronto || !sessions || !rolls || !techniques || !partners) return;
    if (!sessions.length) return;
    const t = setTimeout(async () => {
      const r = calcResumo(sessions, rolls);
      const esteira = minhasTecnicas(rolls, partners, sessions, techniques, settings.faixa, gradings || [], settings.graus || 0);
      const dom = resumoGraus(esteira);
      /* a primeira pela data do treino, não pela ordem em que foi digitada
         (treino atrasado existe), e só rola de verdade: o marco diz "rola de verdade" */
      const dataDe = new Map(sessions.map((s) => [s.id, s.data || '']));
      const primeira = rolls
        .filter((x) => (x.contexto || 'rola') !== 'drill' && (x.subsAplicadas || []).length)
        .sort((a, b) => (dataDe.get(a.sessionId) || '').localeCompare(dataDe.get(b.sessionId) || ''))[0]?.subsAplicadas[0] || null;

      const jogo = analisarJogo(rolls, partners, sessions, settings.faixa);
      const faixaDe = new Map(partners.map((p) => [p.id, p.faixa || 'branca']));
      const ordem = { branca: 0, azul: 1, roxa: 2, marrom: 3, preta: 4 };
      const minha = ordem[settings.faixa] ?? 0;
      const raspouAcima = rolls.some((x) =>
        (x.ptsMeus || []).includes('raspagem') && (ordem[faixaDe.get(x.partnerId)] ?? 0) > minha);
      const pesadas = rolls.filter((x) => x.pesoRel === 'pesado');
      const saldoPesado = pesadas.length >= 5 &&
        pesadas.reduce((a, x) => a + somarPontos(x.ptsMeus) - somarPontos(x.ptsDele), 0) > 0;

      /* o recorde do dia: mais rolas (drill não é luta) e mais tempo de tatame numa data só */
      const rolasNoDia = new Map();
      for (const x of rolls) {
        if ((x.contexto || 'rola') === 'drill') continue;
        const d = dataDe.get(x.sessionId);
        if (d) rolasNoDia.set(d, (rolasNoDia.get(d) || 0) + 1);
      }
      const tatameNoDia = new Map();
      for (const s of sessions) tatameNoDia.set(s.data, (tatameNoDia.get(s.data) || 0) + (Number(s.duracao) || 0));

      const novos = await sincronizarMarcos({
        matHoras: r.matHoras, rolas: r.rolas, sessoes: r.sessoes,
        dominadas: dom.g3 + dom.g4, primeiraFinalizacao: primeira,
        semanasRecorde: ofaSemanal.recorde,
        pontos: jogo.ptsMeus,
        primeiraRaspagemAcima: raspouAcima,
        saldoPositivoPesado: saldoPesado,
        taxaVitoria: jogo.taxaVitoria,
        rolasComPontos: jogo.rolas,
        recordeRolasDia: Math.max(0, ...rolasNoDia.values()),
        recordeTatameDia: Math.max(0, ...tatameNoDia.values()),
        primeiras: primeirasVezes(rolls, partners, sessions, settings.faixa),
      });

      if (novos.length && settings.celebrar !== false && marcosChecados.current) {
        setCelebrar(novos[novos.length - 1]);
      }
      marcosChecados.current = true;
    }, 900);
    return () => clearTimeout(t);
  }, [pronto, sessions, rolls, techniques, partners, gradings, settings.faixa, settings.graus, settings.celebrar, ofaSemanal.recorde]);

  const carregando = (
      <div style={{ minHeight: '100svh', display: 'grid', placeItems: 'center', padding: 20 }}>
        <div className="col center" style={{ alignItems: 'center', gap: 14, textAlign: 'center' }}>
          <span className="brand-mark pulse" style={{ width: 54, height: 54, borderRadius: 16 }} />
          <span className="eyebrow">carregando o tatame</span>
          {demorou && (
            <>
              <p className="tiny muted" style={{ maxWidth: 300, lineHeight: 1.6 }}>
                O celular está demorando pra ler os seus treinos. Eles continuam guardados.
              </p>
              <button className="btn" onClick={() => location.reload()}>Tentar de novo</button>
            </>
          )}
        </div>
      </div>
  );
  if (!pronto) return carregando;

  /* os documentos são públicos: o link do Google Cloud abre sem login */
  if (telaLogin && rota !== 'termos' && rota !== 'privacidade') {
    return (
      <ToastProvider>
        <Login modoInicial={modoLogin} erroInicial={erroLogin} onPronto={() => { setTelaLogin(false); setModoLogin('entrar'); }} onPular={async () => { await setMeta('viu_login', true); setTelaLogin(false); setModoLogin('entrar'); }} />
      </ToastProvider>
    );
  }

  /* O aceite vem antes de tudo, e ele mesmo deixa abrir os
     documentos sem sair da tela. */
  if (precisaAceitar && rota !== 'termos' && rota !== 'privacidade') {
    return (
      <ToastProvider>
        <Aceite
          irPara={irPara}
          onSair={() => { window.location.href = 'about:blank'; }}
          perguntarNovidades={!!sessao && (idadeDe(settings?.anoNascimento) ?? 18) >= 18}
          onAceitar={async (registro, novidades) => {
            await salvarSettings({ aceite: registro });
            /* não segura a entrada: sem internet, a pessoa entra e é avisada */
            if (novidades) {
              guardarLead(true, novidades.whatsapp).catch(() => window.dispatchEvent(new CustomEvent('avisar-erro', {
                detail: 'Não consegui guardar o seu pedido de novidades. Dá pra ligar em Ajustes, Novidades.',
              })));
            }
            setPrecisaAceitar(false);
            const s = await getMeta('settings', DEFAULT_SETTINGS);
            if (!s?.onboardingFeito) setOnboarding(true);
          }}
        />
      </ToastProvider>
    );
  }

  /* os documentos abrem mesmo antes do aceite */
  if (precisaAceitar && (rota === 'termos' || rota === 'privacidade')) {
    const Doc = PAGINAS[rota];
    return (
      <ToastProvider>
        <Suspense fallback={<div className="entrada"><span className="brand-mark pulse" /></div>}>
          <Doc onVoltar={() => irPara('painel')} />
        </Suspense>
      </ToastProvider>
    );
  }

  if (onboarding) {
    return (
      <ToastProvider>
        <Onboarding
          settings={settings}
          salvarSettings={salvarSettings}
          acesso={acesso}
          onPronto={async () => { await salvarSettings({ onboardingFeito: 1 }); setOnboarding(false); }}
        />
      </ToastProvider>
    );
  }

  if (!sessions || !rolls || !partners || !goals) return carregando;

  const Pagina = PAGINAS[rota] || Painel;
  const ctx = {
    settings, salvarSettings, irPara, rota,
    positions: positions || [], categories: categories || [], techniques: techniques || [],
    partners: partners || [], sessions: sessions || [], rolls: rolls || [],
    goals: goals || [], gradings: gradings || [],
    sessao, sync, erroBoot, acervoVer,
    abrirInstalar: () => setInstalarAberto(true),
    abrirLogin: () => setTelaLogin(true),
    refazerOnboarding: () => setOnboarding(true),
    abrirTour: () => setTourAberto(true),
    acesso: ehAdmin && verComo ? { ...acesso, premium: verComo === 'premium' } : acesso,
    verComo,
    mudarVerComo: (v) => { try { v ? localStorage.setItem('verComo', v) : localStorage.removeItem('verComo'); } catch { /* sem armazenamento, vale até fechar */ } setVerComo(v); },
    chaves,
    ehAdmin,
    ligada: ligadaAgora,
    recarregarChaves: () => carregarChaves(),
    recarregarAcesso: () => sincronizarAcesso().then(setAcesso),
  };

  const badges = {};

  return (
    <ToastProvider>
      <AppCtx.Provider value={ctx}>
        {/* O painel tem a casca dele. Quem administra nao precisa do
            menu de Treinos e Nutricao em volta, e ter aquilo do lado
            fazia o painel parecer uma aba perdida do app. */}
        {rota === 'admin' ? (
          <RedeDaPagina>
            <Suspense fallback={<div className="entrada"><span className="brand-mark pulse" /></div>}>
              <Pagina key={rota} />
            </Suspense>
          </RedeDaPagina>
        ) : (
          <Layout
            ehAdmin={ehAdmin}
            recado={recado}
            ligada={ligadaAgora}
            onComoUsar={() => setTourAberto(true)}
            rota={rota} irPara={irPara} settings={settings} badges={badges} sync={sync}
            onInstalar={() => setInstalarAberto(true)}
          >
            {/* a rede de cada tela: um erro numa tela vira "carregando
                esta tela" e uma nova tentativa, sem derrubar o app */}
            <RedeDaPagina rota={rota}>
              <Suspense fallback={<div className="entrada"><span className="brand-mark pulse" /></div>}>
                <Pagina key={rota} />
              </Suspense>
            </RedeDaPagina>
          </Layout>
        )}
        <InstallPrompt forcarAberto={instalarAberto} onFechar={() => setInstalarAberto(false)} />
        {atualizar && (
          <div className="aviso-update" role="status">
            <span className="aviso-update-marca brand-mark" aria-hidden="true" />
            <div className="aviso-update-texto">
              <strong>Versão nova no tatame</strong>
              <span>Leva 2 segundos. Seus treinos e rolas continuam onde estão.</span>
            </div>
            <div className="aviso-update-botoes">
              <button className="btn ghost sm" onClick={() => setAtualizar(null)}>Depois</button>
              <button className="btn primary sm" onClick={() => { setAtualizando(true); setTimeout(atualizar, 1200); }}>Atualizar</button>
            </div>
          </div>
        )}
        {atualizando && (
          <div className="tela-atualizando" role="status" aria-live="polite">
            <div className="tela-atualizando-anel"><span className="brand-mark" /></div>
            <div className="tela-atualizando-titulo">Atualizando</div>
            <div className="tela-atualizando-barra"><span /></div>
            <p>Seus treinos e rolas ficam onde estão.</p>
          </div>
        )}
        {atualizado && <div className="aviso-atualizado" role="status">✓ App atualizado</div>}
        {/* fechar também conta como visto: o tour voltava a cada abertura do app
            pra quem fechava antes do fim (reabre em Como usar) */}
        <Tour aberto={tourAberto} onClose={() => { setTourAberto(false); salvarSettings({ tourVisto: 1 }); }} onConcluir={() => salvarSettings({ tourVisto: 1 })} />
        <Celebracao marco={celebrar} onFechar={() => setCelebrar(null)} />
        <Renovacao />
        <PremiumNoApp />
        <PerguntaIdade pausado={tourAberto} />
      </AppCtx.Provider>
    </ToastProvider>
  );
}
