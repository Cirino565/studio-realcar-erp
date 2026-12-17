-- Horarios padrao que a atendente virtual oferece (so os que estao livres).
ALTER TABLE "ConfiguracaoClinica" ADD COLUMN IF NOT EXISTS "atendimentoIaHorarios" TEXT DEFAULT '09:00,11:00,14:00,16:00,18:00';
UPDATE "ConfiguracaoClinica" SET "atendimentoIaHorarios" = '09:00,11:00,14:00,16:00,18:00' WHERE "atendimentoIaHorarios" IS NULL;

-- Limpeza de pele: o certo e repetir a cada 45 a 60 dias.
UPDATE "ConfiguracaoClinica"
SET "atendimentoIaInstrucoes" = REPLACE("atendimentoIaInstrucoes", 'Ideal repetir a cada 30 a 45 dias.', 'Ideal repetir a cada 45 a 60 dias.')
WHERE "atendimentoIaInstrucoes" LIKE '%Ideal repetir a cada 30 a 45 dias.%';
