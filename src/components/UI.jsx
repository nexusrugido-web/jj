import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { X, Check, AlertTriangle, Minus, Plus, Search, CalendarDays, Gem, ChevronDown, Building2 } from 'lucide-react';
import { useApp } from '../contexto';
import { hoje, addDias, fmtData } from '../lib/utils';
import { FAIXAS } from '../db/seed';
import { visualDaFaixa } from '../lib/faixas';
import Sheet from './Sheet';

/* ---------------- Toasts ---------------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [lista, setLista] = useState([]);
  const push = useCallback((texto, tipo = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setLista((l) => [...l, { id, texto, tipo }]);
    setTimeout(() => setLista((l) => l.filter((t) => t.id !== id)), Math.max(2600, String(texto).length * 70)); // aviso comprido fica até dar pra ler
  }, []);
  /* aviso de quem está fora das telas (o App, que é quem monta este provedor) */
  useEffect(() => {
    const avisar = (e) => push(e.detail, 'err');
    window.addEventListener('avisar-erro', avisar);
    return () => window.removeEventListener('avisar-erro', avisar);
  }, [push]);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {lista.map((t) => (
          <div key={t.id} className={`toast ${t.tipo}`}>
            {t.tipo === 'err' ? <AlertTriangle size={15} /> : <Check size={15} />}
            {t.texto}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------------- Primitivos ---------------- */
export const Card = ({ children, className = '', ...p }) => (
  <div className={`card ${className}`} {...p}>{children}</div>
);

export function Btn({ children, variant = '', size = '', icon: Icon, className = '', ...p }) {
  return (
    <button className={`btn ${variant} ${size} ${className}`} {...p}>
      {Icon && <Icon size={size === 'xs' ? 13 : 15} />}
      {children}
    </button>
  );
}

/* o segundo toque do toque duplo não vale: ele repetia o registro ou
   caía no botão que apareceu no lugar */
export function useUmToque(ms = 600) {
  const ultimo = React.useRef(0);
  return () => {
    const agora = Date.now();
    if (agora - ultimo.current < ms) return false;
    ultimo.current = agora;
    return true;
  };
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      {label && <span className="label">{label}</span>}
      {children}
      {hint && <span className="micro muted">{hint}</span>}
    </label>
  );
}

export const Input = (p) => <input className={`input ${p.type === 'number' ? 'num-in' : ''}`} {...p} />;

/* ============================================================
   CAMPO DE NÚMERO QUE DEIXA APAGAR

   Com o valor preso ao número, apagar o conteúdo virava 0 na
   hora, e o zero ficava grudado no que a pessoa digitava depois:
   quem queria 60 acabava com "060". Aqui o texto é local
   enquanto o campo está em uso, e só o número sai pra fora.
   ============================================================ */
export function NumeroInput({ valor, onChange, vazio = 0, ...p }) {
  const [texto, setTexto] = React.useState(valor == null ? '' : String(valor));
  const digitando = React.useRef(false);

  React.useEffect(() => {
    if (!digitando.current) setTexto(valor == null ? '' : String(valor));
  }, [valor]);

  return (
    <Input
      type="number"
      inputMode="numeric"
      value={texto}
      onFocus={() => { digitando.current = true; }}
      onBlur={() => {
        digitando.current = false;
        if (texto === '') { setTexto(String(vazio)); onChange(vazio); }
        else setTexto(String(Number(texto)));
      }}
      onChange={(e) => {
        const t = e.target.value;
        setTexto(t);
        onChange(t === '' ? vazio : Number(t));
      }}
      {...p}
    />
  );
}
export const Textarea = (p) => <textarea className="textarea" {...p} />;
export const Select = ({ children, ...p }) => <select className="select" {...p}>{children}</select>;

export function Switch({ on, onChange, label }) {
  return (
    <button type="button" className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} aria-pressed={on}>
      <span className="switch-track" />
      {label && <span className="tiny">{label}</span>}
    </button>
  );
}

export function Seg({ value, onChange, options }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button
          key={o.id}
          role="tab"
          aria-selected={value === o.id}
          className={value === o.id ? 'on' : ''}
          onClick={() => onChange(o.id)}
        >
          {o.nome}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ value, onChange, min = 0, max = 999, step = 1, suffix = '' }) {
  return (
    <div className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, value - step))} aria-label="Diminuir">
        <Minus size={15} />
      </button>
      <span className="stepper-val">{value}{suffix}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + step))} aria-label="Aumentar">
        <Plus size={15} />
      </button>
    </div>
  );
}

