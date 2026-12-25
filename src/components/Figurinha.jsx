import React, { useEffect, useRef, useState } from 'react';
import { Download, Share2, Copy, Link2, RefreshCw, Check, Plus } from 'lucide-react';
import { Sheet, Btn, Seg, Diamante, useToast } from './UI';
import { useApp } from '../contexto';
import { FAIXAS } from '../db/seed';
import { podeVer, pedirOferta } from '../lib/plano';
import {
  desenharFigurinha, paraPNG, INSTAGRAM, FRASES, TEMAS, DESENHOS, DESENHO_PADRAO, urlDoDesenho, lerFrase,
} from '../lib/figurinha';
import { compartilhar } from '../lib/card';
import { useMinhaDivisao, nomeDivisao } from '../lib/liga';

/* ============================================================
   A FOLHA DA FIGURINHA

   Mostra a imagem pronta e três saídas: compartilhar (vai direto
   pro Instagram no celular), baixar o PNG e copiar, que é como o
   Strava faz: copia, abre o story e cola por cima da foto.

   A pessoa escolhe o fundo, se sai com frase de impacto (e troca
   por outra) e a cor. Tudo é de graça, porque cada post leva o
   Neuro Jitsu pra quem ainda não conhece; só as cores extras são
   do Premium, e a prévia mostra elas antes de pedir pra assinar.

   dados  { selo, grande, sub, pct, faixa }
   tipo   qual lista de frases (graduacao, recorde, ofensiva,
          semana, meta, marco)
   link   opcional { tipo, dados, texto }: manda o card como link
   limpa  começa sem frase e sem a linha de cima (as conquistas)
   ============================================================ */
