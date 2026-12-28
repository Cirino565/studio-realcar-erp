-- Atendente virtual: oferecer (ou nao) horario para o mesmo dia.
ALTER TABLE "ConfiguracaoClinica" ADD COLUMN IF NOT EXISTS "atendimentoIaOfereceHoje" BOOLEAN NOT NULL DEFAULT true;
