-- Parcela de conta fixa adiada: guarda o vencimento normal daquele mes.
ALTER TABLE "Lancamento" ADD COLUMN IF NOT EXISTS "vencimentoOriginal" TIMESTAMP(3);
