import { Logger } from "@nestjs/common";
import { DEFAULT_ATTENDANCE_SETTINGS } from "@sampada/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FrontDoorService } from "./front-door.service.js";
import { detectDeedIntent, normDigits } from "./intake-rules.js";
const P = "919000005648";
function front() {
  const contacts = new Map<string, any>();
  const prisma: any = {
    waContact: {
      findUnique: async ({ where }: any) => contacts.get(where.phone) ?? null,
      upsert: async ({ where, create, update }: any) => {
        const c = contacts.get(where.phone);
        contacts.set(where.phone, c ? { ...c, ...update } : { gibberishStreak: 0, ...create });
      },
      update: async ({ where, data }: any) => contacts.set(where.phone, { ...(contacts.get(where.phone) ?? {}), ...data }),
      updateMany: async ({ where, data }: any) => {
        if (contacts.has(where.phone)) contacts.set(where.phone, { ...contacts.get(where.phone), ...data });
        return { count: 1 };
      },
    },
    draftIntake: { findMany: async () => [] },
    waOfficeFeeConfig: { findUnique: async () => null },
  };
  const outbox = { alertOwners: vi.fn(async () => 1), post: async () => ({ ok: false }) };
  const settings = { ...DEFAULT_ATTENDANCE_SETTINGS, startTime: "10:30", endTime: "19:00", weeklyOff: [0] };
  const f = new FrontDoorService(prisma, outbox as any, {} as any, { lookup: async () => null } as any, { create: async () => ({ number: 7 }) } as any, { reply: async () => null } as any, { settings: async () => settings, holidays: async () => [] } as any);
  // The real "deed words" reply of a number with no draft going on.
  const deedWords = (t: string) => async () => {
    const v = normDigits(t.trim());
    return /ड्राफ्ट|draft|रजिस्ट्री|registry/i.test(v) || detectDeedIntent(v) ? ["DRAFT-HOWTO"] : null;
  };
  return { f, contacts, outbox, say: (t: string) => f.handle(P, t, deedWords(t)) };
}


beforeEach(() => {
  vi.stubEnv("WA_TAP_CHOICES", "off");
  vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
  for (const l of ["log", "warn"] as const) vi.spyOn(Logger.prototype, l).mockImplementation(() => undefined);
});
async function talk(...msgs: string[]) {
  const w = front();
  let r: any;
  for (const m of msgs) r = await w.say(m);
  return { route: r.route as string, text: (r.replies as string[]).join("\n"), state: w.contacts.get(P)?.state ?? null };
}
const MENU = "कृपया नंबर लिखें";

describe("whole conversations (the 06-12 phone tests and around them)", () => {
  it.each(["Hy", "hy", "Hii", "hlw", "Hello ji", "hi sir", "namaste ji", "good morning sir"])("'%s' is a greeting → menu", async (g) => {
    expect((await talk(g)).text).toContain(MENU);
  });

  it.each(["Hy", "Hii", "thanks", "2"])("place not found, then '%s' → a normal reply, never 'राशि समझ नहीं आई'", async (m) => {
    const r = await talk("2", "1", "xyz colony", m);
    expect(r.text).not.toContain("राशि समझ नहीं आई");
  });

  it("place not found, then an amount → the rough estimate; then a place → searched again", async () => {
    expect((await talk("2", "1", "xyz colony", "50 lakh")).text).toContain("मोटा अनुमान");
    expect((await talk("2", "1", "xyz colony", "ganga vihar ward 60")).text).toContain("गंगा विहार");
  });

  it("'Hy' in the middle of the questions → menu", async () => {
    expect((await talk("2", "1", "murar ward 26", "Hy")).text).toContain(MENU);
    expect((await talk("2", "1", "murar ward 26", "1", "1", "1000 sqft", "1", "5", "Hy")).text).toContain(MENU);
  });

  it("'पता नहीं' at the ward question lists rows (not the office address)", async () => {
    const r = await talk("2", "1", "thatipur", "पता नहीं");
    expect(r.route).toBe("cost");
    expect(r.text).toContain("ये पंक्तियाँ मिलीं");
  });

  it("'pata nahi' at corner / boundary = नहीं, said so; 'abhi tay nahi hua' at the amount = on the guideline", async () => {
    expect((await talk("2", "1", "murar ward 26", "1", "1", "1000 sqft", "pata nahi")).text).toContain("कॉर्नर नहीं माना");
    expect((await talk("2", "1", "murar ward 26", "1", "1", "1000 sqft", "2", "pata nahi")).text).toContain("बाउंड्री वॉल नहीं मानी");
    expect((await talk("2", "1", "murar ward 26", "1", "1", "1000 sqft", "2", "2", "abhi tay nahi hua")).text).toContain("गाइडलाइन मूल्य: ₹16,72,254");
  });

  it("district alone → the colony in that district (Gwalior too)", async () => {
    expect((await talk("2", "1", "Gwalior")).text).toContain("ग्वालियर ज़िले में संपत्ति किस कॉलोनी");
    expect((await talk("2", "1", "morena", "urhana")).text).toContain("उरहाना");
  });

  it("a ward number typed at the row list → that ward's row", async () => {
    expect((await talk("2", "1", "ganga vihar", "60")).text).toContain("क्र. 845");
  });

  it("'2 bigha' → पक्का / कच्चा asked as 1 / 2, then on", async () => {
    const r = await talk("2", "1", "dongarpur", "1", "6", "2 bigha");
    expect(r.text).toContain("1. पक्का बीघा");
    expect((await talk("2", "1", "dongarpur", "1", "6", "2 bigha", "1")).text).toContain("डायवर्सन");
  });

  it("an amount with registry and a place in one message → the cost questions, not the draft reply", async () => {
    const r = await talk("registry 40 lakh ki hai murar ward 26 1000 sqft plot");
    expect(r.route).toBe("cost");
    expect(r.text).toContain("क्र. 349 — मुरार (वार्ड 26)");
  });

  it("the full screenshot flow: Hi → 2 → 1 → place → row → plot → area → corner → wall → amount → answer → thanks", async () => {
    const msgs = ["Hi", "2", "1", "Gwalior m ward 26 murar m 1000 sqft ka plot", "1", "2", "2", "25 lakh"];
    const r = await talk(...msgs);
    expect(r.text).toContain("गाइडलाइन मूल्य: ₹16,72,254");
    expect(r.text).toContain("रजिस्ट्री राशि: ₹25,00,000");
    expect((await talk(...msgs, "thanks")).route).toBe("thanks");
  });
});
