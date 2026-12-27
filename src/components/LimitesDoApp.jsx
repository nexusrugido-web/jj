import React, { useState, useEffect } from 'react';
import { Database, TriangleAlert, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { chamarIA } from '../lib/ai';
import { contaDoBanco, BANCO_MB } from '../lib/limitesDoApp';
import { Card, Btn, Stat, Bar } from './UI';

/* ============================================================
   OS LIMITES DO PLANO GRÁTIS

   Quanto já foi do banco e da IA. O tráfego o banco não sabe:
   fica o link pro painel do Supabase.
   ============================================================ */
const REF = (import.meta.env.VITE_SUPABASE_URL || '').match(/\/\/(\w+)\.supabase\.co/)?.[1];
const num = (v, casas = 1) => v.toLocaleString('pt-BR', { maximumFractionDigits: casas });
const quando = (m) => (m === null ? 'sem previsão' : m > 60 ? 'mais de 5 anos' : m < 1 ? 'menos de 1 mês' : `${num(m, 0)} ${Math.round(m) === 1 ? 'mês' : 'meses'}`);
const NOMES = [[/whisper.*turbo/, 'Áudio, reserva'], [/whisper/, 'Áudio'], [/120b/, 'Texto'], [/20b/, 'Texto, reserva']];
const nomeDo = (modelo) => NOMES.find(([re]) => re.test(modelo))?.[1] || modelo;

export default function LimitesDoApp() {
  const [banco, setBanco] = useState(undefined); // undefined = buscando, null = falhou
  const [ia, setIa] = useState(undefined);

  function buscar() {
    supabase.rpc('limites_do_app').then(({ data }) => setBanco(data ? contaDoBanco(data) : null), () => setBanco(null));
    chamarIA('cota').then((r) => setIa(r.modelos), () => setIa(null));
  }
  useEffect(buscar, []);

  return (
    <Card style={{ marginBottom: 14 }}>
      <div className="card-head">
        <h2 className="h-sec row" style={{ gap: 8 }}><Database size={16} /> Limites do plano grátis</h2>
        <Btn size="sm" variant="ghost" icon={RefreshCw} onClick={buscar}>Atualizar</Btn>
      </div>

      {banco?.aviso && (
        <div className="valida atencao" style={{ marginBottom: 12 }} role="alert">
          <TriangleAlert size={15} className="valida-ico" style={{ color: 'var(--roar)' }} />
          <p className="micro muted" style={{ lineHeight: 1.65 }}>
            O banco passou de 70% do limite. Se encher, o app para de salvar na nuvem: hora de assinar o plano pago do Supabase.
          </p>
        </div>
      )}
      {banco === null && <p className="tiny muted">Não consegui ler o banco. Confira a internet e se o 79-limites.sql já rodou no Supabase.</p>}
      {banco === undefined && <p className="tiny muted">Medindo.</p>}
      {banco && (
        <>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 12, marginBottom: 10 }}>
            <Stat size="sm" valor={`${num(banco.mb)} MB`} label={`de ${BANCO_MB} MB do banco`} sub={`${num(banco.parte * 100)}% usado`} tone={banco.aviso ? 'blood' : undefined} />
            <Stat size="sm" valor={banco.porAtivo === null ? '-' : `${num(banco.porAtivo, 2)} MB`} label="por aluno ativo" sub="ativo nos últimos 30 dias" />
            <Stat size="sm" valor={quando(banco.meses)} label="até encher" sub="no ritmo dos últimos 30 dias" />
          </div>
          <Bar v={banco.mb} max={BANCO_MB} tone={banco.aviso ? 'blood' : 'jade'} />
        </>
      )}

      <div className="eyebrow" style={{ margin: '16px 0 8px' }}>IA, pedidos usados hoje no app inteiro</div>
      {ia === undefined && <p className="tiny muted">Medindo.</p>}
      {ia === null && <p className="tiny muted">Não consegui perguntar ao servidor da IA.</p>}
      {ia?.length === 0 && <p className="tiny muted">Ninguém usou a IA desde a última publicação do app, então ainda não há número.</p>}
      {ia?.length > 0 && (
        <div className="col" style={{ gap: 6 }}>
          {ia.map((m) => (
            <div key={m.modelo} className="row tiny" style={{ gap: 8 }}>
              <span style={{ flex: 1 }}>{nomeDo(m.modelo)}</span>
              <span className="num">{m.limite - m.restam} de {m.limite}</span>
            </div>
          ))}
        </div>
      )}
      <p className="micro muted" style={{ marginTop: 12, lineHeight: 1.6 }}>
        É o que a Groq disse no último pedido. Ela também limita por tamanho do texto, então pode acabar antes.
        {REF && <> O tráfego (5 GB por mês) só aparece no <a href={`https://supabase.com/dashboard/project/${REF}/settings/billing/usage`} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>painel do Supabase</a>.</>}
      </p>
    </Card>
  );
}
