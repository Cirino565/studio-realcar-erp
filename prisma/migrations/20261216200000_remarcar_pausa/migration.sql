-- Para remarcar: "Chamar em" (data), "Ela vai chamar" e quando saiu a mensagem automatica.
ALTER TABLE "Agendamento" ADD COLUMN IF NOT EXISTS "remarcarChamarEm" TIMESTAMP(3);
ALTER TABLE "Agendamento" ADD COLUMN IF NOT EXISTS "remarcarElaChama" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Agendamento" ADD COLUMN IF NOT EXISTS "remarcarMensagemEm" TIMESTAMP(3);
