-- Resposta pronta de cada procedimento para a atendente virtual (WhatsApp).
ALTER TABLE "ProcedimentoServico" ADD COLUMN IF NOT EXISTS "respostaIa" TEXT;

-- Modelo da limpeza de pele. {preço} = preco da tabela.
UPDATE "ProcedimentoServico" SET "respostaIa" = 'Que bom ter você por aqui! ✨

Nossa *Limpeza de Pele Profunda* é realizada pela Dra. Vivian, farmacêutica esteta especialista em estética, com um protocolo completo e cuidadoso para a sua pele:

• Higienização e esfoliação, preparando a pele
• Vapor de ozônio, que amolece os cravos e purifica
• Extração delicada de cravos e impurezas
• Alta frequência, que acalma e higieniza após a extração
• Máscara calmante, que reduz a vermelhidão
• Hidratação e proteção solar para finalizar

O resultado: poros limpos, oleosidade equilibrada e uma pele mais saudável, luminosa e uniforme.

⏱️ Duração: cerca de 1h30
💎 Investimento: {preço}

Qual dia e período (manhã ou tarde) ficam melhores para você? Vou verificar os horários disponíveis. 🤍'
WHERE "nome" ILIKE 'limpeza de pele%' AND "nome" NOT ILIKE '%pacote%' AND ("respostaIa" IS NULL OR "respostaIa" = '');
