import { Logger } from "@nestjs/common";
import { DEFAULT_ATTENDANCE_SETTINGS, DEFAULT_OFFICE_FEES } from "@sampada/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { costDocOf, docCostAsked, fixedDocText, loanText, readCostDoc, readLoanDeed, wantsThisOne, withoutDoc } from "./cost-docs.js";
import { FrontDoorService, STAFF_REPLY } from "./front-door.service.js";
import { kinDeedDuty, leaseDuty, leaseRent, loanDuty } from "./guideline/deed-duty.js";
import { LOAN_PAPERS } from "./papers.js";
import { COST_KIND_ASK, MENU_TEXT } from "./wa-smart.js";

const fees = DEFAULT_OFFICE_FEES;
const PHONE = "919000005648";
beforeEach(() => {
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, level).mockImplementation((() => {}) as never);
});

/** The front door with an in-memory contact. */
function world() {
  const contacts = new Map<string, any>();
  const put = async ({ where, create, update, data }: any) => void contacts.set(where.phone, { gibberishStreak: 0, ...(contacts.get(where.phone) ?? create ?? {}), ...(contacts.has(where.phone) ? (update ?? data) : {}) });
  const prisma: any = {
    waContact: { findUnique: async ({ where }: any) => contacts.get(where.phone) ?? null, upsert: put, update: put, updateMany: async (a: any) => (contacts.has(a.where.phone) ? put(a) : undefined) },
    draftIntake: { findMany: async () => [] },
    waOfficeFeeConfig: { findUnique: async () => null },
  };
  const outbox = { alertOwners: vi.fn(async (_t: string) => 1) };
  const lookup = vi.fn(async (): Promise<any> => null);
  const extract = vi.fn(async (): Promise<any> => null);
  const front = new FrontDoorService(
    prisma,
    outbox as any,
    { extract } as any,
    { lookup } as any,
    { create: async () => ({ number: 1 }) } as any,
    { reply: async () => null } as any,
    { settings: async () => DEFAULT_ATTENDANCE_SETTINGS, holidays: async () => [] } as any,
  );
  const state = () => contacts.get(PHONE)?.state ?? null;
  const say = async (t: string, now?: Date) => (await front.handle(PHONE, t, async () => null, now)).replies.join("\n---\n");
  const all = async (...t: string[]) => {
    let last = "";
    for (const x of t) last = await say(x);
    return last;
  };
  return { front, contacts, outbox, lookup, extract, state, say, all };
}

describe("the duty of each document (the owner's rates)", () => {
  it("gift and release: blood relation or not, city or village; every rupee rounded up", () => {
    expect(kinDeedDuty("gift", 2_682_575, true, true)).toMatchObject({ stamp: 181_074, registration: 21_461, total: 202_535 });
    expect(kinDeedDuty("gift", 2_682_575, false, true)).toMatchObject({ stamp: 254_845, registration: 80_478 }); // like a sale
    expect(kinDeedDuty("gift", 1_000_000, false, false)).toMatchObject({ stamp: 65_000, registration: 30_000 });
    // SAMPADA, 05-12-2026: Rs 4,01,280 to a blood relation = 2,007 + 3,211.
    expect(kinDeedDuty("release", 401_280, true, false)).toMatchObject({ stamp: 2_007, registration: 3_211, total: 5_218 });
    expect(kinDeedDuty("release", 100_000, true, false).stamp).toBe(1_000); // never less
    expect(kinDeedDuty("release", 1_000_000, false, true)).toMatchObject({ stamp: 50_000, registration: 8_000 });
  });

  it("lease: fixed under a year, then the slab on the higher of rent and value (confirmed 24-12-2026)", () => {
    expect(leaseDuty({ rent: 10_000, months: 11 }, 9_000_000)).toMatchObject({ stamp: 500, registration: 1_000, total: 1_500 });
    const slab = (months: number) => leaseDuty({ rent: 1, months }, 10_000_000).stamp;
    expect([12, 60, 61, 120, 121, 240, 241, 359, 360].map(slab)).toEqual([10_000, 10_000, 50_000, 50_000, 100_000, 100_000, 200_000, 200_000, 550_000]);
    expect(leaseRent({ rent: 10_000, months: 60, risePct: 5, riseEvery: 1 })).toBe(663_076);
    expect(leaseDuty({ rent: 100_000, months: 60 }, 500_000)).toMatchObject({ rent: 6_000_000, base: 6_000_000, stamp: 6_000, registration: 4_500 });
  });

  it("mortgage: EM 0.25% / 0.5% up to Rs 10 lakh, the deeds 1% / 9.5% + 0.8%", () => {
    expect(loanDuty("emHome", 2_500_000)).toMatchObject({ stamp: 6_250, registration: 1_000, total: 7_250 });
    expect(loanDuty("emBusiness", 500_000_000)).toMatchObject({ stamp: 1_000_000, full: 2_500_000, registration: 1_000 });
    expect(loanDuty("mortgage", 10_000_000)).toMatchObject({ stamp: 100_000, registration: 80_000 });
    expect(loanDuty("mortgagePossession", 1_000_000)).toMatchObject({ stamp: 95_000, registration: 8_000 });
    expect(loanDuty("nagarNigam", 1_000_000)).toMatchObject({ stamp: 10_000, registration: 8_000 });
  });
});

