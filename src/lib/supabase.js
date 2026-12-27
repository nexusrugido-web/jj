import { createClient } from '@supabase/supabase-js';
import { buscarSupabase } from './rede';

const URL = import.meta.env.VITE_SUPABASE_URL || '';
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

/* a volta do Google traz o token no #: sai do endereço já aqui, antes
   de o monitoramento carregar e anotar a URL */
const tokenDoGoogle = typeof location === 'undefined' ? null
  : new URLSearchParams(location.hash.slice(1)).get('id_token');
if (tokenDoGoogle) history.replaceState(null, '', location.pathname + location.search);

export const supabaseConfigurado = !!(URL && ANON);

export const supabase = supabaseConfigurado
  ? createClient(URL, ANON, {
      global: { fetch: buscarSupabase },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null;

/* ---------- auth ---------- */
/* Um formulário só: entra em quem já tem conta e cria a de quem não tem.
   Devolve { session }; sem sessão, foi e-mail de confirmação. */
export async function entrarOuCriar(email, senha, auth = supabase.auth) {
  const entrou = await auth.signInWithPassword({ email, password: senha });
  if (!entrou.error) return entrou.data;
  if (!/Invalid login credentials|Email not confirmed/i.test(entrou.error.message)) throw entrou.error;
  const { data, error } = await auth.signUp({
    email, password: senha, options: { emailRedirectTo: `${globalThis.location?.origin}/` },
  });
  if (error) throw error;
  /* e-mail que já tem conta volta sem erro e sem identidade, pra
     não revelar quem é cliente: aqui, a senha é que está errada */
  if (data.user?.identities?.length === 0) throw new Error('User already registered');
  return data;
}

/* O Google mostra pra pessoa o endereço que recebe a volta. Pelo
   signInWithOAuth seria o do Supabase; indo direto, é o do app.
   `${location.origin}/` tem que estar nas URIs de redirecionamento
   autorizadas do Google Cloud. */
const CLIENTE_GOOGLE = '611525807579-6v9hcpjg1u0kjgnc53i1m7sik2hropks.apps.googleusercontent.com';

export async function entrarComGoogle() {
  const nonce = crypto.randomUUID();
  localStorage.setItem('google_nonce', nonce);
  const resumo = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: CLIENTE_GOOGLE,
    redirect_uri: `${location.origin}/`,
    response_type: 'id_token',
    scope: 'openid email profile',
    prompt: 'select_account',
    nonce: [...new Uint8Array(resumo)].map((b) => b.toString(16).padStart(2, '0')).join(''),
  })}`);
}

/* na abertura do app: troca o token do Google pela sessão. O nonce
   garante que o pedido saiu deste aparelho. */
export async function voltaDoGoogle() {
  if (!tokenDoGoogle) return;
  const nonce = localStorage.getItem('google_nonce');
  localStorage.removeItem('google_nonce');
  if (!nonce) throw new Error('login do Google sem pedido neste aparelho');
  const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: tokenDoGoogle, nonce });
  if (error) throw error;
}

export async function recuperarSenha(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${location.origin}/?recuperar=1`,
  });
  if (error) throw error;
}

export async function trocarSenha(nova) {
  const { error } = await supabase.auth.updateUser({ password: nova });
  if (error) throw error;
}

export async function sair() {
  /* 8 s: o botão não fica esperando um servidor mudo */
  const { error } = await Promise.race([
    supabase.auth.signOut(),
    new Promise((r) => setTimeout(() => r({ error: true }), 8000)),
  ]);
  /* sem internet o Supabase devolve erro e mantém a conta aberta: tira daqui
     do mesmo jeito, e a página recarrega em seguida */
  if (error) await supabase.auth.storage.removeItem(supabase.auth.storageKey);
}

export async function sessaoAtual() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session || null;
}




/* ============================================================
   APAGAR A CONTA

   Primeiro os arquivos (vídeos e foto), porque o Storage não deixa
   apagar arquivo por SQL. Depois a função do servidor apaga o
   usuário, e o banco leva junto, em cascata, tudo ligado a ele
   (supabase/conta.sql). Se o servidor falhar, quem chamou não
   limpa o aparelho: nada some pela metade.
   ============================================================ */
export async function apagarMinhaConta() {
  const sess = await sessaoAtual();
  if (!sess) throw new Error('Entre na sua conta pra apagar.');
  const uid = sess.user.id;

  /* falhou com os arquivos: para aqui. Seguindo, a conta sumia e o vídeo e a
     foto ficavam no servidor sem ninguém que pudesse apagar */
  const certo = async (pedido) => { const r = await pedido; if (r.error) throw r.error; return r.data; };
  const midias = await certo(supabase.from('midias').select('caminho').eq('user_id', uid));
  const caminhos = midias.map((m) => m.caminho).filter(Boolean);
  if (caminhos.length) await certo(supabase.storage.from('tatame').remove(caminhos));
  await certo(supabase.storage.from('avatares').remove([`${uid}/foto.jpg`]));

  const { error } = await supabase.rpc('apagar_minha_conta');
  if (error) throw error;
  await supabase.auth.signOut().catch(() => {});
}

/* mensagens de erro em português */
export function traduzErro(e) {
  const m = String(e?.message || e || '');
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail antes de entrar (olhe a caixa de entrada).';
  if (/User already registered/i.test(m)) return 'Esse e-mail já tem conta e a senha não confere. Se você entrou com o Google antes, use o botão do Google.';
  if (/Password should be at least/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/Auth session missing|session_not_found|otp_expired|link is invalid or has expired/i.test(m)) return 'Esse link expirou ou já foi usado. Peça um novo em "Esqueci a senha".';
  if (/should be different from the old password/i.test(m)) return 'A senha nova precisa ser diferente da antiga.';
  if (/invalid format|validate email address/i.test(m)) return 'Esse e-mail não parece válido. Confere se digitou certo.';
  if (/security purposes/i.test(m)) return 'Espera alguns segundos antes de pedir de novo.';
  if (/rate limit|too many/i.test(m)) return 'Muitas tentativas. Espera um pouco e tenta de novo.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem conexão com o servidor. Seus dados continuam salvos no aparelho.';
  if (/exceeded the maximum allowed size/i.test(m)) return 'Arquivo grande demais para o plano atual do Supabase.';
  return m || 'Deu ruim aqui. Tenta de novo.';
}