export default function Figurinha({ aberto, onClose, dados, tipo = 'marco', link, limpa = false }) {
  const { acesso, settings } = useApp();
  const toast = useToast();
  const [fundo, setFundo] = useState('sem');
  /* limpa (Conquistas e metas): começa só com a marca e o título, sem
     frase, linha de cima, detalhe, faixa nem desenho; a pessoa liga o que quiser */
  const [comFrase, setComFrase] = useState(!limpa);
  const [comSelo, setComSelo] = useState(!limpa);
  const [comSub, setComSub] = useState(!limpa);
  const [comFaixa, setComFaixa] = useState(!limpa);
  const frases = FRASES[tipo] || FRASES.marco;
  /* começa numa frase qualquer: senão todo mundo posta a mesma */
  const [qualFrase, setQualFrase] = useState(() => Math.floor(Math.random() * frases.length));
  const [tema, setTema] = useState('app');
  const [desenho, setDesenho] = useState(limpa ? '' : DESENHO_PADRAO[tipo] || '');
  const [url, setUrl] = useState(null);
  const blob = useRef(null);
  const chave = JSON.stringify(dados || {});

  const faixa = settings.faixa || 'branca';
  /* a preta pega o vermelho da ponteira: cinza escuro some no fundo escuro */
  const corFaixa = faixa === 'preta' ? '#c1272d' : FAIXAS.find((f) => f.id === faixa)?.cor;
  const frase = comFrase ? lerFrase(frases[qualFrase % frases.length]) : { t: '', autor: '' };
  const travado = !!TEMAS.find((t) => t.id === tema)?.premium && !podeVer(acesso, 'temasFigurinha');

  /* a divisão da liga vai como selo embaixo da marca */
  const minhaDivisao = useMinhaDivisao();
  useEffect(() => {
    if (!aberto) return undefined;
    let vivo = true;
    desenharFigurinha({
      ...JSON.parse(chave), selo: comSelo ? dados?.selo : '', sub: comSub ? dados?.sub || '' : '',
      faixa: comFaixa ? dados?.faixa || null : null, frase: frase.t, autor: frase.autor,
      tema, corFaixa, desenho, fundo: fundo === 'com',
      divisao: minhaDivisao?.divisao && minhaDivisao.divisao !== 'branca' ? nomeDivisao(minhaDivisao.divisao) : '',
    })
      .then(paraPNG)
      .then((b) => {
        if (!vivo || !b) return;
        blob.current = b;
        setUrl((antes) => { if (antes) URL.revokeObjectURL(antes); return URL.createObjectURL(b); });
      })
      .catch((e) => console.error('[figurinha]', e));
    return () => { vivo = false; };
  }, [aberto, fundo, chave, comSelo, comSub, comFaixa, frase.t, frase.autor, tema, corFaixa, desenho, minhaDivisao?.divisao]);

  const arquivo = () => new File([blob.current], 'neurojitsu.png', { type: 'image/png' });
  const podeCompartilhar = (() => {
    try { return !!blob.current && !!navigator.canShare?.({ files: [arquivo()] }); } catch { return false; }
  })();
  const podeCopiar = typeof window !== 'undefined' && 'ClipboardItem' in window && !!navigator.clipboard?.write;

  async function mandar() {
    try {
      await navigator.share({ files: [arquivo()], text: INSTAGRAM });
    } catch (e) {
      if (e?.name !== 'AbortError') toast('Não abriu o compartilhar. Baixe a imagem.', 'err');
    }
  }

  function baixar() {
    const a = document.createElement('a');
    a.href = url;
    a.download = `neurojitsu-${fundo === 'com' ? 'card' : 'figurinha'}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function copiar() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob.current })]);
      toast('Copiada. No story, cole por cima da sua foto.');
    } catch {
      toast('Não deu pra copiar aqui. Baixe a imagem.', 'err');
    }
  }

  return (
    <Sheet aberto={aberto} onClose={onClose} titulo="Compartilhar no story">
      <div className={`figurinha-previa ${fundo === 'sem' ? 'xadrez' : ''}`}>
        {url ? <img src={url} alt="Prévia da imagem" /> : <span className="micro muted">Montando a imagem…</span>}
      </div>

      <div className="figurinha-opcoes">
        <Seg value={fundo} onChange={setFundo} options={[{ id: 'sem', nome: 'Sem fundo' }, { id: 'com', nome: 'Com fundo' }]} />
        {/* o que sai além do resultado: o rótulo ("minha semana") e a frase */}
        <div className="figurinha-liga">
          <button type="button" className={comSelo ? 'on' : ''} aria-pressed={comSelo} onClick={() => setComSelo(!comSelo)}>
            {comSelo ? <Check size={14} /> : <Plus size={14} />} Rótulo
          </button>
          {dados?.sub && (
            <button type="button" className={comSub ? 'on' : ''} aria-pressed={comSub} onClick={() => setComSub(!comSub)}>
              {comSub ? <Check size={14} /> : <Plus size={14} />} Detalhe
            </button>
          )}
          {dados?.faixa && (
            <button type="button" className={comFaixa ? 'on' : ''} aria-pressed={comFaixa} onClick={() => setComFaixa(!comFaixa)}>
              {comFaixa ? <Check size={14} /> : <Plus size={14} />} Faixa
            </button>
          )}
          <button type="button" className={comFrase ? 'on' : ''} aria-pressed={comFrase} onClick={() => setComFrase(!comFrase)}>
            {comFrase ? <Check size={14} /> : <Plus size={14} />} Frase
          </button>
          {comFrase && (
            <button type="button" aria-label="Outra frase" onClick={() => setQualFrase((i) => i + 1)}>
              <RefreshCw size={14} /> Outra frase
            </button>
          )}
        </div>
        {/* o desenho de jiu-jitsu: toca pra trocar, o primeiro tira */}
        <div className="figurinha-desenhos" role="radiogroup" aria-label="Desenho">
          <button type="button" role="radio" aria-checked={!desenho} className={!desenho ? 'on' : ''} onClick={() => setDesenho('')}>
            <span className="micro">Sem desenho</span>
          </button>
          {DESENHOS.map((d) => (
            <button key={d.id} type="button" role="radio" aria-checked={desenho === d.id} aria-label={d.nome}
              className={desenho === d.id ? 'on' : ''} onClick={() => setDesenho(d.id)}>
              <img src={urlDoDesenho(d.id)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
        <Seg value={tema} onChange={setTema} options={TEMAS.map((t) => ({
          id: t.id,
          nome: t.premium ? <span className="row" style={{ gap: 5, justifyContent: 'center' }}>{t.nome} <Diamante size={12} /></span> : t.nome,
        }))} />
      </div>

      {travado ? (
        <div className="figurinha-premium">
          <p className="tiny" style={{ lineHeight: 1.6 }}>
            <b>A cor da faixa e o dourado são do Premium.</b> Na cor do app, a figurinha inteira continua de graça.
          </p>
          <Btn variant="primary" onClick={() => { onClose(); pedirOferta('temasFigurinha'); }} style={{ width: '100%' }}>Liberar no Premium</Btn>
        </div>
      ) : (
        <div className="col" style={{ gap: 8 }}>
          {podeCompartilhar && <Btn variant="primary" icon={Share2} onClick={mandar} disabled={!url}>Compartilhar</Btn>}
          <div className="row" style={{ gap: 8 }}>
            <Btn variant={podeCompartilhar ? 'contorno' : 'primary'} icon={Download} onClick={baixar} disabled={!url} style={{ flex: 1 }}>
              Baixar
            </Btn>
            {podeCopiar && (
              <Btn variant="contorno" icon={Copy} onClick={copiar} disabled={!url} style={{ flex: 1 }}>Copiar</Btn>
            )}
          </div>
          {link && (
            <Btn variant="ghost" icon={Link2} onClick={async () => {
              const r = await compartilhar(link.tipo, link.dados, link.texto);
              if (r === 'copiado') toast('Link copiado');
              else if (r === 'erro') toast('Não consegui gerar o link agora', 'err');
            }}>Mandar como link</Btn>
          )}
        </div>
      )}

      <p className="micro muted" style={{ lineHeight: 1.6 }}>
        {fundo === 'sem'
          ? `Sem fundo é pra ir por cima da sua foto: no story, cole a imagem copiada ou use a figurinha de foto. Marque ${INSTAGRAM}.`
          : `Com fundo dá pra postar sozinha, no story ou no feed. Marque ${INSTAGRAM}.`}
      </p>
    </Sheet>
  );
}
