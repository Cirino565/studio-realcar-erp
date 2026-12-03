-- Modelo "Reativacao de cliente" nao e mais usado: as clientes sumidas ficam
-- na pagina Retornos, com a mensagem montada pelo sistema. Sai da lista de
-- modelos (os registros de envio antigos continuam, so perdem o vinculo).
DELETE FROM "MensagemModelo" WHERE "chave" = 'reativacao_cliente';

-- Aniversario manual (Painel/Comunicacoes) com o mesmo presente do envio
-- automatico, no lugar do antigo desconto.
UPDATE "MensagemModelo"
SET "corpo" = 'Feliz aniversário, {primeiro_nome}! 🎉' || E'\n\n' ||
  'Hoje o dia é seu, e a equipe do {clinica} separou um presente para você: um Creme Hidratante Principia CH-01 (valor R$ 39), para manter a pele hidratada e com viço em casa.' || E'\n\n' ||
  'Ele é seu no próximo atendimento que você marcar nos próximos 30 dias. Quer que a gente já reserve um horário? 💛',
  "updatedAt" = (NOW() AT TIME ZONE 'UTC')
WHERE "chave" = 'aniversario';
