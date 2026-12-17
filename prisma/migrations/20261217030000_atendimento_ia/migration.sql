-- Atendente virtual (IA) do WhatsApp: liga/desliga e instrucoes extras.
ALTER TABLE "ConfiguracaoClinica" ADD COLUMN IF NOT EXISTS "atendimentoIaAtivo" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "ConfiguracaoClinica" ADD COLUMN IF NOT EXISTS "atendimentoIaInstrucoes" TEXT;

-- Uma linha por conversa (pausa quando a equipe entra, contagem do dia).
CREATE TABLE IF NOT EXISTS "AtendimentoIaConversa" (
  "chave" TEXT NOT NULL,
  "numeroEnvio" TEXT NOT NULL,
  "nomePerfil" TEXT,
  "pausadaAte" TIMESTAMP(3),
  "apresentouEm" TIMESTAMP(3),
  "diaRespostas" TEXT,
  "respostasNoDia" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AtendimentoIaConversa_pkey" PRIMARY KEY ("chave")
);

-- Mensagens da conversa (cliente, IA e equipe) para a IA lembrar o assunto.
CREATE TABLE IF NOT EXISTS "AtendimentoIaMensagem" (
  "id" SERIAL NOT NULL,
  "chave" TEXT NOT NULL,
  "autor" TEXT NOT NULL,
  "texto" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AtendimentoIaMensagem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AtendimentoIaMensagem_chave_createdAt_idx" ON "AtendimentoIaMensagem"("chave", "createdAt");
CREATE INDEX IF NOT EXISTS "AtendimentoIaMensagem_createdAt_idx" ON "AtendimentoIaMensagem"("createdAt");
