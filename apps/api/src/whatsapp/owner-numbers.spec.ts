import { afterEach, describe, expect, it, vi } from "vitest";
import { WaOutboxService } from "./wa-outbox.service.js";

const prismaWith = (mobiles: (string | null)[]) => ({
  membership: {
    findMany: vi.fn(async () => mobiles.map((mobile) => ({ user: { mobile } }))),
  },
});

describe("who gets request alerts", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses WA_ALERT_NUMBERS when it is set", async () => {
    vi.stubEnv("WA_ALERT_NUMBERS", "9111111111");
    const prisma = prismaWith(["9222222222"]);
    const svc = new WaOutboxService(prisma as any);
    expect(await svc.ownerNumbers("org-1")).toEqual(["919111111111"]);
    expect(prisma.membership.findMany).not.toHaveBeenCalled();
  });

  it("falls back to the office's active owner/admin mobiles when the env is empty", async () => {
    vi.stubEnv("WA_ALERT_NUMBERS", "");
    const prisma = prismaWith(["9222222222", null, "12", "9222222222"]);
    const svc = new WaOutboxService(prisma as any);
    expect(await svc.ownerNumbers("org-1")).toEqual(["919222222222"]);
    expect(prisma.membership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: "org-1", status: "ACTIVE", role: { in: ["OWNER", "ADMIN"] } } }),
    );
  });

  it("never throws: a failed lookup means no alert, not a broken submit", async () => {
    vi.stubEnv("WA_ALERT_NUMBERS", "");
    const prisma = { membership: { findMany: vi.fn(async () => { throw new Error("db down"); }) } };
    const svc = new WaOutboxService(prisma as any);
    expect(await svc.ownerNumbers("org-1")).toEqual([]);
  });
});
