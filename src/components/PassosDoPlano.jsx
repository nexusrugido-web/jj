import React from 'react';
import { Check } from 'lucide-react';
import { Chip } from './UI';
import { marcarPeca, paradasDe, pontosDoPlano, estadoDosPontos } from '../lib/planos';
import { PONTOS } from '../db/scoring';
import { pecasDoPlano, resultadosDe } from '../lib/linha';

/* O plano escolhido no rola, passo a passo: a lista ensina a sequência e
   dois toques registram o uso (até onde chegou e como acabou). Grava o
   mesmo r.plano de sempre; quem quer contar tudo usa a linha da luta.
   onPonto: um toque põe o ponto em "Meus lances"; sem ele (campeonato)
   a pergunta do ponto não aparece. */
export default function PassosDoPlano({ plano, rp, r, destinoDe, onMudar, onPonto }) {
  const pecas = pecasDoPlano(plano);
  const atual = pecas.find((x) => x.id === rp.peca);
  if (!pecas.length) return null;
  const encaixou = atual?.tipo === 'golpe'
    ? resultadosDe(plano, { quem: 'eu', peca: atual.id }, destinoDe).find((x) => x.id === 'encaixou') : null;
  const pontos = onPonto ? estadoDosPontos(pontosDoPlano(plano, rp, destinoDe), rp.pontuou, r.ptsMeus, r.tecMeus) : [];
  const tocar = (id) => onMudar(id === rp.peca
    ? { ...rp, peca: null, caminho: [], encaixou: false, parou: '', saida: '' }
    : marcarPeca(plano, rp, id));
  return (
    <div className="plano-passos">
      <span className="label">Até onde você chegou?</span>
      <ol>
        {pecas.map((x, n) => {
          const on = x.id === rp.peca;
          return (
            <li key={x.id}>
              <button type="button" className={`plano-passo ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => tocar(x.id)}>
                <span className="plano-passo-n num">{on ? <Check size={14} strokeWidth={3} /> : n + 1}</span>
                <span className="plano-passo-txt">
                  {x.reacao && x.via !== null && <small>quando {x.reacao}</small>}
                  <strong>{x.golpe}</strong>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {atual && (
        <>
          <span className="label">E como acabou?</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {encaixou && <Chip on={!!rp.encaixou} onClick={() => onMudar({ ...rp, encaixou: !rp.encaixou, parou: '', saida: '' })}>{encaixou.nome}</Chip>}
            {paradasDe(atual).map((x) => (
              <Chip key={x.id} on={rp.parou === x.id} onClick={() => onMudar({ ...rp, encaixou: false, parou: rp.parou === x.id ? '' : x.id, saida: '' })}>{x.nome}</Chip>
            ))}
          </div>
        </>
      )}
      {pontos.length > 0 && (
        <>
          <span className="label">Contou ponto? Só se segurou 3 segundos</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {pontos.map((x) => {
              const pt = PONTOS.find((y) => y.id === x.ponto);
              return x.estado === 'ja'
                ? <span key={`${x.ponto}|${x.nome}`} className="chip muted">{pt.nome}: já está nos lances</span>
                : <Chip key={`${x.ponto}|${x.nome}`} on={x.estado === 'meu'} onClick={() => onPonto(x)}>{pt.nome} +{pt.pts}</Chip>;
            })}
          </div>
        </>
      )}
    </div>
  );
}
