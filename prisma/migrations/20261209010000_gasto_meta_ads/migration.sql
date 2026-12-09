-- Gasto diario da Meta (Instagram/Facebook): buscado uma vez por dia e lancado
-- no Financeiro um por campanha por dia, a partir de 01/12/2026.
CREATE TABLE IF NOT EXISTS "GastoMetaDia" (
    "id" SERIAL NOT NULL,
    "metaCampanhaId" TEXT NOT NULL,
    "campanhaNome" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "custo" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GastoMetaDia_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GastoMetaDia_metaCampanhaId_data_key" ON "GastoMetaDia"("metaCampanhaId", "data");
CREATE INDEX IF NOT EXISTS "GastoMetaDia_data_idx" ON "GastoMetaDia"("data");

CREATE TABLE IF NOT EXISTS "SincronizacaoMeta" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "ultimaTentativa" TIMESTAMP(3),
    "ultimoSucesso" TIMESTAMP(3),
    "erroTipo" TEXT,
    "erro" TEXT,
    "tokenVenceEm" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SincronizacaoMeta_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "CampanhaMarketing" ADD COLUMN IF NOT EXISTS "metaCampanhaId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "CampanhaMarketing_metaCampanhaId_key" ON "CampanhaMarketing"("metaCampanhaId");
