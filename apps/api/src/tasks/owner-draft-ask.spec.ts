/** 07-12-2026 10:45 pm: the owner typed "Draft banna hai" and the bot made task #11 with no party. */
import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isBareDraftAsk, OwnerAssistantService } from "../whatsapp/owner-assistant.service.js";
import { istDate } from "./task-rules.js";

const OWNER = "919111111111";
const NOW = istDate(2026, 12, 7, 22, 45);

beforeEach(() => {
  vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
  vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function world() {
  const contacts = new Map<string, any>();
  const prisma: any = {
    waContact: {
      findUnique: vi.fn(async ({ where }: any) => contacts.get(where.phone) ?? null),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const c = contacts.get(where.phone);
        contacts.set(where.phone, c ? { ...c, ...update } : { ...create });
      }),
    },
    membership: { findMany: vi.fn(async () => []) },
  };
  const tasks = { openTasks: vi.fn(async () => []), setStatus: vi.fn(async () => ({})), create: vi.fn(async () => ({ number: 11 })) };
  const extractor = { extract: vi.fn(async () => ({ title: "ड्राफ्ट बनाना है", partyName: "रमेश शर्मा", partyPhone: null, workType: "other", place: null, dueAt: null, note: null, assigneeName: null })) };
  const owner = new OwnerAssistantService(prisma, tasks as any, {} as any, extractor as any, {} as any);
  return { tasks, extractor, say: (t: string) => owner.handle(OWNER, { type: "text", text: t }, NOW) };
}

describe("owner: a bare draft ask is not a task", () => {
  it.each(["Draft banna hai", "draft banana hai", "ड्राफ्ट बनाना है", "ड्राफ्ट बनवाना है", "Draft bana do", "deed banwani hai", "draft chahiye", "Draft banana hai?"])("%s → bare", (t) => {
    expect(isBareDraftAsk(t)).toBe(true);
  });
  it.each(["रमेश शर्मा का ड्राफ्ट सोमवार तक", "sharma ji ka draft banana hai", "draft AB12CD bhejo", "ड्राफ्ट 3 बदलो", "11 cancel kar do"])("%s → not bare", (t) => {
    expect(isBareDraftAsk(t)).toBe(false);
  });

  it("the 10:45 pm chat: 'Draft banna hai' → help, no task, nothing to confirm", async () => {
    const w = world();
    const r = (await w.say("Draft banna hai")).join("\n");
    expect(r).toContain("ग्राहक मोड");
    expect(r).toContain("काम नहीं बनाया");
    expect(w.extractor.extract).not.toHaveBeenCalled();
    expect(w.tasks.create).not.toHaveBeenCalled();
    // a following "Haan" has nothing waiting for it
    expect((await w.say("Haan")).join("\n")).toContain("अभी कोई काम पुष्टि के लिए नहीं है");
  });

  it("with a party named it is still a task", async () => {
    const w = world();
    const r = (await w.say("रमेश शर्मा का ड्राफ्ट सोमवार तक")).join("\n");
    expect(w.extractor.extract).toHaveBeenCalled();
    expect(r).not.toContain("ग्राहक मोड");
  });
});
