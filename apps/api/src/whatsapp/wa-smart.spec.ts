import { Logger } from "@nestjs/common";
import { DEFAULT_ATTENDANCE_SETTINGS, DEFAULT_OFFICE_FEES } from "@sampada/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Debouncer } from "./debouncer.js";
import { DraftIntakeService, smartCanonical } from "./draft-intake.service.js";
import { DRAFT_HOWTO, FrontDoorService, GIBBERISH_NOTICE, SPAM_PER_MINUTE, STAFF_REPLY } from "./front-door.service.js";
import { mapIntent } from "./intent-classifier.service.js";
import { flatFeeText, isAbusive, isGibberish, isGreeting, MENU_TEXT, parseMenuChoice, redactForModel, registryCostText } from "./wa-smart.js";
import { WhatsappService } from "./whatsapp.service.js";

// These conversations check the exact reply text; tap menus (buttons / list) are tested in wa-choices.spec.ts.
beforeEach(() => {
  vi.stubEnv("WA_TAP_CHOICES", "off");
});

const PHONE = "919755725648";
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  for (const level of ["log", "warn", "error"] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(((m: unknown) => {
      logged.push(String(m));
    }) as never);
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("menu, greetings, gibberish, abuse", () => {
  it("menu is in Devanagari with the four options; numbers and words both work", () => {
    expect(MENU_TEXT).toContain("1. ड्राफ्ट बनवाएँ (रजिस्ट्री, दान, लीज, अनुबंध, नोटिस का जवाब)");
    expect(MENU_TEXT).toContain("2. रजिस्ट्री खर्च / गाइडलाइन (म.प्र. के सभी 52 ज़िले)");
    expect(MENU_TEXT).toContain("3. मेरा काम कहाँ पहुँचा (अनुरोध नंबर)");
    expect(MENU_TEXT).toContain("4. स्टाफ से बात");
    expect(parseMenuChoice("2")).toBe(2);
    expect(parseMenuChoice("३")).toBe(3);
    expect(parseMenuChoice("1.")).toBe(1);
    expect(parseMenuChoice("registry ka kharcha kitna lagega")).toBe(2);
    expect(parseMenuChoice("guideline batao")).toBe(2);
    expect(parseMenuChoice("mera kaam kahan pahuncha")).toBe(3);
    expect(parseMenuChoice("staff se baat karni hai")).toBe(4);
    expect(parseMenuChoice("hello")).toBeNull();
    expect(parseMenuChoice("15")).toBeNull();
    expect(isGreeting("HELLO")).toBe(true);
    expect(isGreeting("नमस्ते")).toBe(true);
  });

  it("gibberish: keyboard mash yes; real words, Hindi, numbers, short replies no", () => {
    for (const g of ["Jdjdhd", "Dbhdhd", "sdfsdf", "Jdjdhd Dbhdhd", "xkcd qwrt"]) expect(isGibberish(g)).toBe(true);
    for (const r of ["HELLO", "hi", "ok", "hmm", "haan", "registry", "bandhak banana hai", "नमस्ते", "123456", "Shyam", "Rahul"]) expect(isGibberish(r)).toBe(false);
  });

  it("abuse is whole words only", () => {
    expect(isAbusive("tu chutiya hai")).toBe(true);
    expect(isAbusive("हरामी")).toBe(true);
    expect(isAbusive("Bhopal mcdonalds")).toBe(false);
    expect(isAbusive("कुत्तेवाला मोहल्ला")).toBe(false);
  });

  it("nothing that looks like Aadhaar/PAN/phone/e-mail reaches the model", () => {
    const out = redactForModel("mera aadhaar 2345 6789 0124 pan ABCDE1234F mob 9876543210 mail a@b.com, plot 45");
    expect(out).toBe("mera aadhaar [NUMBER] pan [ID] mob [NUMBER] mail [EMAIL] plot 45");
  });
});

describe("cost estimate text", () => {
  it("no amount for Advocate Fees, the office's phone; an amount filled in is told by the slab of the higher value", () => {
    const line = "Advocate Fees: ऑफिस से पता चलेगी, फ़ोन 7898475648";
    for (const amount of [4_000_000, 9_000_000]) expect(registryCostText({ amount, guideline: null }, DEFAULT_OFFICE_FEES)).toContain(line);
    const table = { registrySlabs: [{ upTo: 5_000_000, fee: 5_500 }, { upTo: 7_500_000, fee: 6_500 }], registryAbove: null, gdaPatta: 10_000, otherDocs: null };
    expect(registryCostText({ amount: 4_000_000, guideline: null }, table)).toContain("Advocate Fees: ₹5,500");
    expect(registryCostText({ amount: 4_000_000, guideline: { value: 6_000_000, sdPct: 0.095 } }, table)).toContain("Advocate Fees: ₹6,500");
    expect(registryCostText({ amount: 9_000_000, guideline: null }, table)).toContain(line);
    expect(flatFeeText("gdaPatta", table)).toContain("Advocate Fees: ₹10,000");
    expect(flatFeeText("other", table)).toContain(line);
  });

  it("both stamp rates without a registry; on the higher of amount and guideline with one", () => {
    const t = registryCostText({ amount: 4_000_000, guideline: null }, DEFAULT_OFFICE_FEES);
    expect(t).toContain("नगर निगम क्षेत्र 9.5% = ₹3,80,000");
    expect(t).toContain("पंजीयन शुल्क: पुरुष क्रेता 3% = ₹1,20,000");
    expect(t).not.toMatch(/कार्यालय शुल्क|लेखन शुल्क/);
    const g = registryCostText({ amount: 4_000_000, guideline: { value: 6_000_000, sdPct: 0.095 } }, DEFAULT_OFFICE_FEES);
    expect(g).toContain("गाइडलाइन से कम — शुल्क गाइडलाइन पर");
    expect(g).toContain("स्टाम्प शुल्क: ₹5,70,000 (गाइडलाइन पर 9.5%)");
    expect(g).toContain("पुरुष क्रेता 3% = ₹1,80,000");
    // Above the guideline: 9.5% on it + 5.1% on the excess; registration stays on the guideline.
    const up = registryCostText({ amount: 7_000_000, guideline: { value: 6_000_000, sdPct: 0.095 } }, DEFAULT_OFFICE_FEES);
    expect(up).toContain("स्टाम्प शुल्क: ₹6,21,000 (गाइडलाइन पर 9.5% + ऊपर की राशि पर 5.1%)");
    expect(up).toContain("पुरुष क्रेता 3% = ₹1,80,000");
    expect(t).toContain("सही खर्च गाइडलाइन मूल्य से निकलता है");
  });
});

describe("debounce", () => {
  it("texts within the window → one run with all of them; a file flushes at once", async () => {
    vi.useFakeTimers();
    const d = new Debouncer(() => 10_000);
    const runs: string[][] = [];
    const run = async (b: { texts: string[] }) => {
      runs.push(b.texts);
    };
    void d.push(PHONE, "Jdjdhd", "A", run);
    await vi.advanceTimersByTimeAsync(3_000);
    void d.push(PHONE, "Dbhdhd", "A", run);
    void d.push("919000000001", "hi", "B", run);
    await vi.advanceTimersByTimeAsync(7_100);
    expect(runs).toEqual([["Jdjdhd", "Dbhdhd"]]); // window counted from the first text
    await vi.advanceTimersByTimeAsync(3_000);
    expect(runs).toEqual([["Jdjdhd", "Dbhdhd"], ["hi"]]);
    void d.push(PHONE, "pehla", "A", run);
    await d.flushNow(PHONE);
    expect(runs.at(-1)).toEqual(["pehla"]);
    expect(d.size).toBe(0);
  });
});

/** In-memory WaContact / DraftIntake for the front door. */
function frontWorld(requests: any[] = []) {
  const contacts = new Map<string, any>();
  const prisma: any = {
    waContact: {
      findUnique: vi.fn(async ({ where }: any) => contacts.get(where.phone) ?? null),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const c = contacts.get(where.phone);
        contacts.set(where.phone, c ? { ...c, ...update } : { gibberishStreak: 0, ...create });
      }),
      update: vi.fn(async ({ where, data }: any) => contacts.set(where.phone, { ...(contacts.get(where.phone) ?? {}), ...data })),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (contacts.has(where.phone)) contacts.set(where.phone, { ...contacts.get(where.phone), ...data });
        return { count: 1 };
      }),
    },
    draftIntake: { findMany: vi.fn(async ({ where }: any) => requests.filter((r) => r.phone === where.phone && r.status === where.status)) },
    waOfficeFeeConfig: { findUnique: vi.fn(async () => null) },
  };
  const outbox = { alertOwners: vi.fn(async () => 1), post: vi.fn(async () => ({ ok: false })) };
  const callbacks = { create: vi.fn(async () => ({ number: 7 })) };
  const followups = { reply: vi.fn(async (): Promise<string[] | null> => null) };
  const attendance = { settings: async () => DEFAULT_ATTENDANCE_SETTINGS, holidays: async () => [] };
  const front = new FrontDoorService(prisma, outbox as any, { extract: vi.fn() } as any, { lookup: vi.fn() } as any, callbacks as any, followups as any, attendance as any);
  const noDeed = async () => null;
  return { contacts, prisma, outbox, front, callbacks, followups, say: (t: string, now?: Date) => front.handle(PHONE, t, noDeed, now) };
}

