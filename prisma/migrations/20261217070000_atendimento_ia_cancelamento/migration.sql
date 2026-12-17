-- Cancelar ou remarcar sem perder o sinal: o certo e 1 dia de antecedencia.
UPDATE "ConfiguracaoClinica"
SET "atendimentoIaInstrucoes" = REPLACE("atendimentoIaInstrucoes", 'pelo menos 12 horas de antecedência', 'pelo menos 1 dia de antecedência')
WHERE "atendimentoIaInstrucoes" LIKE '%pelo menos 12 horas de antecedência%';
