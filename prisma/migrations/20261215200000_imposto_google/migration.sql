-- Ajuste/impostos do Google Ads sobre o gasto (vale a partir de 01/01/2027).
ALTER TABLE "ConfiguracaoClinica" ADD COLUMN IF NOT EXISTS "googleImpostoPercentual" DOUBLE PRECISION NOT NULL DEFAULT 2.9;
