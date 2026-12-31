-- Owner, 31-12-2026: the bot tells no amount for Advocate Fees; the customer asks the office by phone.
-- Amounts filled in on the office's page after this are told again.
UPDATE "WaOfficeFeeConfig"
SET "config" = '{"registrySlabs": [], "registryAbove": null, "gdaPatta": null, "otherDocs": null}', "updatedAt" = CURRENT_TIMESTAMP;