describe("front door", () => {
  it('"HELLO" → the menu; 1/2/3/4 do their thing; menu 3 shows only this number\'s requests', async () => {
    const w = frontWorld([
      { id: "cmgaaaaaaaaxyz123", phone: PHONE, status: "SUBMITTED", workStatus: "DRAFT_READY" },
      { id: "cmgbbbbbbbbother1", phone: "919000000001", status: "SUBMITTED", workStatus: "DONE" },
    ]);
    expect((await w.say("HELLO")).replies).toEqual([MENU_TEXT]);
    expect((await w.say("1")).replies).toEqual([DRAFT_HOWTO]);
    const mine = (await w.say("3")).replies[0]!;
    expect(mine).toContain("अनुरोध XYZ123 — आपका ड्राफ्ट तैयार है");
    expect(mine).not.toContain("OTHER1");
    expect((await w.say("other1")).replies).toEqual([MENU_TEXT]); // another number's ref → nothing about it
    expect((await w.say("xyz123")).replies[0]).toContain("अनुरोध XYZ123");
    expect((await w.say("4")).replies).toEqual([STAFF_REPLY]);
    expect(w.outbox.alertOwners).toHaveBeenCalledWith(expect.stringContaining("स्टाफ से बात"));
  });

  it("menu 2: registry → amount → estimate; GDA पट्टा, मुख्तारनामा → the office by phone; a bare 1 inside answers the cost question", async () => {
    const w = frontWorld();
    expect((await w.say("2")).replies[0]).toContain("कौन सा दस्तावेज़");
    // Like the office calculator: the place, the property and then the deal amount -- never a cost on the amount alone.
    expect((await w.say("1")).replies[0]).toContain("संपत्ति कहाँ है? कॉलोनी");
    expect((await w.say("गंगा विहार वार्ड 60 में 257 वर्गमीटर का प्लॉट, कॉर्नर नहीं, बाउंड्री वॉल नहीं")).replies[0]).toContain("क्र. 845");
    expect((await w.say("1")).replies[0]).toContain("सौदा (रजिस्ट्री) कितनी राशि");
    const est = (await w.say("60 लाख")).replies[0]!;
    expect(est).toContain("गाइडलाइन मूल्य: ₹33,41,000");
    expect(est).toContain("Advocate Fees: ऑफिस से पता चलेगी, फ़ोन 7898475648");
    expect(w.contacts.get(PHONE).state).toMatchObject({ mode: "done", doc: "registry" });
    await w.say("2");
    expect((await w.say("8")).replies[0]).toContain("GDA पट्टे का खर्च\nAdvocate Fees: ऑफिस से पता चलेगी, फ़ोन 7898475648");
    await w.say("2");
    expect((await w.say("mukhtarnama")).replies[0]).toContain("Advocate Fees: ऑफिस से पता चलेगी, फ़ोन 7898475648");
  });

  it("gibberish: 1st → menu, 3rd in a row → notice + 30 min silence; a real message ends it", async () => {
    const w = frontWorld();
    const t0 = new Date("2026-10-01T10:00:00Z");
    expect((await w.say("Jdjdhd", t0)).replies).toEqual([MENU_TEXT]);
    expect((await w.say("Dbhdhd", t0)).replies).toEqual([MENU_TEXT]); // (the no-repeat filter drops this one)
    expect((await w.say("sdfsdf", t0)).replies).toEqual([GIBBERISH_NOTICE]);
    const muted = await w.say("qwrtzz", new Date(t0.getTime() + 10 * 60_000));
    expect(muted).toEqual({ replies: [], route: "gibberish-muted" });
    expect((await w.say("hello", new Date(t0.getTime() + 11 * 60_000))).replies).toEqual([MENU_TEXT]);
    expect(w.contacts.get(PHONE).mutedUntil).toBeNull();
    expect((await w.say("Jdjdhd", new Date(t0.getTime() + 12 * 60_000))).replies).toEqual([MENU_TEXT]); // back to normal
  });

  it("no repeat: the same reply is not sent again within 10 minutes", async () => {
    const w = frontWorld();
    w.contacts.set(PHONE, { phone: PHONE });
    const t = Date.now();
    expect(await w.front.withoutRepeats(PHONE, [MENU_TEXT], t)).toEqual([MENU_TEXT]);
    expect(await w.front.withoutRepeats(PHONE, [MENU_TEXT], t + 60_000)).toEqual([]);
    expect(await w.front.withoutRepeats(PHONE, [MENU_TEXT, STAFF_REPLY], t + 2 * 60_000)).toEqual([STAFF_REPLY]);
    expect(await w.front.withoutRepeats(PHONE, [MENU_TEXT], t + 11 * 60_000)).toEqual([MENU_TEXT]);
  });

  it("spam: 20 messages in a minute → blocked, owner alerted, silent until unblocked; abuse blocks at once", async () => {
    const w = frontWorld();
    const t = Date.now();
    for (let i = 0; i < SPAM_PER_MINUTE - 1; i++) expect(await w.front.allowInbound(PHONE, t + i * 1000)).toBe(true);
    expect(await w.front.allowInbound(PHONE, t + 20_000)).toBe(false);
    expect(w.contacts.get(PHONE)).toMatchObject({ blockReason: "spam" });
    // The owner's alert shows the whole number (to call / save it); only logs mask it.
    expect(w.outbox.alertOwners).toHaveBeenCalledWith(expect.stringContaining("+91 97557 25648"));
    expect(await w.front.allowInbound(PHONE, t + 5 * 60_000)).toBe(false);
    // slow, normal use is never blocked
    for (let i = 0; i < 30; i++) expect(await w.front.allowInbound("919000000001", t + i * 5000)).toBe(true);
    expect(await w.front.checkAbuse("919000000002", "tu harami hai")).toBe(true);
    expect(w.contacts.get("919000000002")).toMatchObject({ blockReason: "abuse" });
    expect(logged.join("\n")).not.toContain("harami");
  });
});

