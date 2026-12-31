-- Customers of the calculator app for the service providers of their district, and stars for them. Additive only.
CREATE TABLE "AppProvider" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "account" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "firm" TEXT,
    "role" TEXT NOT NULL,
    "licence" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAIT',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "starSum" INTEGER NOT NULL DEFAULT 0,
    "starCount" INTEGER NOT NULL DEFAULT 0,
    "starsFrom" TIMESTAMP(3),
    "lowAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AppProvider_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AppProvider_organizationId_number_key" ON "AppProvider"("organizationId", "number");
CREATE UNIQUE INDEX "AppProvider_organizationId_account_key" ON "AppProvider"("organizationId", "account");
CREATE INDEX "AppProvider_organizationId_district_status_idx" ON "AppProvider"("organizationId", "district", "status");
CREATE INDEX "AppProvider_phone_idx" ON "AppProvider"("phone");

CREATE TABLE "AppLead" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT,
    "district" TEXT NOT NULL,
    "wish" TEXT NOT NULL,
    "wishDay" TEXT NOT NULL,
    "what" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "cost" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "told" INTEGER NOT NULL DEFAULT 0,
    "toldAt" TIMESTAMP(3),
    "secondAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AppLead_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AppLead_organizationId_district_status_idx" ON "AppLead"("organizationId", "district", "status");
CREATE INDEX "AppLead_organizationId_account_idx" ON "AppLead"("organizationId", "account");
CREATE INDEX "AppLead_status_createdAt_idx" ON "AppLead"("status", "createdAt");

CREATE TABLE "AppLeadTake" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "seat" INTEGER NOT NULL,
    "stars" INTEGER,
    "starsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AppLeadTake_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AppLeadTake_leadId_seat_key" ON "AppLeadTake"("leadId", "seat");
CREATE UNIQUE INDEX "AppLeadTake_leadId_providerId_key" ON "AppLeadTake"("leadId", "providerId");
CREATE INDEX "AppLeadTake_providerId_createdAt_idx" ON "AppLeadTake"("providerId", "createdAt");
