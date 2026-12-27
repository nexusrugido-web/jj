import React, { useState, useEffect } from 'react';
import { Mail, RefreshCw, Download } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Card, Btn, Chip, Empty, Stat } from './UI';
import { fmtData } from '../lib/utils';
import { baixarPlanilha } from '../lib/planilha';
import { ETAPAS } from '../lib/leads';

/* ============================================================
   OS LEADS

   As etapas contam todo mundo, só em número. A lista e a planilha
   têm só quem aceitou receber novidades: o servidor não manda o
   resto (supabase/78-leads.sql).
   ============================================================ */
const nomeEtapa = (id) => ETAPAS.find(([e]) => e === id)?.[1] || id;
const dia = (iso) => (iso ? fmtData(String(iso).slice(0, 10)) : '');

const COLUNAS = [
  ['nome', 'Nome'], ['email', 'E-mail'], ['whatsapp', 'WhatsApp'],
  [(l) => nomeEtapa(l.etapa), 'Etapa'],
  [(l) => dia(l.aceitou_em), 'Aceitou em'], [(l) => dia(l.criou_em), 'Criou a conta em'],
  [(l) => dia(l.ultimo_treino), 'Último treino'],
];

export default function Leads() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [etapa, setEtapa] = useState(null);

  async function buscar() {
    setCarregando(true);
    try {
      const { data, error } = await supabase.rpc('leads_do_app');
      if (error) throw error;
      setDados(data);
      setErro(false);
    } catch (e) {
      console.error('[leads]', e);
      setErro(true);
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { buscar(); }, []);

  if (erro) {
    return (
      <Card>
        <Empty
          icon={Mail}
          titulo="Não consegui ler os leads"
          texto="Confira a internet e se o 78-leads.sql já rodou no Supabase."
          acao={<Btn variant="primary" icon={RefreshCw} onClick={buscar}>Tentar de novo</Btn>}
        />
      </Card>
    );
  }
  if (!dados) return <Card><p className="tiny muted">Buscando os leads.</p></Card>;

  const mostrados = dados.leads.filter((l) => !etapa || l.etapa === etapa);

  return (
    <>
      <Card style={{ marginBottom: 14 }}>
        <div className="card-head">
          <h2 className="h-sec">Todas as contas, por etapa</h2>
          <Btn size="sm" variant="ghost" icon={RefreshCw} onClick={buscar} disabled={carregando}>Atualizar</Btn>
        </div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(118px,1fr))', gap: 12 }}>
          {ETAPAS.map(([id, nome]) => (
            <Stat key={id} size="sm" valor={dados.etapas[id]?.contas || 0} label={nome.toLowerCase()}
              sub={`${dados.etapas[id]?.aceitaram || 0} aceitaram`} />
          ))}
        </div>
        <p className="micro muted" style={{ marginTop: 12, lineHeight: 1.6 }}>
          Cada pessoa conta numa etapa só. Parou é quem já treinou, não comprou e está há mais de 14 dias sem registrar.
        </p>
      </Card>

      <Card>
        <div className="card-head">
          <h2 className="h-sec">Quem aceitou receber novidades</h2>
          <Btn size="sm" icon={Download} disabled={!mostrados.length}
            onClick={() => baixarPlanilha('leads', COLUNAS, mostrados)}>Baixar planilha</Btn>
        </div>
        <div className="row wrap" style={{ gap: 6, marginBottom: 12 }}>
          {[[null, 'Todas'], ...ETAPAS].map(([id, nome]) => (
            <button key={nome} type="button" className={`chip ${etapa === id ? 'on' : ''}`} onClick={() => setEtapa(id)}>{nome}</button>
          ))}
        </div>
        {!mostrados.length ? (
          <p className="tiny muted">Ninguém aqui ainda.</p>
        ) : (
          <div className="col" style={{ gap: 12 }}>
            {mostrados.map((l) => (
              <div key={l.user_id} className="row wrap" style={{ gap: 10 }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div className="tiny" style={{ fontWeight: 600 }}>{l.nome || 'Sem nome'}</div>
                  <div className="micro muted">{l.email}{l.whatsapp ? ` · ${l.whatsapp}` : ''}</div>
                </div>
                <Chip>{nomeEtapa(l.etapa)}</Chip>
                <span className="micro muted">aceitou {dia(l.aceitou_em)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
