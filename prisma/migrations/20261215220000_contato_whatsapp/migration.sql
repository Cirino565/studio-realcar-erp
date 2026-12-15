-- Contatos organicos do WhatsApp para confirmar (e lista de numeros ignorados).
CREATE TABLE IF NOT EXISTS "ContatoWhatsapp" (
    "id" SERIAL NOT NULL,
    "chave" TEXT NOT NULL,
    "telefone" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDENTE',
    "mensagens" INTEGER NOT NULL DEFAULT 1,
    "primeiraMensagemEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimaMensagemEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leadId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ContatoWhatsapp_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ContatoWhatsapp_chave_key" ON "ContatoWhatsapp"("chave");
CREATE INDEX IF NOT EXISTS "ContatoWhatsapp_status_idx" ON "ContatoWhatsapp"("status");
