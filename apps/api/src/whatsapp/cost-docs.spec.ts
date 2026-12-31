import { Logger } from "@nestjs/common";
import { DEFAULT_ATTENDANCE_SETTINGS, DEFAULT_OFFICE_FEES } from "@sampada/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { costDocOf, docCostAsked, fixedDocText, loanText, readCostDoc, readLoanDeed, SHARE_OF_OTHER, wantsThisOne, withoutDoc } from "./cost-docs.js";
import { faqAnswer, OFFICE_FEE_TEXT } from "./customer-faq.js";
import { documentById } from "./documents.js";
import { FrontDoorService, STAFF_REPLY } from "./front-door.service.js";
import { COOWNER_DUTY, kinDeedDuty, leaseDuty, leaseRent, loanDuty } from "./guideline/deed-duty.js";
import { inr } from "./intake-rules.js";
import { LAW_BOOK } from "./law-book.js";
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

describe("the duty of each document (SAMPADA's own duty page, 24-12-2026)", () => {
  it("gift and release: family or not, city or village; every duty rounded up on its own", () => {
    // Rs 4,41,600 in a village: gift in the family 11,040 + 4,416 + 1,104, release 2,208, fee 3,533 each.
    expect(kinDeedDuty("gift", 441_600, true, false)).toMatchObject({ stamp: 16_560, registration: 3_533, total: 20_093, stampPct: 3.75 });
    expect(kinDeedDuty("release", 441_600, true, false)).toMatchObject({ stamp: 2_208, registration: 3_533 });
    expect(kinDeedDuty("gift", 2_682_575, true, true)).toMatchObject({ stamp: 181_076, registration: 21_461, total: 202_537, stampPct: 6.75 });
    expect(kinDeedDuty("gift", 2_682_575, false, true)).toMatchObject({ stamp: 254_846, registration: 80_478 }); // like a sale
    expect(kinDeedDuty("gift", 1_000_000, false, false)).toMatchObject({ stamp: 65_000, registration: 30_000 });
    // SAMPADA, 05-12-2026: Rs 4,01,280 to a blood relation = 2,007 + 3,211.
    expect(kinDeedDuty("release", 401_280, true, false)).toMatchObject({ stamp: 2_007, registration: 3_211, total: 5_218 });
    expect(kinDeedDuty("release", 100_000, true, false).stamp).toBe(1_000); // never less
    expect(kinDeedDuty("release", 1_000_000, false, true)).toMatchObject({ stamp: 50_000, registration: 8_000 });
  });

  it("lease: fixed under a year, then the slab on the higher of a year's rent and the value; the fee without upkar", () => {
    // Tried there: 3 years at Rs 95,123 a month, and 30 years at Rs 1,234, both on a value of Rs 4,41,600.
    expect(leaseDuty({ rent: 95_123, months: 36 }, 441_600)).toMatchObject({ rent: 1_141_476, base: 1_141_476, stamp: 1_142, registration: 1_000 });
    expect(leaseDuty({ rent: 1_234, months: 360 }, 441_600)).toMatchObject({ rent: 14_808, base: 441_600, stamp: 24_288, registration: 16_560, total: 40_848, stampPct: 5.5 });
    expect(leaseDuty({ rent: 10_000, months: 11 }, 9_000_000)).toMatchObject({ stamp: 500, registration: 1_000, total: 1_500 });
    const slab = (months: number) => leaseDuty({ rent: 1, months }, 10_000_000).stamp;
    expect([12, 60, 61, 120, 121, 240, 241, 359, 360].map(slab)).toEqual([10_000, 10_000, 50_000, 50_000, 100_000, 100_000, 200_000, 200_000, 550_000]);
    expect(leaseRent({ rent: 10_000, months: 60, risePct: 5, riseEvery: 1 })).toBe(132_616); // an average year
    expect(leaseRent({ rent: 10_000, months: 18 })).toBe(120_000);
    expect(leaseDuty({ rent: 100_000, months: 120 }, 500_000)).toMatchObject({ rent: 1_200_000, base: 1_200_000, stamp: 6_000, registration: 4_500 });
  });

  it("mortgage: EM 0.25% / 0.5% up to Rs 10 lakh, the deeds 1% + 0.8%, with possession like a sale", () => {
    // Tried there: Rs 12,34,567 (1,544 + 1,544; 6,173 + 6,173, fee 9,877), Rs 30 crore (5 + 5 lakh),
    // with possession Rs 10,00,000 outside a city and Rs 17,41,932 inside.
    expect(loanDuty("emHome", 1_234_567)).toMatchObject({ stamp: 3_088, registration: 1_000 });
    expect(loanDuty("mortgage", 1_234_567)).toMatchObject({ stamp: 12_346, registration: 9_877 });
    expect(loanDuty("emBusiness", 300_000_000)).toMatchObject({ stamp: 1_000_000, registration: 1_000 });
    expect(loanDuty("mortgagePossession", 1_000_000, false)).toMatchObject({ stamp: 65_000, registration: 8_000, stampPct: 6.5 });
    expect(loanDuty("mortgagePossession", 1_741_932, true)).toMatchObject({ stamp: 165_485, registration: 13_936, stampPct: 9.5 });
    expect([100_000_000, 100_000_001].map((a) => loanDuty("emHome", a).stampPct)).toEqual([0.25, 0.5]); // the home rate is for up to 10 crore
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
    ["seh swamitva ka kharcha kitna lagega", "coownership"],
    ["seh-swamitv ki fees", "coownership"],
    ["सह-स्वामित्व विलेख की स्टाम्प ड्यूटी कितनी है", "coownership"],
    ["co-ownership deed stamp duty", "coownership"],
    ["patni ko seh swami banane ka kharcha", "coownership"],
    ["patni ka naam registry me jodne me kitna kharcha", "coownership"],
    ["बेटी का नाम मकान में जुड़वाने का खर्च", "coownership"],
    ["patni aur bete ka naam registry me jodne ka kharcha", "coownership"],
    // Anybody else gets the gift of a share.
    ["bete ko seh swami banane ka kharcha", "gift"],
    ["पति का नाम मकान में जोड़ने की फीस", "gift"],
    ["bhai ko plot me hissedar banane ka kharcha", "gift"],
  ])("%s → %s", (t, doc) => expect(docCostAsked(t)).toBe(doc));

  it.each(["मैदान के पास प्लॉट का खर्च", "dana oli me plot ka kharch", "how much will it cost", "EMI kitni lagegi fees", "GDA plot ki registry ka kharch", "leez wale plot ko bechna hai kharch", "loan wali property ki registry ka kharch", "दान पत्र बनवाना है", "patni ke naam registry ka kharch", "co-owner apna hissa beche to kharcha", "patni ka naam samagra id me jodne ki fees", "सह-स्वामी की सहमति का खर्च"])(
    "%s → not another document's cost",
    (t) => expect(docCostAsked(t)).toBeNull(),
  );

  it("the menu by number or name; the place left when the document's words are taken out", () => {
    expect(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"].map(readCostDoc)).toEqual(["registry", "gift", "release", "lease", "loan", "reconveyance", "will", "gdaPatta", "coownership", "other"]);
    expect(readCostDoc("11")).toBeNull();
    // The menu's words and its numbers say the same.
    const rows = COST_KIND_ASK.split("\n").slice(1).map((l) => /^(\d+)\. (.+)$/.exec(l)!);
    expect(rows.map((r) => readCostDoc(r[1]!))).toEqual(rows.map((r) => (/कोई और/.test(r[2]!) ? "other" : readCostDoc(r[2]!))));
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

describe("Advocate Fees: no amount, the office's phone (owner, 31-12-2026)", () => {
  const TOLD = /Advocate Fees[^\n]*₹/;
  it("in the answer for every document", async () => {
    const all = [
      fixedDocText("reconveyance", fees), fixedDocText("will", fees), fixedDocText("coownership", fees), fixedDocText("gdaPatta", fees), fixedDocText("other", fees),
      loanText("emHome", 2_500_000, fees), loanText("emBusiness", 2_500_000, fees), loanText("mortgage", 2_500_000, fees), loanText("mortgagePossession", 2_500_000, fees, false), loanText("nagarNigam", 2_500_000, fees),
      await world().all("मकान किराये पर 11 महीने का खर्च"),
    ];
    for (const t of all) {
      expect(t).toContain("Advocate Fees: ऑफिस से पता चलेगी, फ़ोन 7898475648");
      expect(t).not.toMatch(TOLD);
    }
  });

  it.each(["advocate fees kitni hai", "aapki fees kitni hai", "Aapki fee?", "vakil ki fees kya hai", "आपकी फीस क्या है", "आपकी फ़ीस कितनी है", "office ka charge kitna hai", "aap log kitna lete ho registry karane ka", "ap kitni fees lete hai", "लेखन शुल्क कितना है", "एडवोकेट फीस कितनी लगेगी", "NSK ki fees kya hai", "आप कितना लेंगे", "aapka service charge"])(
    "asked for by itself: %s",
    async (q) => {
      expect(await world().say(q)).toBe(OFFICE_FEE_TEXT);
    },
  );

  it("asked with a document: its government cost too", async () => {
    const t = await world().say("bandhak mukti ki advocate fees kitni hai");
    expect(t).toContain("*कुल सरकारी खर्च: ₹6,000*\nAdvocate Fees: ऑफिस से पता चलेगी, फ़ोन 7898475648");
  });

  it.each(["registration fees kitni lagti hai", "aapke yahan stamp duty kitni hai", "draft ki fees kitni hai", "aapka draft ka charge kitna hai", "हक़ त्याग की फीस", "rent agreement fees 11 mahine", "office kab khulta hai", "office kitne baje khulta hai", "aap kitne baje aate ho", "geo tag ka charge", "aapko kitne kagaz chahiye", "court fees kitni hai", "advocate ka number do", "aap registry kitne din me karte ho"])(
    "another question: %s",
    async (q) => {
      expect(await world().say(q)).not.toBe(OFFICE_FEE_TEXT);
    },
  );

  it("filled in again on the office's page: told again, and the question goes to the calculator", async () => {
    const told = { registrySlabs: [], registryAbove: null, gdaPatta: null, otherDocs: 3_000 };
    expect(fixedDocText("reconveyance", told)).toContain("Advocate Fees: ₹3,000");
    expect(fixedDocText("gdaPatta", told)).not.toMatch(TOLD);
    const w = world();
    w.front.fees = async () => told;
    expect(await w.say("bandhak mukti ki advocate fees kitni hai")).toContain("Advocate Fees: ₹3,000");
    expect(await w.say("aapki fees kitni hai")).toBe(COST_KIND_ASK);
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
    expect(kin).toContain("*कुल सरकारी खर्च: ₹2,02,537*");
    expect(kin).toContain("Advocate Fees: ऑफिस से पता चलेगी, फ़ोन 7898475648");
    expect(await w.say("किसी और को दें तो")).toContain("*कुल सरकारी खर्च: ₹3,35,324*");
    // The same property, another document.
    expect(await w.say("और हक त्याग का कितना खर्च")).toContain("हक किसके पक्ष में छोड़ रहे हैं?");
    expect(await w.say("2")).toContain("*कुल सरकारी खर्च: ₹1,55,590*");
  });

  it("one sentence is enough; husband and wife are family, a nephew is not", async () => {
    const w = world();
    expect(await w.say("dan patra ka kharch sudamapuri 1500 sqft plot corner boundary nahi")).toContain("क्र. 344 — सुदामापुरी");
    expect(await w.say("1")).toContain("(परिवार: माता-पिता, पति-पत्नी, बेटा-बेटी, बहू, भाई-बहन, पोता-पोती, नाती-नातिन।)");
    expect(await w.say("patni ko")).toContain("(6.75%, परिवार में, नगर निगम / पालिका क्षेत्र)");
    expect(await w.say("bhatije ko dein to")).toContain("(9.5%, परिवार से बाहर, नगर निगम / पालिका क्षेत्र)");
    expect(await w.say("bahu ko")).toContain("6.75%, परिवार में");
    // "नहीं" about something else is not about whom.
    expect(await w.say("कॉर्नर नहीं है")).toContain("6.75%, परिवार में");
  });

  it("a village: the road is asked (no parties for a release), and a gift there has its own rate", async () => {
    const w = world();
    expect(await w.all("हक त्याग का खर्च", "ताल डोंगरपुर", "1", "6", "0.209 हेक्टेयर", "1", "1")).toContain("संपत्ति किस सड़क पर है?");
    expect(await w.say("1")).toContain("हक किसके पक्ष में");
    expect(await w.say("1")).toContain("*कुल सरकारी खर्च: ₹5,218*"); // SAMPADA's own figure
    expect(await w.say("इसी के दान पत्र का खर्च")).toContain("दान किसे");
    const gift = await w.say("bete ko");
    expect(gift).toContain("स्टाम्प शुल्क: ₹15,049 (3.75%, परिवार में, गाँव)");
    expect(gift).toContain("*कुल सरकारी खर्च: ₹18,260*");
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
    expect(t).toContain("पट्टा: 5 साल, किराया ₹10,000 महीना, हर साल 5% बढ़ेगा\nएक साल का औसत किराया: ₹1,32,616");
    expect(t).toContain("स्टाम्प शुल्क: ₹2,335 (गाइडलाइन मूल्य का 0.1%, क्योंकि वह साल के किराये से ज़्यादा है)");
    const ten = await w.say("10 साल हो तो");
    expect(ten).toContain("गाइडलाइन मूल्य का 0.5%");
    expect(ten).toContain("10 साल पुराना"); // the building's age is not the lease's time
    // Thirty years: 5% and upkar on it; the fee is 3/4 of the 5% alone.
    const thirty = await w.say("30 साल का पट्टा हो तो");
    expect(thirty).toContain("स्टाम्प शुल्क: ₹1,28,381 (गाइडलाइन मूल्य का 5.5%");
    expect(thirty).toContain("पंजीयन शुल्क: ₹87,533 (सरकारी स्टाम्प 5% का 3/4)");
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
    // With possession: where the property is changes the stamp, so it is asked, and can be changed after.
    const held = world();
    expect(await held.say("बंधक कब्ज़े के साथ 10 लाख का खर्च")).toBe("संपत्ति कहाँ है? नंबर लिखें:\n1. नगर निगम / नगर पालिका में\n2. गाँव में");
    expect(await held.say("pata nahi")).toContain("समझ नहीं आया। संपत्ति कहाँ है?");
    expect(await held.say("20 लाख")).toContain("✅ रकम ₹20,00,000 नोट कर ली। संपत्ति कहाँ है?");
    expect(await held.say("10 लाख")).toContain("₹10,00,000 नोट कर ली।");
    expect(await held.say("gaon me")).toContain("स्टाम्प शुल्क: ₹65,000 (6.5%, गाँव)");
    expect(await held.say("nagar nigam me ho to")).toContain("स्टाम्प शुल्क: ₹95,000 (9.5%, नगर निगम / पालिका क्षेत्र)");
    expect(await world().say("kabje ke sath bandhak 10 lakh gaon me kharcha")).toContain("*कुल सरकारी खर्च: ₹73,000*");
    expect(await world().all("2", "5", "4", "2")).toContain("लोन की रकम कितनी है?");
    // Everything said at once is not asked again; a greeting leaves the questions.
    expect(await world().say("बंधक बिना कब्ज़े 1 करोड़ का खर्च")).toContain("*कुल सरकारी खर्च: ₹1,80,000*");
    expect(await world().all("EM ka stamp kitna lagega", "hi")).toBe(MENU_TEXT);
    expect(await world().all("EM ka stamp kitna lagega", "स्टाफ से बात")).toBe(STAFF_REPLY);
  });

  it("will and reconveyance are fixed; the EM limit is said; a GDA lease has to be seen first", async () => {
    const w = world();
    expect(await w.say("वसीयत का खर्च कितना")).toContain("*कुल सरकारी खर्च: ₹1,000*");
    expect(await w.say("1")).toContain("वसीयतनामे का ड्राफ्ट हम बना देंगे");
    expect(fixedDocText("reconveyance", fees)).toContain("*कुल सरकारी खर्च: ₹6,000*");
    expect(loanText("emBusiness", 500_000_000, fees)).toContain("₹10,00,000 (0.5% = ₹25,00,000, पर ₹10,00,000 से ज़्यादा नहीं लगता)");
    expect(fixedDocText("gdaPatta", fees)).toContain("Advocate Fees: ऑफिस से पता चलेगी, फ़ोन 7898475648\nस्टाम्प और पंजीयन शुल्क: कागज़ देखकर स्टाफ बताएगा।");
  });

  it("the wife or a daughter as co-owner: fixed, ₹1,100 and ₹100, for nobody else", async () => {
    const w = world();
    const t = await w.all("2", "9");
    expect(t).toContain("📋 सह-स्वामित्व का खर्च");
    expect(t).toContain("स्टाम्प शुल्क: ₹1,100 (तय)");
    expect(t).toContain("पंजीयन शुल्क: ₹100 (तय)");
    expect(t).toContain("*कुल सरकारी खर्च: ₹1,200*");
    expect(t).toContain("Advocate Fees: ऑफिस से पता चलेगी, फ़ोन 7898475648");
    expect(t).toContain("बेटे, पति या किसी और के लिए यह दर नहीं है");
    // Its draft, and the cost asked again while it is talked over.
    expect(await w.say("1")).toContain("सह-स्वामित्व विलेख");
    expect(await w.say("kitna kharcha lagega")).toContain("*कुल सरकारी खर्च: ₹1,200*");
    expect(await world().say("patni ko seh swami banane me kitna kharcha lagega")).toContain("*कुल सरकारी खर्च: ₹1,200*");
    // The same two amounts wherever the bot speaks of it.
    for (const s of [documentById("coownership")!.say!, LAW_BOOK.COOWNER.says, faqAnswer("patni ko seh swami bana sakte hai kya")!.text]) {
      expect(s).toContain(`₹${inr(COOWNER_DUTY.stamp)}`);
      expect(s).toContain(`₹${inr(COOWNER_DUTY.registration)}`);
    }
    expect(faqAnswer("patni ko seh swami bana sakte hai kya")!.topic).toBe("co-owner");
    expect(faqAnswer("sanyukt property bechni hai to kya sabke sign lagenge")!.topic).toBe("joint");
  });

  it("a son or the husband: not the co-owner's rate but the gift of a share; no place is read out of the wish", async () => {
    for (const t of ["पति का नाम मकान में जोड़ने की फीस", "पुत्र को हिस्सेदार बनाना है मकान में कितना खर्च", "bete ko seh swami banane ka kharcha", "maa ka naam zameen me add karne ki duty"]) {
      const r = await world().say(t);
      expect(r).toContain(SHARE_OF_OTHER);
      expect(r).toContain("संपत्ति कहाँ है?");
    }
    const w = world();
    expect(await w.say("bete ka naam sudamapuri wale plot me jodne ka kharcha")).toContain("सुदामापुरी (वार्ड 26)");
    expect(await w.all("1", "1", "500 sqft", "nahi", "nahi")).toContain("स्टाम्प शुल्क: ₹54,874 (6.75%, परिवार में");
    expect(await world().say("bete ko daan patra ka kharcha")).not.toContain(SHARE_OF_OTHER); // he asked for the gift himself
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
