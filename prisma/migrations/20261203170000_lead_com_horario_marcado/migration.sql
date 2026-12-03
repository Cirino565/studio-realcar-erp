-- Correcao de dados (uma vez so): lead em "Aguardando resposta" cuja cliente
-- ja tem horario futuro marcado (ex.: veio para avaliacao sem venda e ja saiu
-- com o procedimento agendado, com sinal). O lead passa para "Agendado",
-- ligado ao proximo horario, e o "retorno atrasado" some do funil.
-- Nao mexe em Convertido, Perdido nem em horario que ja e de outro lead.
WITH candidatos AS (
  SELECT DISTINCT ON (l."id") l."id" AS lead_id, a."id" AS ag_id, a."data" AS ag_data
  FROM "Lead" l
  JOIN "Agendamento" a ON a."clienteId" = l."clienteId"
  WHERE l."etapa" = 'Aguardando resposta'
    AND l."clienteId" IS NOT NULL
    AND a."data" > (NOW() AT TIME ZONE 'UTC')
    AND a."status" NOT IN ('Cancelado', 'Faltou', 'Atendido')
    AND a."naturezaAtendimento" <> 'RETORNO'
    AND NOT EXISTS (SELECT 1 FROM "Lead" o WHERE o."agendamentoId" = a."id")
  ORDER BY l."id", a."data" ASC, a."id" ASC
),
unicos AS (
  -- Dois leads da mesma cliente: o horario fica com o lead mais novo.
  SELECT DISTINCT ON (ag_id) lead_id, ag_id, ag_data
  FROM candidatos
  ORDER BY ag_id, lead_id DESC
),
atualizados AS (
  UPDATE "Lead" l
  SET "etapa" = 'Agendado',
      "agendamentoId" = u.ag_id,
      "proximoContatoEm" = NULL,
      "updatedAt" = (NOW() AT TIME ZONE 'UTC')
  FROM unicos u
  WHERE l."id" = u.lead_id
  RETURNING l."id", u.ag_data
)
INSERT INTO "LeadInteracao" ("leadId", "tipo", "descricao", "createdAt")
SELECT
  "id",
  'Reagendamento',
  'Correção automática: a cliente já tinha horário marcado para '
    || to_char((ag_data AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI')
    || '. Lead movido para Agendado.',
  (NOW() AT TIME ZONE 'UTC')
FROM atualizados;
