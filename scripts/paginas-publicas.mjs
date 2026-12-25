/* PÁGINAS PÚBLICAS: /sobre, /privacidade e /termos em HTML puro, sem login e
   sem JavaScript. O Google exige isso para mostrar o nome do app na tela de
   login. Os documentos saem do Legal.jsx, o mesmo que o app mostra.
   Roda no fim do npm run build. */
import { writeFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { Termos, Privacidade } = await vite.ssrLoadModule('/src/pages/Legal.jsx');
await vite.close();

const pagina = (titulo, descricao, corpo) => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${titulo}</title><meta name="description" content="${descricao}"><link rel="icon" href="/icon-192.png">
<style>
body{margin:0;background:#0B0C0E;color:#c9cbc7;font:16px/1.65 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
header,main,footer{max-width:720px;margin:0 auto;padding:24px 20px}
header{display:flex;align-items:center;gap:12px}header a{display:flex;align-items:center;gap:12px;color:#fff;font-size:20px;font-weight:800;text-decoration:none}
header img{border-radius:12px}h1{color:#fff;font-size:32px;line-height:1.2;margin:0 0 16px}h2{color:#fff;font-size:20px;margin:32px 0 8px}
a{color:#F0A830}.entrar{display:inline-block;margin:16px 0;padding:14px 24px;border-radius:12px;background:#F0A830;color:#0B0C0E;font-weight:700;text-decoration:none}
footer{border-top:1px solid #26292d;font-size:14px}footer a{margin-right:18px}
</style></head><body>
<header><a href="/sobre"><img src="/icon-192.png" width="44" height="44" alt="">Neuro Jitsu</a></header>
<main>${corpo}</main>
<footer><a href="/sobre">Sobre</a><a href="/privacidade">Política de privacidade</a><a href="/termos">Termos de uso</a></footer>
</body></html>`;

const sobre = `<h1>Neuro Jitsu</h1>
<p>O Neuro Jitsu é um caderno de treino de jiu-jitsu. Você registra o que aconteceu no tatame e o app organiza isso em números, gráficos e sugestões de estudo.</p>
<a class="entrar" href="/">Abrir o Neuro Jitsu</a>
<h2>O que dá pra fazer</h2>
<ul><li>Registrar treinos, rolas e campeonatos.</li><li>Ver quais técnicas funcionam no rola e quais precisam de treino.</li>
<li>Montar planos de ataque e acompanhar metas.</li><li>Achar aulas em vídeo sobre o que você precisa estudar.</li></ul>
<h2>Entrar com o Google</h2>
<p>A conta é opcional e serve pra sincronizar os seus treinos entre aparelhos. Se você entrar com o Google, o Neuro Jitsu recebe só o seu nome, o seu e-mail e a sua foto de perfil, e usa isso apenas pra criar e identificar a sua conta. O app não acessa o seu Gmail, os seus contatos nem os seus arquivos.</p>
<p>Leia a <a href="/privacidade">política de privacidade</a> e os <a href="/termos">termos de uso</a>.</p>
<h2>Contato</h2><p><a href="mailto:batistavisuais@gmail.com">batistavisuais@gmail.com</a></p>`;

const doc = (C) => renderToStaticMarkup(createElement(C));
writeFileSync('dist/sobre.html', pagina('Neuro Jitsu: caderno de treino de jiu-jitsu', 'Registre treinos e rolas de jiu-jitsu e veja a sua evolução.', sobre));
writeFileSync('dist/privacidade.html', pagina('Política de privacidade | Neuro Jitsu', 'Que dados o Neuro Jitsu guarda e como usa.', doc(Privacidade)));
writeFileSync('dist/termos.html', pagina('Termos de uso | Neuro Jitsu', 'Regras de uso do Neuro Jitsu.', doc(Termos)));
console.log('páginas públicas: sobre, privacidade, termos');
process.exit(0);
