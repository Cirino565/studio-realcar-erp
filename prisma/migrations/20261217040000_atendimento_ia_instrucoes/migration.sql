-- Instrucoes iniciais da atendente virtual (so se ainda estiverem vazias; a
-- equipe muda em Configuracoes > Mensagens).
UPDATE "ConfiguracaoClinica" SET "atendimentoIaInstrucoes" = 'A avaliação com a Dra. Vivian é gratuita.
Endereço: Edifício Metropolitan, Estr. São Francisco, 2008, 10º andar, sala 07 - Jardim Henriqueta, Taboão da Serra (ao lado do shopping, em frente ao mercado Porto Seguro). Pedimos chegar 15 minutos antes para o cadastro na recepção do prédio.
Sinal para reservar: criolipólise, botox e preenchimento têm sinal de R$ 100 (ocupam mais tempo de agenda); os outros, o sinal padrão. O sinal é pago por Pix e abatido do valor final.
Cancelar ou remarcar: avisar com pelo menos 12 horas de antecedência para não perder o sinal. Falta ou atraso que impeça o atendimento: o sinal não volta.
Tolerância de atraso: 15 minutos.
Confirmamos todo horário um dia antes por mensagem.
Limpeza de pele: só fazemos a profunda (com vapor de ozônio, entre outras etapas), no rosto; atendemos homens e mulheres. Ideal repetir a cada 30 a 45 dias.
Depilação a laser: só para mulheres. Se a cliente perguntar se o tipo de pele dela pode fazer, passe para a equipe.
Despigmentação de sobrancelha a laser: geralmente 3 sessões.
Criolipólise: o resultado aparece com o tempo (cerca de 2 meses).
Aceitamos Pix e cartão de crédito.'
WHERE "atendimentoIaInstrucoes" IS NULL OR "atendimentoIaInstrucoes" = '';
