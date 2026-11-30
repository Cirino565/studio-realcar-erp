-- WhatsApp automatico: tudo o que a plataforma (Telnyx) avisa ao CRM.
-- Guarda o aviso bruto (para conferir no primeiro teste) e o que foi feito.
CREATE TABLE IF NOT EXISTS "WhatsappEvento" (
    "id" SERIAL NOT NULL,
    "mensagemId" TEXT,
    "tipo" TEXT NOT NULL,
    "telefone" TEXT,
    "agendamentoId" INTEGER,
    "acao" TEXT,
    "bruto" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WhatsappEvento_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "WhatsappEvento_mensagemId_key" ON "WhatsappEvento"("mensagemId");
CREATE INDEX IF NOT EXISTS "WhatsappEvento_createdAt_idx" ON "WhatsappEvento"("createdAt");