describe("webhook: several quick texts → one answer", () => {
  it("two gibberish texts in 10 s get a single menu reply", async () => {
    vi.useFakeTimers();
    vi.stubEnv("WA_DEBOUNCE_MS", "10000");
    vi.stubEnv("WA_ACCESS_TOKEN", "t");
    vi.stubEnv("WA_PHONE_NUMBER_ID", "111");
    const sent: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: any) => {
        const b = JSON.parse(init.body);
        if (b.type === "text") sent.push(b.text.body);
        return new Response(JSON.stringify({ messages: [{ id: "w" }] }), { status: 200 });
      }),
    );
    const w = frontWorld();
    const wa = new WhatsappService(
      { waInboundMessage: { create: vi.fn(async () => ({})) } } as any,
      { hasActive: async () => false, handleText: async () => null } as any,
      { touchContact: async () => undefined } as any,
      { handleReply: async () => null, flushPending: async () => undefined } as any,
      w.front,
      { isOwner: () => false, handleStaff: async () => null, linkRequest: async () => undefined } as any,
      { handle: async () => null, ownerText: async () => null, ownerButton: async () => null } as any,
    );
    const msg = (id: string, body: string) => ({
      object: "whatsapp_business_account",
      entry: [{ changes: [{ value: { contacts: [{ profile: { name: "A" } }], messages: [{ id, from: PHONE, type: "text", text: { body } }] } }] }],
    });
    await wa.handlePayload(msg("m1", "Jdjdhd"));
    await vi.advanceTimersByTimeAsync(2_000);
    await wa.handlePayload(msg("m2", "Dbhdhd"));
    await vi.advanceTimersByTimeAsync(9_000);
    expect(sent).toEqual([MENU_TEXT]);
    expect(logged).toContain("text batch from ********5648 messages=2 route=gibberish replies=1");
    vi.unstubAllGlobals();
  });
});

