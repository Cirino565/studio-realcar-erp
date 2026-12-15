-- Valor previsto do lead preenchido sozinho pelo preco do interesse.
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "valorPrevistoAutomatico" BOOLEAN NOT NULL DEFAULT false;
