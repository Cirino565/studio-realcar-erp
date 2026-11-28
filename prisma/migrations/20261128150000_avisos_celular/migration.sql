-- Avisos no celular (notificacao do sistema): chaves do servidor e os
-- aparelhos que ativaram os avisos.
CREATE TABLE IF NOT EXISTS "PushChave" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "publica" TEXT NOT NULL,
    "privada" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PushChave_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PushInscricao" (
    "id" SERIAL NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "usuarioEmail" TEXT,
    "usuarioNome" TEXT,
    "aparelho" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PushInscricao_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PushInscricao_endpoint_key" ON "PushInscricao"("endpoint");
