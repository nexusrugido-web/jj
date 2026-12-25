/* E-mails de conta (Supabase Auth) em português, com a cara do app.
   node scripts/emails-supabase.mjs previa <pasta>   grava os .html para olhar
   node scripts/emails-supabase.mjs publicar         envia ao Supabase e confere */
import { readFileSync, writeFileSync } from 'node:fs';

const APP = 'https://app.nexusrugido.com';
const FONTE = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const botao = (texto) => `
<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td align="center" bgcolor="#F0A830" style="border-radius:12px">
<a href="{{ .ConfirmationURL }}" style="display:block;padding:16px 24px;${FONTE};font-size:16px;font-weight:700;color:#0B0C0E;text-decoration:none">${texto}</a>
</td></tr></table>
<p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#8b938f">O botão não abriu? <a href="{{ .ConfirmationURL }}" style="color:#F0A830">Toque aqui</a>.</p>`;

const codigo = `
<p style="margin:0;padding:18px;background:#0B0C0E;border-radius:12px;text-align:center;font-family:Consolas,Menlo,monospace;font-size:30px;font-weight:700;letter-spacing:6px;color:#F0A830">{{ .Token }}</p>`;

const pagina = ({ previa, titulo, texto, acao, rodape }) => `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${titulo}</title></head>
<body style="margin:0;padding:0;background:#0B0C0E" bgcolor="#0B0C0E">
<div style="display:none;max-height:0;overflow:hidden">${previa}</div>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" bgcolor="#0B0C0E"><tr><td align="center" style="padding:36px 16px">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:480px;${FONTE}">
<tr><td align="center" style="padding-bottom:24px">
<img src="${APP}/icon-192.png" width="84" height="84" alt="" style="display:block;border:0;border-radius:20px">
<p style="margin:14px 0 0;font-size:20px;font-weight:800;color:#e8e6e1">Neuro <span style="color:#F0A830">Jitsu</span></p>
</td></tr>
<tr><td height="4" style="padding:0;font-size:0;line-height:0"><table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td width="50%" height="4" bgcolor="#2F6BFF" style="border-radius:4px 0 0 0;font-size:0;line-height:0">&nbsp;</td><td width="50%" height="4" bgcolor="#E5262B" style="border-radius:0 4px 0 0;font-size:0;line-height:0">&nbsp;</td></tr></table></td></tr>
<tr><td bgcolor="#16181B" style="padding:32px 28px;border-radius:0 0 16px 16px">
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;color:#ffffff">${titulo}</h1>
<p style="margin:0 0 26px;font-size:16px;line-height:1.6;color:#c9cbc7">${texto}</p>${acao}
</td></tr>
<tr><td align="center" style="padding:24px 12px 0;font-size:12px;line-height:1.7;color:#8b938f">${rodape}<br><a href="${APP}" style="color:#8b938f">app.nexusrugido.com</a></td></tr>
</table></td></tr></table></body></html>`;

const MESMO = 'Abra no mesmo aparelho e navegador em que você fez o pedido.';
const EMAILS = {
  confirmation: ['Confirme seu e-mail no Neuro Jitsu', {
    previa: 'Falta só um toque para começar.', titulo: 'Falta só um toque',
    texto: `Confirme seu e-mail para ativar a conta e registrar seu primeiro treino. ${MESMO}`,
    acao: botao('Confirmar meu e-mail'), rodape: 'O link vale por 1 hora. Não criou essa conta? Ignore este e-mail.',
  }],
  recovery: ['Crie uma senha nova no Neuro Jitsu', {
    previa: 'Use o link para escolher outra senha.', titulo: 'Vamos trocar sua senha',
    texto: `Recebemos um pedido para trocar a senha da sua conta. ${MESMO}`,
    acao: botao('Criar senha nova'), rodape: 'O link vale por 1 hora. Não foi você? Ignore: sua senha continua a mesma.',
  }],
  email_change: ['Confirme seu e-mail novo no Neuro Jitsu', {
    previa: 'Confirme a troca de e-mail da sua conta.', titulo: 'Confirme a troca de e-mail',
    texto: 'Sua conta vai passar a usar {{ .NewEmail }}. A troca só vale depois de confirmada.',
    acao: botao('Confirmar a troca'), rodape: 'O link vale por 1 hora. Não foi você? Não confirme e troque sua senha no app.',
  }],
  magic_link: ['Seu link para entrar no Neuro Jitsu', {
    previa: 'Entre sem digitar a senha.', titulo: 'Entre com um toque',
    texto: `Use o botão para entrar na sua conta. ${MESMO}`,
    acao: botao('Entrar no Neuro Jitsu'), rodape: 'O link vale por 1 hora e só funciona uma vez. Não foi você? Ignore este e-mail.',
  }],
  invite: ['Você foi convidado para o Neuro Jitsu', {
    previa: 'Seu convite chegou.', titulo: 'Seu convite chegou',
    texto: 'Você foi convidado para treinar com o Neuro Jitsu. Aceite para criar sua conta.',
    acao: botao('Aceitar convite'), rodape: 'O link vale por 1 hora. Não esperava este convite? Ignore este e-mail.',
  }],
  reauthentication: ['Seu código do Neuro Jitsu', {
    previa: 'Digite o código no app.', titulo: 'Seu código de verificação',
    texto: 'Digite este código no app para confirmar que é você.',
    acao: codigo, rodape: 'O código vale por 1 hora. Não passe para ninguém. Não foi você? Troque sua senha no app.',
  }],
};

const corpo = {};
for (const [tipo, [assunto, partes]] of Object.entries(EMAILS)) {
  corpo[`mailer_subjects_${tipo}`] = assunto;
  corpo[`mailer_templates_${tipo}_content`] = pagina(partes);
}

const [modo, pasta] = process.argv.slice(2);
if (modo === 'previa' && pasta) {
  for (const tipo of Object.keys(EMAILS)) writeFileSync(`${pasta}/${tipo}.html`, corpo[`mailer_templates_${tipo}_content`]);
} else if (modo === 'publicar') {
  const token = readFileSync('.env.local', 'utf8').match(/^SUPABASE_ACCESS_TOKEN=(.+)$/m)[1].trim();
  const r = await fetch('https://api.supabase.com/v1/projects/ddtdnufgafwotgdchedr/config/auth', {
    method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  });
  const salvo = await r.json();
  const errados = Object.keys(corpo).filter((k) => salvo[k] !== corpo[k]);
  if (!r.ok || errados.length) { console.error('Falhou', r.status, salvo.message || errados); process.exit(1); }
  console.log(`${Object.keys(EMAILS).length} e-mails publicados`);
} else { console.error('Use: previa <pasta> ou publicar'); process.exit(1); }
