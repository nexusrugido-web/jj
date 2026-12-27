import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { Btn, Field, Input, useToast } from './UI';
import { limparWhatsapp } from '../lib/leads';

/* ============================================================
   ACEITE

   Pedido uma vez só, antes de a pessoa usar o app. Registra
   data e versão do documento aceito, que é o que serve de
   prova se algum dia precisar.

   Os dois itens ficam separados: um é o contrato, o outro é o
   reconhecimento de que isto não substitui professor nem
   médico. Juntar os dois numa caixa só enfraquece os dois.

   Receber novidades é à parte: opcional, desmarcado, e só aparece
   pra quem tem conta (é pra ela que o e-mail vai).
   ============================================================ */

export const VERSAO_DOCS = '2026-12-27.1';

export default function Aceite({ onAceitar, onSair, irPara, perguntarNovidades }) {
  const [contrato, setContrato] = useState(false);
  const [limites, setLimites] = useState(false);
  const [novidades, setNovidades] = useState(false);
  const [whatsapp, setWhatsapp] = useState('');
  const toast = useToast();
  const pronto = contrato && limites;

  function aceitar() {
    const numero = limparWhatsapp(whatsapp);
    if (novidades && numero === null) { toast('Confira o WhatsApp: DDD e número. Ou deixe em branco.', 'err'); return; }
    onAceitar({ versao: VERSAO_DOCS, em: new Date().toISOString() }, novidades ? { whatsapp: numero || null } : null);
  }

  return (
    <div className="entrada">
      <div className="entrada-card">
        <div className="entrada-topo">
          <span className="brand-mark" />
          <div className="entrada-marca">
            <span className="entrada-nome">Neuro Jitsu</span>
            <span className="entrada-sub">antes de começar</span>
          </div>
        </div>

        <div className="entrada-corpo">
          <div>
            <h1 className="entrada-titulo">Duas coisas rápidas</h1>
            <p className="entrada-apoio" style={{ marginTop: 8 }}>
              É pedido uma vez só, e depois você não vê mais.
            </p>
          </div>

          <button type="button" className={`aceite ${contrato ? 'on' : ''}`} onClick={() => setContrato(!contrato)}>
            <span className="aceite-caixa"><Check size={12} strokeWidth={3} /></span>
            <span className="aceite-txt">
              Li e aceito os{' '}
              <a onClick={(e) => { e.stopPropagation(); irPara('termos'); }}>termos de uso</a>
              {' '}e a{' '}
              <a onClick={(e) => { e.stopPropagation(); irPara('privacidade'); }}>política de privacidade</a>.
            </span>
          </button>

          <button type="button" className={`aceite ${limites ? 'on' : ''}`} onClick={() => setLimites(!limites)}>
            <span className="aceite-caixa"><Check size={12} strokeWidth={3} /></span>
            <span className="aceite-txt">
              Entendo que o Neuro Jitsu organiza os meus treinos e sugere o que estudar, mas não substitui o meu
              professor nem orientação médica.
            </span>
          </button>

          {perguntarNovidades && (
            <button type="button" className={`aceite ${novidades ? 'on' : ''}`} aria-pressed={novidades} onClick={() => setNovidades(!novidades)}>
              <span className="aceite-caixa"><Check size={12} strokeWidth={3} /></span>
              <span className="aceite-txt">
                Opcional: tenho 18 anos ou mais e quero receber novidades e ofertas do Neuro Jitsu por e-mail. Dá pra sair quando quiser, em Ajustes.
              </span>
            </button>
          )}
          {perguntarNovidades && novidades && (
            <Field label="WhatsApp (opcional)" hint="Só se quiser receber por lá também.">
              <Input type="tel" inputMode="tel" autoComplete="tel" value={whatsapp} placeholder="(11) 91234-5678"
                onChange={(e) => setWhatsapp(e.target.value)} />
            </Field>
          )}

          <p className="micro muted" style={{ lineHeight: 1.65 }}>
            Os seus treinos ficam no seu aparelho (e na sua conta, se você criar uma) e não são mostrados pra ninguém sem você mandar.
          </p>
        </div>

        <div className="entrada-pe">
          <button className="btn ghost" onClick={onSair}>Agora não</button>
          <span className="spacer" />
          <Btn
            variant="primary"
            icon={Check}
            disabled={!pronto}
            onClick={aceitar}
          >
            Aceitar e continuar
          </Btn>
        </div>
      </div>
    </div>
  );
}
