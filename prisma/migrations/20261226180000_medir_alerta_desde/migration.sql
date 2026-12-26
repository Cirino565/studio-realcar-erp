-- "Medir a partir de" de cada campanha (alerta de anuncio e resumo de segunda).
ALTER TABLE "CampanhaMarketing" ADD COLUMN IF NOT EXISTS "medirAlertaDesde" TEXT;
