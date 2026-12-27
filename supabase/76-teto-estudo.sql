-- O teto de pontos de estudo por semana cai de 250 para 60 (27/12/2026).
-- Motivo: subir de divisao pede 80 pontos na Academia, e so estudando dava pra passar disso.
-- O app le este mesmo numero (src/lib/ajustes.js). Ponto ja dado nao muda.
-- Voltar atras: trocar 60 por 250.
update public.ajuste set valor = 60, atualizado = now() where id = 'teto_estudo_semana'
returning id, valor;
