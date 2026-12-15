-- Prazo separado so para medir quem voltou (Painel do Dono).
ALTER TABLE "ProcedimentoServico" ADD COLUMN IF NOT EXISTS "prazoConsiderarRetornoDias" INTEGER;

-- Limpeza de pele: chamar aos 60 dias e medir retorno em 90 dias
-- (so onde ainda esta com o prazo antigo de 45 dias).
UPDATE "ProcedimentoServico"
SET "intervaloRetornoDias" = 60, "prazoConsiderarRetornoDias" = 90
WHERE lower("nome") LIKE 'limpeza de pele%' AND "intervaloRetornoDias" = 45;