export function Busca({ value, onChange, placeholder = 'Buscar…' }) {
  return (
    <div style={{ position: 'relative', flex: 1, minWidth: 160 }}>
      <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--dimmer)' }} />
      <input
        className="input"
        style={{ paddingLeft: 34 }}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

export function Chip({ children, on, onClick, tone = '', ...p }) {
  const C = onClick ? 'button' : 'span';
  return (
    <C className={`chip ${on ? 'on' : ''} ${tone}`} onClick={onClick} type={onClick ? 'button' : undefined} {...p}>
      {on && <Check size={12} strokeWidth={3} className="chip-check" aria-hidden />}
      {children}
    </C>
  );
}

export function Stat({ valor, label, sub, icon: Icon, tone, size }) {
  /* o número manda; o ícone vai pequeno junto do rótulo, sem roubar largura */
  const cor = tone ? { color: `var(--${tone})` } : undefined;
  return (
    <div className="stat">
      <span className={`stat-val num ${size === 'sm' ? 'sm' : ''}`} style={cor}>{valor}</span>
      <span className="stat-lab">{Icon && <Icon size={14} style={cor} />}{label}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

export function Bar({ v, max = 100, tone = '' }) {
  return (
    <div className={`bar ${tone}`}>
      <i style={{ width: `${Math.min(100, max ? (v / max) * 100 : 0)}%` }} />
    </div>
  );
}

export function BeltTag({ faixa, graus = 0, children }) {
  const f = FAIXAS.find((x) => x.id === faixa) || FAIXAS[0];
  return (
    <span className="belt-tag">
      <span className="belt-bar" style={{ background: visualDaFaixa(faixa), border: faixa === 'preta' ? '1px solid #4a5250' : 'none' }} />
      {children || f.nome}
      {graus > 0 && <span className="num micro muted">{'|'.repeat(graus)}</span>}
    </span>
  );
}

export function Empty({ icon: Icon, titulo, texto, acao }) {
  return (
    <div className="empty">
      {Icon && <span className="empty-ico"><Icon size={22} /></span>}
      <div>
        <div style={{ fontWeight: 600, color: 'var(--chalk)' }}>{titulo}</div>
        {texto && <div className="tiny" style={{ marginTop: 4, maxWidth: 380 }}>{texto}</div>}
      </div>
      {acao}
    </div>
  );
}

/* ---------------- o diamante do Premium ----------------
   Marca o que é do Premium, na cor de destaque que a pessoa escolheu.
   Só aparece com a cobrança ligada: sem cobrança, nada é premium. */
export function Diamante({ size = 13 }) {
  const app = useApp();
  if (!app?.ligada?.('cobranca')) return null;
  return <Gem size={size} className="diamante" aria-label="premium" />;
}

/* ---------------- Modal / Confirmar (agora vêm do Sheet) ---------------- */
export { Sheet };
export { Modal, ConfirmarSheet as Confirmar } from './Sheet';

/* ---------------- Contador animado ---------------- */
export function Contador({ valor, dur = 900, suffix = '' }) {
  const [n, setN] = useState(0);
  const alvo = Number(valor) || 0;
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setN(alvo); return; }
    let raf;
    const t0 = performance.now();
    const de = 0;
    const tick = (t) => {
      /* o relógio do quadro pode vir uns ms antes do t0: sem o 0, o número nascia negativo */
      const p = Math.min(1, Math.max(0, (t - t0) / dur));
      const e = 1 - Math.pow(1 - p, 3);
      setN(Math.round(de + (alvo - de) * e));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [alvo, dur]);
  return <>{n.toLocaleString('pt-BR')}{suffix}</>;
}

/* ============================================================
   QUANDO FOI

   Quase todo registro é de hoje ou de ontem. Um campo de data
   obriga a pessoa a abrir o calendário do sistema e confirmar o
   óbvio. Aqui o botão já diz "Hoje", e quem registra depois
   escolhe na folha, inclusive outro dia qualquer.
   ============================================================ */
const DIAS_DA_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const diaDaSemana = (iso) => DIAS_DA_SEMANA[new Date(`${iso}T00:00:00`).getDay()];

export function EscolherData({ valor, onChange, titulo = 'Quando foi', futuro = false }) {
  const [aberto, setAberto] = useState(false);
  const atalhos = futuro ? [] : [
    { data: hoje(), nome: 'Hoje' },
    { data: addDias(hoje(), -1), nome: 'Ontem' },
    { data: addDias(hoje(), -2), nome: 'Anteontem' },
  ];
  const atalho = atalhos.find((a) => a.data === valor);

  return (
    <>
      <button type="button" className="input" onClick={() => setAberto(true)} style={{ textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8 }}>
        <CalendarDays size={14} className={atalho ? '' : 'muted'} style={atalho ? { color: 'var(--accent)' } : undefined} />
        {/* "Hoje" em destaque: é o caso de quase todo registro */}
        {!valor ? <span className="muted">Escolher a data</span>
          : atalho ? <b style={{ color: 'var(--chalk)' }}>{atalho.nome}</b>
            : `${diaDaSemana(valor)}, ${fmtData(valor)}`}
      </button>

      <Sheet aberto={aberto} onClose={() => setAberto(false)} titulo={titulo}>
        <div className="col" style={{ gap: 9 }}>
          {atalhos.map((a) => (
            <button
              key={a.data} type="button"
              className={`opcao-meta ${valor === a.data ? 'on' : ''}`}
              onClick={() => { onChange(a.data); setAberto(false); }}
            >
              <div className="tiny" style={{ fontWeight: 600 }}>{a.nome}</div>
              <div className="micro muted" style={{ marginTop: 2 }}>{diaDaSemana(a.data)}, {fmtData(a.data)}</div>
            </button>
          ))}
        </div>
        <Field label="Outro dia">
          <Input
            type="date" value={valor} max={futuro ? undefined : hoje()}
            onChange={(e) => { if (e.target.value) { onChange(e.target.value); setAberto(false); } }}
          />
        </Field>
      </Sheet>
    </>
  );
}

/* ---------------- Finalizações de um rola ----------------
   Aceita a MESMA finalização várias vezes no mesmo rola.
   Guardado como lista simples (["Triângulo","Triângulo","Kimura"])
   e mostrado agrupado com contador. */
/* golpes: [{ id, nome, tecnica }] → toca o golpe, entra a técnica da origem mais provável.
   variacoesDe(nome): as outras origens do mesmo golpe, pra trocar com 1 toque. */
export function SubsInput({ valor = [], onChange, sugestoes = [], rapidas = [], tone = 'jade', placeholder = 'Ex.: Triângulo', golpes = null, variacoesDe = null }) {
  const [txt, setTxt] = useState('');
  const [trocando, setTrocando] = useState(null);
  const [todas, setTodas] = useState(false);
  const [dica, setDica] = useState(false);

  const grupos = useMemo(() => {
    const m = new Map();
    for (const v of valor) m.set(v, (m.get(v) || 0) + 1);
    return [...m.entries()];
  }, [valor]);

  const add = (v) => {
    const s = String(v).trim();
    if (!s) return;
    onChange([...valor, s]);
    setTxt('');
  };
  const remover = (nome) => {
    const i = valor.lastIndexOf(nome);
    if (i < 0) return;
    const novo = [...valor];
    novo.splice(i, 1);
    onChange(novo);
  };

  /* troca a origem de uma (a última) dessa finalização */
  const trocar = (de, para) => {
    const i = valor.lastIndexOf(de);
    if (i >= 0 && de !== para) { const novo = [...valor]; novo[i] = para; onChange(novo); }
    setTrocando(null);
    setTodas(false);
  };
  const outras = trocando && variacoesDe ? variacoesDe(trocando) : [];

  const sug = sugestoes
    .filter((s) => s.toLowerCase().includes(txt.toLowerCase()))
    .slice(0, 6);

  const atalhos = (rapidas.length ? rapidas : sugestoes.slice(0, 6)).slice(0, 8);

  return (
    <div className="col" style={{ gap: 9 }}>
      {grupos.length > 0 && (
        <div className="row wrap" style={{ gap: 6 }}>
          {grupos.map(([nome, n]) => (
            <span key={nome} className={`chip ${tone}`} style={{ paddingRight: 4 }}>
              {variacoesDe && variacoesDe(nome).length > 1 ? (
                <button type="button" className="chip-origem" aria-expanded={trocando === nome} aria-label={`Trocar de onde saiu ${nome}`}
                  onClick={() => { setTrocando(trocando === nome ? null : nome); setTodas(false); }}>
                  {nome} <ChevronDown size={11} />
                </button>
              ) : nome}
              {n > 1 && <b className="num" style={{ marginLeft: 3 }}>×{n}</b>}
              <button type="button" className="chip-mais" onClick={() => add(nome)} aria-label={`Mais um ${nome}`}>
                <Plus size={11} />
              </button>
              <button type="button" className="chip-menos" onClick={() => remover(nome)} aria-label={`Remover um ${nome}`}>
                <Minus size={11} />
              </button>
            </span>
          ))}
          <span className="chip" style={{ opacity: 0.7 }}>total {valor.length}</span>
          {variacoesDe && (
            <button type="button" className={`chip ${dica ? 'on' : ''}`} aria-expanded={dica} aria-label="Como trocar de onde saiu" onClick={() => setDica(!dica)}>?</button>
          )}
        </div>
      )}
      {dica && (
        <p className="micro muted" style={{ lineHeight: 1.6 }}>
          O app escolhe de onde a finalização saiu pelo que aconteceu no rola (montou, pegou as costas...). Errou? Toca no nome dela e escolhe a certa. Cada origem tem o grau dela: o armlock da guarda e o da montada sobem separados.
        </p>
      )}

      {outras.length > 1 && (
        <div className="col" style={{ gap: 6 }}>
          <span className="micro muted">De onde saiu?</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {(todas ? outras : outras.slice(0, 6)).map((o) => (
              <button key={o} type="button" className={`chip ${o === trocando ? tone : ''}`} aria-pressed={o === trocando} onClick={() => trocar(trocando, o)}>{o}</button>
            ))}
            {!todas && outras.length > 6 && (
              <button type="button" className="chip" onClick={() => setTodas(true)}>ver todas ({outras.length})</button>
            )}
          </div>
        </div>
      )}

      <div className="row" style={{ gap: 7 }}>
        <input
          className="input" value={txt} placeholder={placeholder}
          onChange={(e) => setTxt(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(txt); } }}
        />
        <button type="button" className="btn icon primary" onClick={() => add(txt)} disabled={!txt.trim()} aria-label="Adicionar">
          <Plus size={16} />
        </button>
      </div>

      {txt ? (
        sug.length > 0 && (
          <div className="chips-scroll">
            {sug.map((s) => <button key={s} type="button" className="chip" onClick={() => add(s)}>+ {s}</button>)}
          </div>
        )
      ) : golpes?.length ? (
        <div className="chips-scroll">
          {golpes.map((g) => <button key={g.id} type="button" className="chip" onClick={() => add(g.tecnica)}>+ {g.nome}</button>)}
        </div>
      ) : atalhos.length > 0 && (
        <div className="chips-scroll">
          {atalhos.map((s) => <button key={s} type="button" className="chip" onClick={() => add(s)}>+ {s}</button>)}
        </div>
      )}
    </div>
  );
}

/* ---------------- Contador de pontos IBJJF ----------------
   Toca pra marcar, toca no + pra somar. O total sai sozinho. */
/* rapidas(id): as técnicas que a pessoa mais usa naquele ponto; aparecem
   embaixo da vaga vazia e entram com 1 toque (onRapida) */
export function PontosInput({ valor = [], onChange, catalogo = [], tone = 'jade', nomes = {}, onNomear, rapidas = null, onRapida = null }) {
  const conta = useMemo(() => {
    const m = {};
    for (const id of valor) m[id] = (m[id] || 0) + 1;
    return m;
  }, [valor]);

  const add = (id) => onChange([...valor, id]);
  const tirar = (id) => {
    const i = valor.lastIndexOf(id);
    if (i < 0) return;
    const n = [...valor];
    n.splice(i, 1);
    onChange(n);
  };

  return (
    <div className="pts-grade">
      {catalogo.map((p) => {
        const n = conta[p.id] || 0;
        const ativo = n > 0;
        const marcadas = nomes[p.id] || [];
        return (
          <div key={p.id} className={`pts-item ${ativo ? tone : ''}`}>
            <button type="button" className="pts-toque" onClick={() => add(p.id)}>
              <span className="pts-nome">{p.nome}</span>
              <span className="pts-valor num">{p.pts}pt</span>
            </button>
            {ativo && (
              <>
                <div className="pts-ctrl">
                  <button type="button" onClick={() => tirar(p.id)} aria-label="Menos um"><Minus size={12} /></button>
                  <span className="num pts-n">{n}</span>
                  <button type="button" onClick={() => add(p.id)} aria-label="Mais um"><Plus size={12} /></button>
                </div>
                {/* uma vaga por ponto: 2 quedas podem ser single leg e baiana.
                    A vaga i guarda a técnica da i-ésima vez (opcional) */}
                {onNomear && Array.from({ length: Math.max(n, marcadas.length) }, (_, k) => (
                  <button key={k} type="button" className="pts-nomear" onClick={() => onNomear(p, Math.min(k, marcadas.length))}>
                    {n > 1 && <span className="num" style={{ opacity: 0.6, marginRight: 6 }}>{k + 1}ª</span>}
                    {marcadas[k]
                      ? marcadas[k]
                      : <span className="muted">qual foi? <span style={{ opacity: .6 }}>(opcional)</span></span>}
                  </button>
                ))}
                {onRapida && marcadas.length < n && (rapidas?.(p.id) || []).length > 0 && (
                  <div className="pts-rapidas">
                    {rapidas(p.id).slice(0, 3).map((nome) => (
                      <button key={nome} type="button" className="chip" onClick={() => onRapida(p, nome)}>+ {nome}</button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* Escolha em chips grandes, um por linha em telas pequenas */
export function EscolhaChips({ valor, onChange, opcoes, permiteLimpar = true }) {
  return (
    <div className="row wrap" style={{ gap: 7 }}>
      {opcoes.map((o) => (
        <button
          key={o.id}
          type="button"
          className={`chip ${valor === o.id ? 'on' : ''}`}
          style={{ minHeight: 38, paddingInline: 13 }}
          onClick={() => onChange(permiteLimpar && valor === o.id ? null : o.id)}
        >
          {o.icone ? <span className="num" style={{ opacity: 0.7 }}>{o.icone}</span> : null}
          {o.nome}
        </button>
      ))}
    </div>
  );
}

/* ============================================================
   PARCEIRO RÁPIDO

   Nome e faixa, e segue o rola. O parceiro entra na academia do
   treino; sem academia escolhida, o formulário pede uma das
   cadastradas. Sem nenhuma, a academia vem antes, pelo cadastro
   completo (onNovaAcademia abre o SheetAcademia do treino): nada
   de academia nascendo só de um nome digitado aqui.
   ============================================================ */
export function ParceiroRapido({ valor, partners = [], recentes = [], onEscolher, academias = [], academiaId = null, onNovaAcademia }) {
  const [criando, setCriando] = React.useState(false);
  const [nome, setNome] = React.useState('');
  const [faixa, setFaixa] = React.useState('');
  const [acad, setAcad] = React.useState(null);
  const doTreino = academias.find((a) => a.id === academiaId);
  const acadEscolhida = doTreino?.id || acad;
  const pronto = nome.trim() && acadEscolhida;
  const [salvando, setSalvando] = React.useState(false);
  const toast = useToast();

  async function criar() {
    const n = nome.trim();
    if (!pronto) return;
    setSalvando(true);
    try {
      const { db } = await import('../db/db');
      const existe = partners.find((p) => p.nome.toLowerCase() === n.toLowerCase());
      const id = existe ? existe.id : await db.partners.add({
        nome: n, faixa: faixa || null, graus: 0, academiaId: acadEscolhida, pesoRel: null,
        notas: '', criadoEm: Date.now(),
      });
      onEscolher(Number(id));
      setCriando(false); setNome(''); setFaixa(''); setAcad(null);
      if (!existe) toast(`${n} adicionado`);
    } catch {
      toast('Não consegui cadastrar o parceiro. Tente de novo.', 'err');
    } finally {
      setSalvando(false);
    }
  }

  if (criando) {
    return (
      <div className="parceiro-rapido-form">
        <div className="tiny" style={{ fontWeight: 700 }}>Novo parceiro</div>
        <Input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          placeholder="Nome ou apelido"
          autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); criar(); } }}
        />
        {doTreino ? (
          <div className="micro muted">Entra na academia do treino: <b style={{ color: 'var(--chalk)' }}>{doTreino.nome}</b></div>
        ) : academias.length ? (
          <>
            <div className="micro muted">Onde vocês treinam</div>
            <div className="row wrap" style={{ gap: 6 }}>
              {academias.map((a) => (
                <button key={a.id} type="button" className={`chip ${acad === a.id ? 'on' : ''}`}
                  style={{ minHeight: 36 }} onClick={() => setAcad(a.id)}>{a.nome}</button>
              ))}
            </div>
          </>
        ) : (
          <button type="button" className="valida atencao brilha" onClick={onNovaAcademia} style={{ width: '100%', textAlign: 'left' }}>
            <Building2 size={15} className="valida-ico" style={{ color: 'var(--roar)' }} />
            <div style={{ flex: 1 }}>
              <div className="tiny" style={{ fontWeight: 600 }}>Primeiro, a academia de vocês</div>
              <p className="micro muted" style={{ marginTop: 3, lineHeight: 1.6 }}>
                Toque aqui: nome, cidade e equipe. Depois o parceiro entra nela e o nome dele continua aqui.
              </p>
            </div>
          </button>
        )}
        <div className="micro muted">Faixa dele, se você souber</div>
        <div className="row wrap" style={{ gap: 6 }}>
          {['', 'branca', 'azul', 'roxa', 'marrom', 'preta'].map((f) => (
            <button
              key={f || 'desconhecida'} type="button"
              className={`chip ${faixa === f ? 'on' : ''}`}
              style={{ minHeight: 36, textTransform: f ? 'capitalize' : 'none' }}
              onClick={() => setFaixa(f)}
            >{f || 'Não sei'}</button>
          ))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Btn size="sm" variant="primary" onClick={criar} disabled={!pronto || salvando}>
            Adicionar
          </Btn>
          <Btn size="sm" variant="ghost" onClick={() => { setCriando(false); setNome(''); }}>
            Cancelar
          </Btn>
        </div>
      </div>
    );
  }

  /* os parceiros de sempre num toque; o resto fica no "Outro" */
  const porId = new Map(partners.map((p) => [p.id, p]));
  const chips = [...new Set([...(valor && porId.has(valor) ? [valor] : []), ...recentes])]
    .map((id) => porId.get(id)).filter(Boolean).slice(0, 6);
  const sobram = partners.filter((p) => !chips.includes(p));

  if (!partners.length) {
    return (
      <button type="button" className="parceiro-rapido-adicionar brilha" onClick={() => setCriando(true)}>
        <span className="parceiro-rapido-mais"><Plus size={16} /></span>
        <span className="parceiro-rapido-texto">
          <strong>Adicionar parceiro</strong>
          <small>Nome, faixa e onde vocês treinam; o resto pode ficar para depois</small>
        </span>
      </button>
    );
  }

  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="parceiro-chips">
        {chips.map((p) => (
          <button key={p.id} type="button" className={`chip ${valor === p.id ? 'on' : ''}`} aria-pressed={valor === p.id}
            onClick={() => onEscolher(valor === p.id ? null : p.id)}>{p.nome}</button>
        ))}
        <button type="button" className="chip" onClick={() => setCriando(true)}><Plus size={13} /> Novo</button>
      </div>
      {sobram.length > 0 && (
        <Select
          value={sobram.some((p) => p.id === valor) ? valor : ''}
          onChange={(e) => onEscolher(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">Outro parceiro</option>
          {sobram.map((p) => (
            <option key={p.id} value={p.id}>{p.nome}{p.faixa ? ` (${p.faixa})` : ''}</option>
          ))}
        </Select>
      )}
    </div>
  );
}