describe("smart flow: replies that don't match the expected words", () => {
  function convo(step: string, intent: unknown, deed: unknown = { isSaleDeed: true, property: { propertyType: "house" }, buyers: [] }) {
    const cur: any = { id: "cmg1abcdefxyz123", organizationId: "org-1", phone: PHONE, step, status: "ACTIVE", data: { idDone: { buyer: true, mortgagor: true, witness1: true, witness2: true } }, deed, needsStaff: false, documentKey: "whatsapp/org-1/first.pdf" };
    const prisma = {
      draftIntake: {
        findFirst: vi.fn(async () => (cur.status === "ACTIVE" ? cur : null)),
        update: vi.fn(async ({ data }: any) => Object.assign(cur, data)),
      },
    };
    const classify = vi.fn(async () => mapIntent(intent));
    const outbox = { send: async () => ({}), alertOwners: vi.fn(async () => 1) };
    const svc = new DraftIntakeService(prisma as any, {} as any, { lookup: async () => null } as any, {} as any, outbox as any, { classify } as any);
    return { cur, classify, outbox, say: async (t: string) => (await svc.handleText({ phone: PHONE, name: "A" }, t))!.join("\n") };
  }

  it("sale → mortgage: 'yah bank ka sanction letter hai, ise girvi rakhkar loan chahiye' starts the बंधक flow and files the document as the sanction letter", async () => {
    const c = convo("CONFIRM_PROPERTY", { intent: "change_deed", deedType: "mortgage", saysSanction: true });
    // The rigid rules don't catch this wording ("loan chahiye" alone is not an answer); the model does.
    const out = await c.say("yeh to wo wala kaagaz hai jo maine pichhle hafte liya tha");
    expect(c.classify).toHaveBeenCalled();
    expect(out).toContain("बंधक पत्र बनाते हैं");
    expect(out).toContain("सैंक्शन लेटर मिल गया");
    expect(c.cur.data.deedType).toBe("mortgage");
    expect(c.cur.data.docs.sanction).toBe("whatsapp/org-1/first.pdf");
    expect(c.cur.step).toBe("M_REGISTRY");
  });

  it("the customer's own words win over the reader: a 'sale deed' that they call a sanction letter is the sanction letter", async () => {
    const c = convo("CONFIRM_PROPERTY", null);
    await c.say("yah bank ka sanction letter hai bandhak banana hai");
    expect(c.cur.data.docs.sanction).toBe("whatsapp/org-1/first.pdf");
    expect(c.cur.data.docs.registry).toBeUndefined();
  });

  it("yes in other words; a question gets an answer then the question again; staff; unclear → polite re-ask with examples", async () => {
    const yes = convo("PLOT_CORNER", { intent: "yes" });
    await yes.say("ji bilkul kone par hai");
    expect(yes.cur.data.plotCorner).toBe(true);

    const q = convo("PLOT_CORNER", { intent: "question", answer: "कॉर्नर प्लॉट वह है जो दो सड़कों के कोने पर हो।" });
    const qa = await q.say("corner plot kya hota hai?");
    expect(qa).toContain("कॉर्नर प्लॉट वह है");
    expect(qa).toContain("क्या यह कॉर्नर प्लॉट है");
    expect(q.cur.step).toBe("PLOT_CORNER");

    const s = convo("FINAL", { intent: "staff" });
    expect(await s.say("mujhe kisi se baat karni hai")).toContain("स्टाफ जल्द");
    expect(s.outbox.alertOwners).toHaveBeenCalled();

    const u = convo("CONFIRM_PROPERTY", { intent: "unclear" });
    const re = await u.say("abc def");
    expect(re).toContain("माफ़ कीजिए, समझ नहीं पाए");
    expect(re).toContain("बंधक पत्र");
    const none = convo("CONFIRM_PROPERTY", null); // model off/unavailable → same polite re-ask
    expect(await none.say("pata nahi kya")).toContain("माफ़ कीजिए");
  });

  it("canonical answers per step; a bad model reply is rejected", () => {
    expect(smartCanonical("FINAL", { intent: "no" })).toBe("बदलें");
    expect(smartCanonical("M_OWNER", { intent: "unknown" })).toBe("पता नहीं");
    expect(smartCanonical("M_SANCTION", { intent: "later" })).toBe("बाद में");
    expect(smartCanonical("CHOOSE_DEED", { intent: "change_deed", deedType: "mortgage" })).toBe("2");
    expect(mapIntent({ intent: "delete_everything" })).toBeNull();
    expect(mapIntent({ intent: "change_deed" })).toEqual({ intent: "unclear" });
    expect(mapIntent({ intent: "question", answer: "x".repeat(400) })).toEqual({ intent: "question", answer: null });
  });
});

