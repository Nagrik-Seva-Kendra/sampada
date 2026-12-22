-- Colonies whose deeds have their own wording: plots without blocks, the colony's own buyer / payment
-- lines, who pays the registration expenses, the deed date; a project only the owner sees while testing.
-- Additive only: existing projects keep blocks, stay visible to staff and keep the office lines.
ALTER TABLE "ColonyProject" ADD COLUMN "hasBlocks" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "ColonyProject" ADD COLUMN "ownerOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ColonyProject" ADD COLUMN "wording" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "ColonySale" ADD COLUMN "expenseBy" TEXT;
ALTER TABLE "ColonySale" ADD COLUMN "deedDate" TEXT;
