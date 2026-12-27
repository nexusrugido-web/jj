import { supabase } from './supabase';

/* ============================================================
   NOVIDADES (LEADS)

   Quem aceitou tem uma linha no servidor (supabase/78-leads.sql).
   Sair apaga a linha, com o número junto.
   ============================================================ */

export const ETAPAS = [
  ['criou_conta', 'Criou conta'],
  ['treinou', 'Treinou'],
  ['viu_oferta', 'Viu a oferta'],
  ['comprou', 'Comprou'],
  ['parou', 'Parou'],
];

/* só os números, com o 55 na frente quando a pessoa não põe o país.
   '' é vazio, null é número que não serve */
export function limparWhatsapp(texto) {
  const t = String(texto || '').trim();
  if (!t) return '';
  let n = t.replace(/\D/g, '');
  if (!t.startsWith('+')) {
    n = n.replace(/^0+/, '');
    if (n.length === 10 || n.length === 11) n = `55${n}`;
  }
  return n.length >= 10 && n.length <= 15 ? n : null;
}

/* a linha da pessoa, ou null se ela não recebe */
export async function meuLead() {
  const { data, error } = await supabase.from('lead').select('whatsapp, aceitou_em').maybeSingle();
  if (error) throw error;
  return data;
}

/* whatsapp: null deixa o que já está guardado, '' apaga */
export async function guardarLead(quero, whatsapp = null) {
  const { error } = await supabase.rpc('guardar_lead', { p_quero: quero, p_whatsapp: whatsapp });
  if (error) throw error;
}
