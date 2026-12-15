-- Impostos da Meta (PIS/Cofins + ISS) somados ao gasto da API no custo real.
ALTER TABLE "ConfiguracaoClinica" ADD COLUMN IF NOT EXISTS "metaImpostoPercentual" DOUBLE PRECISION NOT NULL DEFAULT 12.15;
ALTER TABLE "Lancamento" ADD COLUMN IF NOT EXISTS "impostoIncluido" DOUBLE PRECISION;