describe("which document is meant", () => {
  it.each([
    ["दान पत्र का खर्च कितना लगेगा", "gift"],
    ["gift deed stamp duty kitni hai", "gift"],
    ["हक़ त्याग की फीस", "release"],
    ["hak tyag ka kharch", "release"],
    ["patte ka kharch", "lease"],
    ["rent agreement fees 11 mahine", "lease"],
    ["EM ka stamp kitna", "loan"],
    ["बंधक की रजिस्ट्री का खर्च", "loan"],
    ["बंधक मुक्ति का खर्च", "reconveyance"],
    ["vasiyat banwane ka kharch", "will"],
    ["GDA patta ka kharch", "gdaPatta"],
  ])("%s → %s", (t, doc) => expect(docCostAsked(t)).toBe(doc));

  it.each(["मैदान के पास प्लॉट का खर्च", "dana oli me plot ka kharch", "how much will it cost", "EMI kitni lagegi fees", "GDA plot ki registry ka kharch", "leez wale plot ko bechna hai kharch", "loan wali property ki registry ka kharch", "दान पत्र बनवाना है"])(
    "%s → not another document's cost",
    (t) => expect(docCostAsked(t)).toBeNull(),
  );

  it("the menu by number or name; the place left when the document's words are taken out", () => {
    expect(["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(readCostDoc)).toEqual(["registry", "gift", "release", "lease", "loan", "reconveyance", "will", "gdaPatta", "other"]);
    expect(readCostDoc("GDA")).toBe("gdaPatta");
    expect(costDocOf("सुदामापुरी")).toBeNull();
    expect(withoutDoc("5 साल का पट्टा सुदामापुरी").replace(/\s+/g, " ").trim()).toBe("का सुदामापुरी");
    expect(readLoanDeed("bina kabze ke")).toBe("mortgage");
    expect(readLoanDeed("कब्ज़े के साथ")).toBe("mortgagePossession");
    expect(readLoanDeed("1", false)).toBeNull(); // a number only answers the question
  });

  it("'go on with this one' is only that, nothing else in it", () => {
    for (const t of ["रजिस्ट्री करवानी है", "haan draft bana do", "karwana hai", "दान पत्र बनवा दो"]) expect(wantsThisOne(t)).toBe(true);
    for (const t of ["नामांतरण करवाना है", "हाँ", "registry kab hogi", "corner hai", "1500 sqft"]) expect(wantsThisOne(t)).toBe(false);
  });
});

describe("conversations: every document's cost", () => {
  it("gift from the menu: the place and property like a registry, then to whom", async () => {
    const w = world();
    expect(await w.say("2")).toBe(COST_KIND_ASK);
    expect(await w.say("2")).toContain("कॉलोनी, मोहल्ले या गाँव का नाम");
    expect(await w.all("सुदामापुरी", "1", "1", "1500 sqft", "1", "2")).toContain("दान किसे कर रहे हैं?");
    const kin = await w.say("1");
    expect(kin).toContain("📋 दान पत्र के खर्च का अनुमान");
    expect(kin).toContain("गाइडलाइन मूल्य: ₹26,82,575");
    expect(kin).toContain("*कुल सरकारी खर्च: ₹2,02,535*");
    expect(kin).toContain("Advocate Fees: ₹6,000");
    expect(await w.say("किसी और को दें तो")).toContain("*कुल सरकारी खर्च: ₹3,35,323*");
    // The same property, another document.
    expect(await w.say("और हक त्याग का कितना खर्च")).toContain("हक किसके पक्ष में छोड़ रहे हैं?");
    expect(await w.say("2")).toContain("*कुल सरकारी खर्च: ₹1,55,590*");
  });

  it("one sentence is enough; husband / wife is left to the office, never guessed", async () => {
    const w = world();
    expect(await w.say("dan patra ka kharch sudamapuri 1500 sqft plot corner boundary nahi")).toContain("क्र. 344 — सुदामापुरी");
    await w.say("1");
    const spouse = await w.say("patni ko");
    expect(spouse).toContain("पति-पत्नी के बीच कौन सी दर लगेगी, यह ऑफिस पक्का करके बताएगा");
    expect(w.state()).toMatchObject({ mode: "guide", step: "KIN" });
  });

  it("a village: the road is asked (no parties for a release), and a gift there is marked as not final", async () => {
    const w = world();
    expect(await w.all("हक त्याग का खर्च", "ताल डोंगरपुर", "1", "6", "0.209 हेक्टेयर", "1", "1")).toContain("संपत्ति किस सड़क पर है?");
    expect(await w.say("1")).toContain("हक किसके पक्ष में");
    expect(await w.say("1")).toContain("*कुल सरकारी खर्च: ₹5,218*"); // SAMPADA's own figure
    expect(await w.say("इसी के दान पत्र का खर्च")).toContain("दान किसे");
    const gift = await w.say("bete ko");
    expect(gift).toContain("*कुल सरकारी खर्च: ₹30,298*");
    expect(gift).toContain("गाँव की संपत्ति में दान की पक्की दर ऑफिस बताएगा");
  });

  it("lease: 11 months at once; 5 years by its rent and the property's value", async () => {
    const w = world();
    const short = await w.say("किरायानामा का खर्च 11 महीने");
    expect(short).toContain("*कुल सरकारी खर्च: ₹1,500*");
    expect(await w.all("2", "4")).toContain("पट्टा कितने समय का है?");
    expect(await w.say("5")).toContain("5 साल या 5 महीने?");
    expect(await w.say("5 साल")).toContain("हर महीने का किराया");
    expect(await w.say("10,000, हर साल 5% बढ़ेगा")).toContain("कॉलोनी, मोहल्ले या गाँव का नाम");
    const t = await w.all("सुदामापुरी", "1", "4", "500 sqft", "2", "1", "500", "10");
    expect(t).toContain("पूरे समय का किराया: ₹6,63,076 (5 साल, किराया ₹10,000 महीना, हर साल 5% बढ़ेगा)");
    expect(t).toContain("स्टाम्प शुल्क: ₹2,335 (गाइडलाइन मूल्य का 0.1%, क्योंकि वह पूरे किराये से ज़्यादा है)");
    const ten = await w.say("10 साल हो तो");
    expect(ten).toContain("गाइडलाइन मूल्य का 0.5%");
    expect(ten).toContain("10 साल पुराना"); // the building's age is not the lease's time
  });

  it("mortgage: which one, the amount, then a changed amount or kind; '1' asks its papers", async () => {
    const w = world();
    expect(await w.all("2", "5")).toContain("कौन सा बंधक?");
    expect(await w.say("1")).toContain("लोन की रकम कितनी है?");
    expect(await w.say("kuch bhi")).toContain("राशि समझ नहीं आई।");
    expect(await w.say("25 लाख")).toContain("*कुल सरकारी खर्च: ₹7,250*");
    expect(await w.say("50 लाख हो तो")).toContain("*कुल सरकारी खर्च: ₹13,500*");
    expect(await w.say("business loan")).toContain("स्टाम्प शुल्क: ₹25,000 (0.5%)");
    expect(await w.say("1")).toBe(LOAN_PAPERS);
    expect(w.state()).toMatchObject({ mode: "draft", usual: true, requested: "बंधक पत्र" });
    // Everything said at once is not asked again; a greeting leaves the questions.
    expect(await world().say("बंधक बिना कब्ज़े 1 करोड़ का खर्च")).toContain("*कुल सरकारी खर्च: ₹1,80,000*");
    expect(await world().all("EM ka stamp kitna lagega", "hi")).toBe(MENU_TEXT);
    expect(await world().all("EM ka stamp kitna lagega", "स्टाफ से बात")).toBe(STAFF_REPLY);
  });

  it("will and reconveyance are fixed; the EM limit is said; GDA lease has only the Advocate Fees", async () => {
    const w = world();
    expect(await w.say("वसीयत का खर्च कितना")).toContain("*कुल सरकारी खर्च: ₹1,000*");
    expect(await w.say("1")).toContain("वसीयतनामा का ड्राफ्ट हम बना देंगे");
    expect(fixedDocText("reconveyance", fees)).toContain("*कुल सरकारी खर्च: ₹6,000*");
    expect(loanText("emBusiness", 500_000_000, fees)).toContain("₹10,00,000 (0.5% = ₹25,00,000, पर ₹10,00,000 से ज़्यादा नहीं लगता)");
    expect(fixedDocText("gdaPatta", fees)).toContain("Advocate Fees: ₹10,000");
  });

  it("the old registry sent during a gift's questions gives its value; only 'to whom' is left", async () => {
    const w = world();
    await w.all("2", "2");
    w.extract.mockResolvedValue({ property: { x: 1 } });
    w.lookup.mockResolvedValue({ marketValue: 1_000_000, stamp: { sdPct: 0.095 } });
    const r = await w.front.handleDocument(PHONE, { key: "k", buf: Buffer.from(""), mime: "application/pdf" } as any);
    expect(r!.replies.join("\n")).toContain("दान किसे कर रहे हैं?");
    const t = await w.say("1");
    expect(t).toContain("गाइडलाइन मूल्य (आपकी रजिस्ट्री से): ₹10,00,000");
    expect(t).toContain("*कुल सरकारी खर्च: ₹75,500*");
  });
});

describe("after the answer: one thing changed, like a box of the calculator", () => {
  it("corner, highway, size, deal, then its draft", async () => {
    const w = world();
    await w.all("रजिस्ट्री का खर्च", "सुदामापुरी", "1", "1", "1500 sqft", "2", "2", "nahi");
    expect(w.state()).toMatchObject({ mode: "done", doc: "registry" });
    expect(await w.say("corner hai")).toContain("गाइडलाइन मूल्य: ₹26,82,575");
    expect(await w.say("NH पर हो तो")).toContain("गाइडलाइन मूल्य: ₹53,65,149");
    expect(await w.say("सामान्य सड़क")).toContain("गाइडलाइन मूल्य: ₹26,82,575");
    expect(await w.say("1000 वर्गफुट")).toContain("गाइडलाइन मूल्य: ₹17,88,383");
    expect(await w.say("40 लाख में")).toContain("रजिस्ट्री राशि: ₹40,00,000");
    expect(await w.say("हाईवे पर है")).toContain("संपत्ति किस सड़क पर है?");
    expect(await w.say("3")).toContain("सड़क प्रीमियम 50% (राज्य मार्ग)");
    const answered = structuredClone(w.state());
    expect(await w.say("हाँ")).toContain("पुरानी रजिस्ट्री की PDF");
    w.contacts.get(PHONE).state = answered;
    expect(await w.say("रजिस्ट्री करवानी है")).toContain("पुरानी रजिस्ट्री की PDF");
    expect(w.state()).toMatchObject({ mode: "draft", usual: true });
    expect(w.state().note).toMatch(/^WhatsApp बॉट का हिसाब \(\d\d-\d\d-\d{4}\):/);
    // While its papers are awaited, a question is still answered.
    expect(await w.say("gawah kitne chahiye")).toContain("2 गवाह");
    expect(w.state()).toMatchObject({ mode: "draft", usual: true });
  });

  it("another place, an everyday question or two hours later is a new message", async () => {
    const w = world();
    const t0 = new Date("2026-12-24T06:00:00Z");
    for (const t of ["रजिस्ट्री का खर्च", "सुदामापुरी", "1", "1", "1500 sqft", "2", "2", "nahi"]) await w.say(t, t0);
    expect(await w.say("office kab khulta hai", t0)).toContain("समय:");
    expect(await w.say("मुरार का रेट", t0)).toContain("क्र. 349 — मुरार");
    const later = world();
    for (const t of ["रजिस्ट्री का खर्च", "सुदामापुरी", "1", "1", "1500 sqft", "2", "2", "nahi"]) await later.say(t, t0);
    expect(await later.say("corner hai", new Date(Date.now() + 3 * 3600_000))).toBe(MENU_TEXT);
  });

  it("'सुदामापुरी का रेट': every rate of the place, and its size goes on to the value", async () => {
    const w = world();
    const card = await w.all("सुदामापुरी का सरकारी रेट", "1");
    expect(card).toContain("आवासीय: ₹17,500 (₹1,626/वर्गफुट)");
    expect(card).toContain("दुकान: ₹50,250");
    expect(await w.all("1000 वर्गफुट प्लॉट", "2", "2")).toContain("गाइडलाइन मूल्य: ₹16,25,803");
    expect(await world().say("aapka rate kya hai")).not.toContain("पंक्ति नहीं मिली");
  });
});
