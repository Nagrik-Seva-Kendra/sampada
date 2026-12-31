-- Who wrote to the bot, and what was said, for the office's page "WhatsApp chats". Additive only.
ALTER TABLE "WaContact"
    ADD COLUMN "name" TEXT,
    ADD COLUMN "lastText" TEXT,
    ADD COLUMN "lastKind" TEXT,
    ADD COLUMN "inboundCount" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "seenAt" TIMESTAMP(3);
CREATE INDEX "WaContact_lastInboundAt_idx" ON "WaContact"("lastInboundAt");

CREATE TABLE "WaChatMessage" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "out" BOOLEAN NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WaChatMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WaChatMessage_phone_createdAt_idx" ON "WaChatMessage"("phone", "createdAt");
CREATE INDEX "WaChatMessage_createdAt_idx" ON "WaChatMessage"("createdAt");