describe("bot settings access (fees, unblock): OWNER/ADMIN only", () => {
  it("employee 403; owner saves a sorted fee table and unblocks in their own org", async () => {
    const { WaAdminService } = await import("./wa-admin.controller.js");
    const { ForbiddenException } = await import("@nestjs/common");
    const prisma: any = {
      waOfficeFeeConfig: { upsert: vi.fn(async () => ({})), findUnique: vi.fn(async () => null) },
      waContact: { updateMany: vi.fn(async () => ({ count: 1 })), findMany: vi.fn(async () => []) },
    };
    const as = (role: string) => ({ get: () => ({ userId: "u1", organizationId: "org-1", membershipId: "m", role }) });
    const fees = { registrySlabs: [{ upTo: 7_500_000, fee: 6_500 }, { upTo: 5_000_000, fee: 5_500 }], registryAbove: null, gdaPatta: 10_000, otherDocs: 6_000 };
    await expect(new WaAdminService(prisma, as("EMPLOYEE") as any).setFees(fees)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(new WaAdminService(prisma, as("EMPLOYEE") as any).unblock(PHONE)).rejects.toBeInstanceOf(ForbiddenException);
    const saved = await new WaAdminService(prisma, as("OWNER") as any).setFees(fees);
    expect(saved.registrySlabs.map((s) => s.upTo)).toEqual([5_000_000, 7_500_000]);
    expect(await new WaAdminService(prisma, as("ADMIN") as any).getFees()).toEqual(DEFAULT_OFFICE_FEES);
    await new WaAdminService(prisma, as("OWNER") as any).unblock(PHONE);
    expect(prisma.waContact.updateMany.mock.calls[0][0].where).toEqual({ phone: PHONE, organizationId: "org-1" });
  });
});
