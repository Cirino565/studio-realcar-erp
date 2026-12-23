-- Alerta de anuncio dando prejuizo: limite por cliente de cada campanha e
-- WhatsApp do dono para o resumo de segunda.
ALTER TABLE "CampanhaMarketing" ADD COLUMN IF NOT EXISTS "limiteAnuncioPorCliente" DOUBLE PRECISION;
ALTER TABLE "ConfiguracaoClinica" ADD COLUMN IF NOT EXISTS "whatsappDonoAlertas" TEXT;
