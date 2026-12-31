-- The office answers a customer on the page "WhatsApp chats". Additive only.
ALTER TABLE "WaContact" ADD COLUMN "officeUntil" TIMESTAMP(3);
ALTER TABLE "WaChatMessage"
    ADD COLUMN "by" TEXT,
    ADD COLUMN "state" TEXT,
    ADD COLUMN "mediaId" TEXT;
