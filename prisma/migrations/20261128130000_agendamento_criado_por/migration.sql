-- Quem marcou o agendamento (nome do usuario). Os antigos ficam vazios.
ALTER TABLE "Agendamento" ADD COLUMN IF NOT EXISTS "criadoPor" TEXT;
