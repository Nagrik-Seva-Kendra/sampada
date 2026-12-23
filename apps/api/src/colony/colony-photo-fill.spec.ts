import { BadRequestException, NotFoundException } from "@nestjs/common";
import { ColonyPhotoForm, type ColonyWording } from "@sampada/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decrypt } from "../whatsapp/pii-crypto.js";
import { bankName, deedAddress, isLockedPdf, joinReads, LOCKED_PDF, mapPaper, mergeSale, type PaperFile, type PaperRaw, readAadhaar, type SaleParts } from "./colony-paper.js";
import { saleChecks } from "./colony-rules.js";
import { ColonyService } from "./colony.service.js";

// Everyone here is made up; the numbers only pass the card's check digit.
const A1 = "2345 6789 0124";
const A2 = "2999 9999 0008";
/** What the reader returns for a card with both sides. */
const RAM = { name: "राम प्रसाद", fromEnglish: false, gender: "M", relation: "पुत्र", guardian: "मोहन लाल", address: "S/O: मोहन लाल, प्लाट नं. 12, आनंद विहार, लश्कर, ग्वालियर, ग्वालियर, मध्य प्रदेश - 474001", mobile: null, aadhaar: A1, pan: null };
const SITA = { name: "सीता देवी", fromEnglish: false, gender: "F", relation: "पत्नी", guardian: "राम प्रसाद", address: "आनंद विहार, लश्कर, ग्वालियर, म.प्र.", aadhaar: A2 };
const UPI = { date: "2026-10-12", amount: 50000, mode: "upi", ref: "5000 1111 2222", bank: "Punjab National Bank XX4455" };
const DD = { date: "15/10/2026", amount: "12,00,000.00", mode: "dd", ref: "डी.डी. नं. 100200", bank: "State Bank of India" };
const cards = (...buyers: object[]): PaperRaw => ({ documents: ["aadhaar"], unclearPhotos: 0, buyers: buyers as any, instalments: [] });
const EMPTY: SaleParts = { buyers: [], consideration: null, instalments: [] };

describe("what a card or a payment proof says", () => {
  it("an Aadhaar card: the deed's buyer line, address in the office's form", () => {
    const s = mapPaper(cards(RAM));
    expect(s.buyers[0]).toEqual({
      name: "राम प्रसाद",
      relation: "पुत्र",
      guardian: "मोहन लाल",
      motherName: "",
      address: "प्लाट नं. 12, आनंद विहार, लश्कर, ग्वालियर, म.प्र.",
      mobile: "",
      email: "",
      aadhaar: "234567890124",
      pan: "",
    });
    expect(s).toMatchObject({ whole: false, unclear: [], notes: [] });
  });

  it("nothing about the sale itself is taken from a card: a plot number in its address is not the plot sold", () => {
    const said: PaperRaw = { ...cards(RAM), project: "आनंद विहार", plot: { block: null, plotNo: "12" }, consideration: 50000, expensesBy: "buyer", partner: "मोहन" };
    expect(mapPaper(said)).toMatchObject({ plot: null, project: null, consideration: null, expenseBy: null, partner: null });
    // The same from the company's paper, or from what the sender typed, counts.
    expect(mapPaper({ ...said, documents: ["aadhaar", "sale_paper"] })).toMatchObject({ plot: { block: "", plotNo: "12" }, consideration: 50000, expenseBy: "BUYER", whole: true });
    // The company's paper under another name, with no card beside it, is still the company's paper.
    for (const documents of [["other"], ["map"], [], undefined]) expect(mapPaper({ ...said, documents })).toMatchObject({ plot: { plotNo: "12" }, consideration: 50000, whole: true });
    expect(mapPaper({ ...cards(RAM), plot: { plotNo: 95 as any }, consideration: "25.5 लाख", expensesBy: "seller" }, "95, कुल 25.5 लाख")).toMatchObject({ plot: { block: "", plotNo: "95" }, consideration: 2_550_000, expenseBy: "SELLER", whole: false });
  });

  it.each([
    ["2345 6789 0124", "234567890124"],
    ["२३४५ ६७८९ ०१२४", "234567890124"],
    ["2345 6789 0123", null], // one digit misread
    ["9123 4567 8901 2345", null], // the 16-digit VID
    ["XXXX XXXX 0124", "XXXXXXXX0124"],
    ["xxxxxxxx0124", "XXXXXXXX0124"],
    [null, ""],
  ])("Aadhaar %s → %s", (v, want) => expect(readAadhaar(v)).toBe(want));

  it("a misread number is asked for again, never stored; a masked one is kept and said so", () => {
    const bad = mapPaper(cards({ ...RAM, aadhaar: "2345 6789 0123" }));
    expect(bad.buyers[0]!.aadhaar).toBe("");
    expect(bad.unclear).toEqual(["क्रेता का आधार (12 अंक साफ़ नहीं)"]);
    const masked = mapPaper(cards({ ...RAM, aadhaar: "XXXX XXXX 0124" }));
    expect(masked.buyers[0]!.aadhaar).toBe("XXXXXXXX0124");
    expect(masked.notes.join()).toContain("अंतिम 4 अंक");
  });

  it("C/O, or a relation the card's gender contradicts: to be chosen, not guessed", () => {
    const co = mapPaper(cards({ ...SITA, relation: null })).buyers[0]!;
    expect(co).toMatchObject({ guardian: "राम प्रसाद", relationUnsure: true, relation: "पत्नी" });
    expect(mapPaper(cards({ ...SITA, relation: "पुत्र" })).buyers[0]).toMatchObject({ relationUnsure: true });
    expect(mapPaper(cards({ ...RAM, relation: "पत्नी" })).buyers[0]).toMatchObject({ relationUnsure: true, relation: "पुत्र" });
    expect(mapPaper(cards({ ...SITA, relation: "पुत्री" })).buyers[0]).not.toHaveProperty("relationUnsure");
    const check = saleChecks({ consideration: 1, instalments: [{ date: "2026-10-12", amount: 1, mode: "upi", ref: "" }], buyers: [co], plot: { areaSqft: null, ewFt: null, nsFt: null }, guideline: null, otherSaleOfPlot: false, plotSold: false });
    expect(check.find((c) => c.code === "relation")?.level).toBe("error");
  });

  it("an English-only card and unclear photos are pointed out; a late father keeps his स्व.", () => {
    const s = mapPaper({ ...cards({ ...RAM, fromEnglish: true, guardian: "Late Shri मोहन लाल" }), unclearPhotos: 2 });
    expect(s.notes).toEqual(["2 फ़ोटो साफ़ नहीं थी, पढ़ी नहीं गई — दोबारा साफ़ खींचकर दें।", "क्रेता का नाम / पता अंग्रेज़ी से हिंदी में लिखा है — वर्तनी जाँचें।"]);
    expect(s.buyers[0]!.guardian).toBe("स्व. श्री मोहन लाल");
  });

  it("payment proofs: date, amount, the number alone, the bank as the office writes it", () => {
    const s = mapPaper({ documents: ["payment"], buyers: [], instalments: [UPI, DD, { date: null, amount: 1000, mode: "upi" }] });
    expect(s.instalments).toEqual([
      { date: "2026-10-12", amount: 50_000, mode: "upi", ref: "500011112222", bank: "PNB BANK" },
      { date: "2026-10-15", amount: 1_200_000, mode: "dd", ref: "100200", bank: "SBI BANK" },
    ]);
    expect(s.unclear).toEqual(["भुगतान की एक किश्त की तारीख"]);
  });

  it.each([
    ["HDFC Bank Ltd.", "HDFC BANK"],
    ["icici", "ICICI BANK"],
    ["Bank of Baroda - 1234", "BANK OF BARODA"],
    ["PNB", "PNB BANK"],
    ["पंजाब नेशनल बैंक", "पंजाब नेशनल बैंक"],
    [null, ""],
  ])("bank %s → %s", (v, want) => expect(bankName(v)).toBe(want));

  it.each([
    ["मकान नं. 5, गली नं.8, लश्कर, ग्वालियर, मध्य प्रदेश, 474001", "मकान नं. 5, गली नं.8, लश्कर, ग्वालियर, म.प्र."],
    ["पता: W/O राम, वार्ड 12, VTC: Dabra, PO: Dabra, District: Gwalior, State: Madhya Pradesh, PIN Code: 475110, 9876543210", "वार्ड 12, Dabra, Gwalior, म.प्र."],
    ["ग्राम डोंगरपुर, पोस्ट पुरानी छावनी, जिला ग्वालियर-474001", "ग्राम डोंगरपुर, पोस्ट पुरानी छावनी, जिला ग्वालियर"],
    ["12, नेहरू नगर, झाँसी, उत्तर प्रदेश - 284001", "12, नेहरू नगर, झाँसी, उत्तर प्रदेश"],
    ["लश्कर", "लश्कर"],
    [null, ""],
  ])("address %s", (v, want) => expect(deedAddress(v)).toBe(want));

  it("an answer of the wrong shape says nothing, and never breaks", () => {
    for (const raw of [null, {}, { buyers: "x", instalments: {}, plot: "95" }, { buyers: [null, 5], instalments: [null] }] as any[]) expect(mapPaper(raw).buyers).toEqual([]);
  });

  it("a PDF with a password is noticed", () => {
    const pdf = (s: string): PaperFile => ({ buf: Buffer.from(`%PDF-1.6 ${s}`), mime: "application/pdf" });
    expect(isLockedPdf(pdf("/Encrypt 5 0 R"))).toBe(true);
    expect(isLockedPdf(pdf("/Root 1 0 R"))).toBe(false);
    expect(isLockedPdf({ buf: Buffer.from("/Encrypt"), mime: "image/jpeg" })).toBe(false);
  });
});

describe("putting it into the sale", () => {
  const add = (cur: SaleParts, raw: PaperRaw, note = "") => mergeSale(cur, mapPaper(raw, note));

  it("cards one after the other: a second person is added, the same person is not doubled", () => {
    const one = add(EMPTY, cards(RAM));
    const two = add(one, cards(SITA));
    expect(two.buyers.map((b) => b.name)).toEqual(["राम प्रसाद", "सीता देवी"]);
    expect(add(two, cards(RAM, SITA)).buyers).toHaveLength(2);
  });

  it("the two sides of a card sent apart, in either order, are one person", () => {
    const front = { ...RAM, relation: null, guardian: null, address: null };
    const back = { name: null, relation: "पुत्र", guardian: "मोहन लाल", address: RAM.address, aadhaar: null };
    for (const [x, y] of [[front, back], [back, front]] as const) {
      const s = add(add(EMPTY, cards(x)), cards(y));
      expect(s.buyers).toHaveLength(1);
      expect(s.buyers[0]).toMatchObject({ name: "राम प्रसाद", relation: "पुत्र", guardian: "मोहन लाल", aadhaar: "234567890124" });
      expect(s.buyers[0]!.address).toContain("आनंद विहार");
      expect(s.buyers[0]).not.toHaveProperty("relationUnsure");
    }
    // Two people without an address: a loose back side is not guessed onto one of them.
    const s = add(add(EMPTY, cards(front, { ...SITA, guardian: null, address: null })), cards({ name: null, address: "लश्कर", aadhaar: null }));
    expect(s.buyers.map((b) => b.name)).toEqual(["राम प्रसाद", "सीता देवी", ""]);
  });

  it("what someone typed stays; a difference is pointed out; a mistyped number gives way to the card's", () => {
    const typed = (b: object): SaleParts => ({ ...EMPTY, buyers: [{ ...mapPaper(cards(RAM)).buyers[0]!, ...b }] });
    const s = add(typed({ name: "राम प्रसाद शर्मा", address: "", mobile: "9876543210", aadhaar: "234567890129" }), cards(RAM));
    expect(s.buyers).toHaveLength(1);
    expect(s.buyers[0]).toMatchObject({ name: "राम प्रसाद शर्मा", mobile: "9876543210", aadhaar: "234567890124" });
    expect(s.buyers[0]!.address).toContain("आनंद विहार");
    expect(s.notes.join("\n")).toContain('फ़ोटो में नाम "राम प्रसाद" है, बिक्री में "राम प्रसाद शर्मा"');
    expect(s.notes.join("\n")).toContain("आधार नंबर फ़ोटो में अलग था — फ़ोटो वाला (अंतिम 0124)");
    expect(s.notes.join("\n")).not.toMatch(/234567890124|234567890129/);
    // Someone else's number under the very same name and father: still one person.
    expect(add(typed({ aadhaar: "299999990008" }), cards(RAM)).buyers).toMatchObject([{ aadhaar: "234567890124" }]);
  });

  it("brothers and sisters who buy together stay apart, with their numbers or without", () => {
    const kin = (name: string, relation: string, aadhaar: string | null) => ({ name, relation, guardian: "मोहन लाल", address: "लश्कर, ग्वालियर", aadhaar });
    for (const [a, b] of [["राजेश शर्मा", "राकेश शर्मा"], ["संजय", "संजीव"], ["सुनील कुमार", "सुशील कुमार"]] as const) {
      expect(add(add(EMPTY, cards(kin(a, "पुत्र", A1))), cards(kin(b, "पुत्र", A2))).buyers.map((x) => x.name)).toEqual([a, b]);
      const paper = add(EMPTY, { documents: ["sale_paper"], buyers: [kin(a, "पुत्र", null), kin(b, "पुत्र", null)] });
      const filled = add(paper, cards(kin(b, "पुत्र", A2)));
      expect(filled.buyers.map((x) => [x.name, x.aadhaar])).toEqual([[a, ""], [b, "299999990008"]]);
    }
    expect(add(add(EMPTY, cards(kin("दीपक", "पुत्र", null))), cards(kin("दीपिका", "पुत्री", null))).buyers).toHaveLength(2);
    // One card in Hindi, the paper in English: the same person.
    expect(add(add(EMPTY, cards(kin("गोपाल वर्मा", "पुत्र", null))), cards({ ...kin("Gopal Verma", "S/O", A1), guardian: "Mohan Lal" })).buyers).toMatchObject([{ name: "गोपाल वर्मा", aadhaar: "234567890124" }]);
  });

  it("a masked number is completed by the full one; husband and wife of like names stay two", () => {
    const masked = add(EMPTY, cards({ ...RAM, aadhaar: "XXXX XXXX 0124" }));
    expect(add(masked, cards(RAM)).buyers).toMatchObject([{ aadhaar: "234567890124" }]);
    const rama = { ...SITA, name: "रमा प्रसाद", aadhaar: null };
    expect(add(add(EMPTY, cards({ ...RAM, aadhaar: null })), cards(rama)).buyers).toHaveLength(2);
  });

  it("the same payment twice is one; equal UPI amounts of one day with their own numbers are two", () => {
    const pay = (...instalments: object[]): PaperRaw => ({ documents: ["payment"], buyers: [], instalments: instalments as any });
    const one = add(EMPTY, pay({ ...UPI, bank: null }));
    const again = add(one, pay(UPI));
    expect(again.instalments).toEqual([{ date: "2026-10-12", amount: 50_000, mode: "upi", ref: "500011112222", bank: "PNB BANK" }]);
    expect(add(again, pay({ ...UPI, ref: "500011119999" })).instalments).toHaveLength(2);
  });

  it("the company's whole paper replaces its lists but keeps what a card said about the same person", () => {
    const fromCards = add(EMPTY, cards(RAM, SITA));
    const paper: PaperRaw = { documents: ["sale_paper"], plot: { plotNo: "7" }, buyers: [{ name: "राम प्रसाद", relation: "पुत्र", guardian: "मोहन लाल", mobile: "98765 43210" }], consideration: 1_250_000, instalments: [DD] };
    const s = add({ ...fromCards, instalments: mapPaper({ instalments: [UPI] }).instalments }, paper);
    expect(s.buyers).toHaveLength(1);
    expect(s.buyers[0]).toMatchObject({ mobile: "9876543210", aadhaar: "234567890124" });
    expect(s.instalments).toHaveLength(1);
    expect(s.consideration).toBe(1_250_000);
  });

  it("a fifth person does not fit, and is said", () => {
    const people = ["क", "ख", "ग", "घ"].map((x, i) => ({ name: `व्यक्ति ${x.repeat(3)}`, relation: "पुत्र", guardian: `पिता ${x.repeat(3)}`, address: "लश्कर", aadhaar: ["2345 6789 0124", "2999 9999 0008", "2000 0000 1374", "3456 7890 1238"][i] }));
    const four = add(EMPTY, cards(...people));
    const s = add(four, cards({ name: "पाँचवाँ जन", relation: "पुत्र", guardian: "कोई और", address: "मुरार", aadhaar: null }));
    expect(s.buyers).toHaveLength(4);
    expect(s.notes.join()).toContain("पाँचवाँ जन छूट गया");
  });

  it("photos read one after the other before the plot is told are one sale", () => {
    const a = mapPaper(cards(RAM));
    const b = mapPaper({ documents: ["payment"], buyers: [], instalments: [UPI], plot: { plotNo: "7" } }, "7");
    expect(joinReads(a, b)).toMatchObject({ plot: { plotNo: "7" }, buyers: [{ name: "राम प्रसाद" }], instalments: [{ amount: 50_000 }], whole: false });
  });
});

// ---------- the service ----------
const TEMPLATE = `विक्रेता पक्ष - {{PARTNER}}

क्रेता पक्ष- {{BUYER_LINES}}

प्लाट क्रमांक - {{PLOT_NO}}, {{SQFT}} वर्गफुट
पूरब - {{EAST}}
पश्चिम - {{WEST}}
उत्तर - {{NORTH}}
दक्षिण - {{SOUTH}}
राशि रूपये {{AMOUNT}}/- शब्देन {{AMOUNT_WORDS}} रूपये

{{PAYMENT_LINES}}

विकास की अनुमति क्रमांक 12/2020 है। मासिक मेन्टीनेंस राशि का भुगतान क्रेता को करना होगा।
पंजीयन का खर्चा {{EXPENSE_BY}} द्वारा अदा किया गया है। इति दिनांक {{DEED_DATE}}`;
const WORDING: ColonyWording = {
  buyer: "{{TITLE}} {{NAME}} {{RELATION}} {{GUARDIAN}} (आ.नं. {{AADHAAR}})\nनिवासी - {{ADDRESS}}।",
  payments: { upi: "{{AMOUNT}}/- रूपये {{BANK}} से UPI No. {{REF}} दिनांक {{DATE}} के द्वारा।", dd: "{{AMOUNT}}/- रूपये {{BANK}} के डी.डी. क्रमांक {{REF}} दिनांक {{DATE}} के द्वारा।" },
};
const plotOf = (plotNo: string, status?: "SOLD") => ({ block: "", plotNo, ewFt: 30, nsFt: 50, areaSqft: 1500, east: "रोड", west: "रोड", north: "रोड", south: "रोड", corner: false, floor: null, status: status ?? ("AVAILABLE" as const) });
const setup = (project: object = {}) => ({
  colonySetup: 1 as const,
  project: {
    name: "सूर्या एन्क्लेव", kind: "PLOT" as const, village: "परीक्षणपुर", ward: "", surveyNos: "", aliases: "Surya Enclave", guidelineSno: null, developer: "मेसर्स सूर्या",
    partners: [{ key: "both", label: "दोनों", text: "मेसर्स सूर्या द्वारा पार्टनर श्री क ख" }], devPermissions: [], maintenanceClauses: [], guidelineRatePerSqm: 9000,
    template: TEMPLATE, templateDeedId: null, companyNumbers: ["9222222222"], hasBlocks: false, ownerOnly: true, wording: WORDING, ...project,
  },
  plots: [plotOf("7"), plotOf("8", "SOLD"), plotOf("9")],
});

function fakePrisma() {
  const t: Record<string, any[]> = {};
  let seq = 0;
  const match = (row: any, where: any = {}): boolean =>
    Object.entries(where).every(([k, v]: [string, any]) => (v && typeof v === "object" ? ("not" in v ? row[k] !== v.not : "in" in v ? v.in.includes(row[k]) : true) : row[k] === v));
  const model = (name: string, defaults: Record<string, unknown> = {}) => {
    const rows = (t[name] ??= []);
    return {
      findMany: async (a: any = {}) => rows.filter((r) => match(r, a.where)),
      findFirst: async (a: any = {}) => rows.filter((r) => match(r, a.where)).sort((x, y) => (a.orderBy?.number === "desc" ? y.number - x.number : 0))[0] ?? null,
      count: async (a: any = {}) => rows.filter((r) => match(r, a.where)).length,
      create: async (a: any) => {
        const row = { id: `${name}-${++seq}`, createdAt: new Date(), ...defaults, ...a.data };
        rows.push(row);
        return row;
      },
      update: async (a: any) => Object.assign(rows.find((r) => match(r, a.where)), a.data),
    };
  };
  return {
    t,
    colonyProject: model("colonyProject", { live: false, hasBlocks: true, ownerOnly: false, wording: {} }),
    colonyPlot: model("colonyPlot", { status: "AVAILABLE" }),
    colonySale: model("colonySale", { status: "DRAFT", deedId: null, source: "web", expenseBy: null, deedDate: null }),
    deedTemplate: model("deedTemplate"),
    membership: { findFirst: async () => ({ id: "m-owner", userId: "u-owner", organizationId: "org-1", role: "OWNER", user: { id: "u-owner", fname: "A", lname: "B" } }) },
  } as any;
}

const IMG: PaperFile = { buf: Buffer.from("photo"), mime: "image/jpeg" };
const OWNER = "919999900000";
let prisma: any;
let reader: ReturnType<typeof vi.fn>;
const logs: string[] = [];
beforeEach(() => {
  vi.stubEnv("DATA_ENC_KEY", "c".repeat(64));
  vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
  vi.stubEnv("ANTHROPIC_API_KEY", "k");
  prisma = fakePrisma();
  reader = vi.fn(async () => cards(RAM));
  logs.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
const svc = (role = "OWNER") => {
  const s = new ColonyService(prisma, { get: () => ({ userId: "u1", organizationId: "org-1", membershipId: "m", role }), set: vi.fn(), run: (fn: () => any) => fn() } as any, { extract: reader } as any);
  (s as any).log = { log: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) };
  return s;
};
const says = (raw: PaperRaw | null) => reader.mockResolvedValueOnce(raw);
const form = (f: object = {}) => ColonyPhotoForm.parse({ partnerKey: "both", ...f });

describe("the sale form filled from photos", () => {
  const start = async (project: object = {}) => {
    const { project: p } = await svc().importSetup(setup(project));
    const plots = await svc().plots(p.id);
    return { p, plot: (no: string) => plots.find((x) => x.plotNo === no)!.id };
  };

  it("cards and payment proofs of a free plot: a draft with everything they say; the rest is listed", async () => {
    const { p, plot } = await start();
    says({ documents: ["aadhaar", "payment"], buyers: [RAM, SITA], instalments: [UPI, DD] });
    const r = await svc().fillFromPhotos(p.id, { plotId: plot("7"), form: form() }, [IMG, IMG]);
    expect(r.sale).toMatchObject({ number: 1, plotLabel: "प्लाट 7", status: "DRAFT", source: "web", partnerKey: "both", consideration: 0 });
    expect(r.sale.buyers.map((b) => [b.name, b.aadhaarMasked])).toEqual([["राम प्रसाद", "XXXX0124"], ["सीता देवी", "XXXX0008"]]);
    expect(r.sale.instalments).toHaveLength(2);
    expect(r.missing).toEqual(["कुल राशि (प्रतिफल) — भुगतानों का जोड़ ₹12,50,000 है", "पंजीयन खर्च कौन देगा"]);
    // Without a price it cannot become a deed, though 0 = 0 would add up.
    expect(r.sale.checks.filter((c) => c.level === "error").map((c) => c.code)).toEqual(["incomplete"]);
    expect((await svc().plots(p.id)).find((x) => x.plotNo === "7")!.status).toBe("DRAFTED");
    // The number goes from the photo to the encrypted store: not to the page, not to a log.
    expect(JSON.stringify(r)).not.toMatch(/234567890124|299999990008/);
    expect(JSON.stringify(prisma.t.colonySale)).not.toMatch(/234567890124/);
    expect(decrypt(prisma.t.colonySale[0].buyers[0].aadhaar)).toBe("234567890124");
    expect(logs.join("\n")).not.toMatch(/राम|0124|शिव/);
  });

  it("saved as the page sends it back: the number stays, and the deed is the colony's text", async () => {
    const { p, plot } = await start();
    says({ documents: ["aadhaar", "payment"], buyers: [RAM], instalments: [UPI, DD] });
    const { sale } = await svc().fillFromPhotos(p.id, { plotId: plot("7"), form: form({ expenseBy: "SELLER", deedDate: "2026-10-15" }) }, [IMG]);
    const buyers = sale.buyers.map(({ aadhaarMasked: _a, panMasked: _p, relationUnsure: _r, ...b }) => ({ ...b, aadhaar: "", pan: "" }));
    await svc().updateSale(p.id, sale.id, { plotId: sale.plotId, partnerKey: sale.partnerKey, buyers, consideration: 1_250_000, instalments: sale.instalments, expenseBy: sale.expenseBy, deedDate: sale.deedDate });
    const d = await svc().previewDeed(p.id, sale.id);
    expect(d.blanks).toEqual([]);
    expect(d.content).toContain("क्रेता पक्ष- श्री राम प्रसाद पुत्र श्री मोहन लाल (आ.नं. XXXX XXXX 0124)\nनिवासी - प्लाट नं. 12, आनंद विहार, लश्कर, ग्वालियर, म.प्र.।");
    expect(d.content).toContain("50,000/- रूपये PNB BANK से UPI No. 500011112222 दिनांक 12.10.2026 के द्वारा।\n12,00,000/- रूपये SBI BANK के डी.डी. क्रमांक 100200 दिनांक 15.10.2026 के द्वारा।");
    expect(d.content).toContain("पंजीयन का खर्चा विक्रेता पक्ष द्वारा");
  });

  it("an open draft: what the form says now is kept, the photos fill the rest", async () => {
    const { p, plot } = await start();
    const { sale } = await svc().fillFromPhotos(p.id, { plotId: plot("7"), form: form() }, [IMG]);
    says({ documents: ["payment"], buyers: [], instalments: [DD] });
    const typed = { name: "राम प्रसाद शर्मा", relation: "पुत्र", guardian: "मोहन लाल", address: "नया पता", mobile: "9876543210" };
    const r = await svc().fillFromPhotos(p.id, { saleId: sale.id, form: form({ buyers: [typed], consideration: 1_200_000, instalments: [{ date: "2026-12-23", amount: 0, mode: "rtgs" }] }) }, [IMG]);
    expect(prisma.t.colonySale).toHaveLength(1);
    expect(r.sale.buyers).toMatchObject([{ ...typed, aadhaarMasked: "XXXX0124" }]);
    expect(r.sale).toMatchObject({ consideration: 1_200_000, instalments: [{ amount: 1_200_000, mode: "dd" }] });
    expect(r.missing).toEqual(["पंजीयन खर्च कौन देगा"]);
  });

  it("a buyer taken out of the form: the numbers stay with their people", async () => {
    const { p, plot } = await start();
    says(cards(RAM, SITA));
    const { sale } = await svc().fillFromPhotos(p.id, { plotId: plot("7"), form: form() }, [IMG]);
    const [ram, sita] = sale.buyers.map(({ aadhaarMasked: _a, panMasked: _p, ...b }, i) => ({ ...b, aadhaar: "", pan: "", storedAs: i as number | null }));
    const rest = { plotId: sale.plotId, partnerKey: "both", consideration: 1_250_000, instalments: [{ date: "2026-10-15", amount: 1_250_000, mode: "dd" as const, ref: "1" }] };
    const left = await svc().updateSale(p.id, sale.id, { ...rest, buyers: [sita!] });
    expect(left.buyers.map((b) => [b.name, b.aadhaarMasked])).toEqual([["सीता देवी", "XXXX0008"]]);
    expect(JSON.stringify(prisma.t.colonySale[0].buyers)).not.toContain("storedAs");
    // A new person in the first place does not get anyone's number.
    const two = await svc().updateSale(p.id, sale.id, { ...rest, buyers: [{ ...ram!, storedAs: null }, { ...sita!, storedAs: 0 }] });
    expect(two.buyers.map((b) => b.aadhaarMasked)).toEqual([null, "XXXX0008"]);
    // The same through more photos; an older page (no storedAs) keeps by position.
    const more = await svc().fillFromPhotos(p.id, { saleId: sale.id, form: form({ buyers: [{ ...sita!, storedAs: 1 }] }) }, [IMG]);
    expect(more.sale.buyers.map((b) => [b.name, b.aadhaarMasked])).toEqual([["सीता देवी", "XXXX0008"], ["राम प्रसाद", "XXXX0124"]]);
    const { storedAs: _s, ...plain } = ram!;
    expect((await svc().updateSale(p.id, sale.id, { ...rest, buyers: [plain] })).buyers[0]!.aadhaarMasked).toBe("XXXX0008");
  });

  it("the paper of another plot is said, a sold / taken plot and a missing one are refused before anything is read", async () => {
    const { p, plot } = await start();
    says({ documents: ["sale_paper"], plot: { plotNo: "9" }, buyers: [RAM], instalments: [] });
    const r = await svc().fillFromPhotos(p.id, { plotId: plot("7"), form: form() }, [IMG]);
    expect(r.notes[0]).toBe("कागज़ पर प्लाट 9 लिखा है, यहाँ प्लाट 7 चुना है — जाँचें।");
    reader.mockClear();
    await expect(svc().fillFromPhotos(p.id, { plotId: plot("7"), form: form() }, [IMG])).rejects.toThrow(/बिक्री #1 पहले से दर्ज/);
    await expect(svc().fillFromPhotos(p.id, { plotId: plot("8"), form: form() }, [IMG])).rejects.toThrow(/बिक चुका/);
    await expect(svc().fillFromPhotos(p.id, { form: form() }, [IMG])).rejects.toThrow(/पहले प्लाट चुनें/);
    expect(reader).not.toHaveBeenCalled();
  });

  it("unreadable, empty, locked or switched off: said plainly, nothing saved", async () => {
    const { p, plot } = await start();
    const go = (files: PaperFile[]) => svc().fillFromPhotos(p.id, { plotId: plot("7"), form: form() }, files);
    says(null);
    await expect(go([IMG])).rejects.toThrow(/पढ़ी नहीं जा सकी/);
    says({ documents: ["other"], buyers: [], instalments: [] });
    await expect(go([IMG])).rejects.toThrow(/जानकारी नहीं मिली/);
    const locked: PaperFile = { buf: Buffer.from("%PDF /Encrypt"), mime: "application/pdf" };
    await expect(go([locked])).rejects.toThrow(LOCKED_PDF);
    await expect(go([])).rejects.toThrow(/फ़ोटो नहीं मिली/);
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await expect(go([IMG])).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.t.colonySale ?? []).toHaveLength(0);
    // One locked file among others: the rest is read, the locked one said.
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    expect((await go([IMG, locked])).notes).toContain(LOCKED_PDF);
    expect(reader.mock.calls.at(-1)![0]).toHaveLength(1);
  });

  it("a project only the owner sees stays his; a made deed is not touched", async () => {
    const { p, plot } = await start();
    for (const role of ["ADMIN", "EMPLOYEE"]) await expect(svc(role).fillFromPhotos(p.id, { plotId: plot("7"), form: form() }, [IMG])).rejects.toBeInstanceOf(NotFoundException);
    const { sale } = await svc().fillFromPhotos(p.id, { plotId: plot("7"), form: form() }, [IMG]);
    prisma.t.colonySale[0].status = "DEED_CREATED";
    await expect(svc().fillFromPhotos(p.id, { saleId: sale.id, form: form() }, [IMG])).rejects.toThrow(/डीड बन चुकी है/);
  });
});

describe("photos on WhatsApp", () => {
  const two = async (surya: object = {}) => {
    await svc().importSetup(setup(surya));
    await svc().importSetup({ ...setup({ name: "FLORA CITY", aliases: "", companyNumbers: [], ownerOnly: false }), plots: [plotOf("7")] });
  };
  const text = (r: { replies: string[] } | null) => r!.replies.join("\n");

  it("the owner: a card, then the project and the plot, then the payments and the price", async () => {
    await two();
    const s = svc();
    s.startOwnerCompanyMode(OWNER);
    // A card says neither project nor plot.
    const asked = text(await s.handleCompanyFile(OWNER, [IMG], ""));
    expect(asked).toContain("फ़ोटो पढ़ ली ✅");
    expect(asked).toContain("किस प्रोजेक्ट की बिक्री है? नाम और प्लाट नंबर लिखें");
    expect(prisma.t.colonySale ?? []).toHaveLength(0);
    expect(text(await s.companyNote(OWNER, "surya enclave"))).toContain('सिर्फ़ प्लाट नंबर लिखें, जैसे "95"');
    const draft = text(await s.companyNote(OWNER, "7"));
    expect(draft).toContain("📝 सूर्या एन्क्लेव — बिक्री #1: प्लाट 7, क्रेता राम प्रसाद");
    expect(draft).toContain("• क्रेता: श्री राम प्रसाद पुत्र श्री मोहन लाल, आधार XXXX 0124, निवासी प्लाट नं. 12, आनंद विहार, लश्कर, ग्वालियर, म.प्र.");
    expect(draft).toContain("• भुगतान की किश्तें");
    expect(draft).not.toContain("234567890124");
    // The payment proofs belong to the same plot when they say so in the caption.
    says({ documents: ["payment"], buyers: [], instalments: [UPI, DD] });
    const paid = text(await s.handleCompanyFile(OWNER, [IMG, IMG], "7"));
    expect(paid).toContain("• भुगतान: ₹12,00,000 DD 100200, SBI BANK, 15.10.2026");
    expect(paid).toContain("• कुल राशि (प्रतिफल) — भुगतानों का जोड़ ₹12,50,000 है");
    expect(paid).toContain('"हाँ" लिखें');
    const priced = text(await s.companyNote(OWNER, "Haan"));
    expect(priced).toContain("राशि ₹12,50,000");
    expect(priced).not.toContain("कुल राशि (प्रतिफल)");
    expect(priced).toContain("• पंजीयन खर्च कौन देगा");
    // "हाँ" again changes nothing; a price that is told stands, though the payments come to less.
    expect(await s.companyNote(OWNER, "Haan")).toBeNull();
    says({ documents: [], buyers: [], instalments: [], consideration: 1_300_000 });
    expect(text(await s.companyNote(OWNER, "kul 13 lakh"))).toContain("किश्तों का जोड़ ₹12,50,000 कुल राशि ₹13,00,000 के बराबर नहीं");
    expect(await s.companyNote(OWNER, "haan")).toBeNull();
    expect(prisma.t.colonySale[0].consideration).toBe(1_300_000);
    says({ documents: [], buyers: [], instalments: [], consideration: 1_250_000 });
    await s.companyNote(OWNER, "nahi, 12.5 lakh");
    // What is left is typed as one would say it.
    says({ documents: [], buyers: [], instalments: [], expensesBy: "seller" });
    const done = text(await s.companyNote(OWNER, "kharcha seller dega"));
    expect(reader).toHaveBeenLastCalledWith([], "kharcha seller dega");
    expect(done).toContain("प्रोजेक्ट अभी लाइव नहीं है");
    expect(prisma.t.colonySale).toHaveLength(1);
    expect(prisma.t.colonySale[0]).toMatchObject({ source: "whatsapp", consideration: 1_250_000, expenseBy: "SELLER", partnerKey: "both" });
    expect(prisma.t.deedTemplate ?? []).toHaveLength(0);
    expect(logs.join("\n")).not.toMatch(/राम|0124|शिव|9999900000/);
  });

  it("more photos of the sale just sent need no plot number; a new person's card does", async () => {
    await two();
    const s = svc();
    s.startOwnerCompanyMode(OWNER);
    const front = { ...RAM, relation: null, guardian: null, address: null };
    says(cards(front));
    await s.handleCompanyFile(OWNER, [IMG], "Surya Enclave\n7");
    says(cards({ name: null, relation: "पुत्र", guardian: "मोहन लाल", address: RAM.address, aadhaar: A1 }));
    expect(text(await s.handleCompanyFile(OWNER, [IMG], ""))).toContain("श्री राम प्रसाद पुत्र श्री मोहन लाल, आधार XXXX 0124, निवासी");
    says({ documents: ["payment"], buyers: [], instalments: [DD] });
    expect(text(await s.handleCompanyFile(OWNER, [IMG], ""))).toContain("बिक्री #1: प्लाट 7");
    expect(prisma.t.colonySale[0].instalments).toHaveLength(1);
    // Another person: a second buyer, or another sale? Asked, with the last plot offered.
    says(cards(SITA));
    expect(text(await s.handleCompanyFile(OWNER, [IMG], ""))).toContain("क्या यह प्लाट 7 की बिक्री है?");
    expect(text(await s.companyFinish(OWNER))).toContain("क्या यह प्लाट 7 की बिक्री है?"); // "डीड बना दो" meanwhile
    expect(prisma.t.colonySale[0].buyers).toHaveLength(1);
    expect(text(await s.companyNote(OWNER, "हाँ"))).toContain("क्रेता राम प्रसाद, सीता देवी");
    // Another plot asked about since then: that one is offered, even for payments alone.
    vi.useFakeTimers({ now: Date.now() + 1000 });
    await s.handleCompany(OWNER, "9");
    says({ documents: ["payment"], buyers: [], instalments: [UPI] });
    expect(text(await s.handleCompanyFile(OWNER, [IMG], ""))).toContain("क्या यह प्लाट 9 की बिक्री है?");
    expect(prisma.t.colonySale).toHaveLength(1);
  });

  it("a sale typed first is filled by the photos that follow", async () => {
    await two();
    const s = svc();
    s.startOwnerCompanyMode(OWNER);
    expect((await s.handleCompany(OWNER, "बिक्री surya enclave 7\nक्रेता: राम प्रसाद पुत्र श्री मोहन लाल\nराशि: 12.5 लाख"))![0]).toContain("इसी बिक्री में भर जाएँगी");
    says({ documents: ["aadhaar", "payment"], buyers: [RAM], instalments: [UPI, DD] });
    const r = text(await s.handleCompanyFile(OWNER, [IMG, IMG], ""));
    expect(r).toContain("बिक्री #1: प्लाट 7, क्रेता राम प्रसाद, राशि ₹12,50,000");
    expect(r).toContain("डीड के लिए यह बाकी है:\n• पंजीयन खर्च कौन देगा");
    expect(prisma.t.colonySale).toHaveLength(1);
  });

  it("project and plot typed with the photos: nothing is asked, even when the reader misses them", async () => {
    await two();
    const s = svc();
    s.startOwnerCompanyMode(OWNER);
    expect(text(await s.handleCompanyFile(OWNER, [IMG], "Surya Enclave\n7"))).toContain("प्लाट 7, क्रेता राम प्रसाद");
    expect(reader).toHaveBeenLastCalledWith([IMG], "Surya Enclave\n7");
  });

  it("the plot asked about just before is offered, not assumed; a wrong number needs no new photo", async () => {
    await two();
    const s = svc();
    s.startOwnerCompanyMode(OWNER);
    expect((await s.handleCompany(OWNER, "surya enclave 9"))![0]).toContain("आधार और भुगतान की फ़ोटो भेजें");
    expect(text(await s.handleCompanyFile(OWNER, [IMG], ""))).toContain('क्या यह प्लाट 9 की बिक्री है? "हाँ" लिखें, या सही प्लाट नंबर।');
    expect(prisma.t.colonySale ?? []).toHaveLength(0);
    expect(text(await s.companyNote(OWNER, "77"))).toContain("प्लाट 77 प्लाट मास्टर में नहीं है। सही प्लाट नंबर लिखें");
    expect(text(await s.companyNote(OWNER, "प्लाट ९"))).toContain("प्लाट 9, क्रेता राम प्रसाद");
    // "हाँ" to the offer.
    says(cards(SITA));
    await s.handleCompany(OWNER, "surya 7");
    await s.handleCompanyFile(OWNER, [IMG], "");
    expect(text(await s.companyNote(OWNER, "haan ji"))).toContain("प्लाट 7, क्रेता सीता देवी");
  });

  it("a live colony's own number: cards, payments and words together make the deed; the owner is told", async () => {
    await two({ ownerOnly: false });
    const p = (await svc().projects()).find((x) => x.name === "सूर्या एन्क्लेव")!;
    await svc().setLive(p.id, true);
    const s = svc();
    const BOY = "919222222222";
    says({ ...cards(RAM), documents: ["aadhaar", "payment"], instalments: [UPI, DD], plot: { plotNo: "7" }, consideration: 1_250_000, expensesBy: "buyer" });
    const r = await s.handleCompanyFile(BOY, [IMG, IMG, IMG], "प्लाट 7, कुल 12.5 लाख, खर्च क्रेता");
    expect(text(r)).toContain("डीड बन गई");
    expect(r!.ownerAlert).toContain("डीड बनी — बिक्री #1, प्लाट 7");
    expect(prisma.t.deedTemplate[0].content).toContain("श्री राम प्रसाद पुत्र श्री मोहन लाल (आ.नं. XXXX XXXX 0124)");
    // Its draft is done: a later text is no longer about it.
    expect(await s.companyNote(BOY, "खर्च 5000")).toBeNull();
    // A card with only C/O: no deed by itself.
    says({ ...cards({ ...SITA, relation: null }), documents: ["aadhaar", "payment"], instalments: [UPI], plot: { plotNo: "9" }, consideration: 50_000, expensesBy: "buyer" });
    const co = await s.handleCompanyFile(BOY, [IMG], "9, 50000, खर्च क्रेता");
    expect(text(co)).toContain("• क्रेता का संबंध (पुत्र / पुत्री / पत्नी)");
    expect(co!.ownerAlert).toBeNull();
    expect(prisma.t.deedTemplate).toHaveLength(1);
  });

  it("while only the owner tests a project, its company's number is nobody", async () => {
    await two();
    expect(await svc().handleCompanyFile("919222222222", [IMG], "7")).toBeNull();
    expect(await svc().companyNote("919222222222", "7")).toBeNull();
    expect(reader).not.toHaveBeenCalled();
  });

  it("a number misread once more is not asked for when the sale has it; too many or too heavy photos are said", async () => {
    await two();
    const s = svc();
    s.startOwnerCompanyMode(OWNER);
    says(cards({ ...RAM, aadhaar: "2345 6789 0123" }));
    const first = text(await s.handleCompanyFile(OWNER, [IMG], "Surya Enclave\n7"));
    expect(first.match(/का आधार/g)).toHaveLength(1);
    expect(first).toContain("• क्रेता का आधार (12 अंक साफ़ नहीं)");
    await s.handleCompanyFile(OWNER, [IMG], "7");
    says(cards({ ...RAM, aadhaar: "2345 6789 0123" }));
    expect(text(await s.handleCompanyFile(OWNER, Array(14).fill(IMG), "7"))).not.toContain("का आधार");
    says(cards(RAM));
    expect(text(await s.handleCompanyFile(OWNER, Array(14).fill(IMG), "7"))).toContain("एक बार में 12 फ़ोटो पढ़ी जाती हैं — आख़िरी 2 दोबारा भेजें।");
    says(null);
    expect(text(await s.handleCompanyFile(OWNER, [{ ...IMG, buf: Buffer.alloc(4 * 1024 * 1024) }], "7"))).toContain("document");
  });

  it("small talk, commands and other plots are not taken for the sale's details; the wait ends after half an hour", async () => {
    vi.useFakeTimers();
    await two();
    const s = svc();
    s.startOwnerCompanyMode(OWNER);
    await s.handleCompanyFile(OWNER, [IMG], "Surya Enclave 7\n7");
    reader.mockClear();
    for (const t of ["ok", "धन्यवाद", "स्थिति", "9", "FLORA CITY 7", "बिक्री 9\nक्रेता: क पुत्र ख\nराशि: 5 लाख"]) expect(await s.companyNote(OWNER, t)).toBeNull();
    expect(reader).not.toHaveBeenCalled();
    // Photos without a plot, then "रद्द": forgotten.
    says(cards(SITA));
    (s as any).lastProject.clear();
    await s.handleCompanyFile(OWNER, [IMG], "");
    expect((s as any).waitingSale.size).toBe(1);
    expect(text(await s.companyNote(OWNER, "रद्द"))).toContain("हटा दी");
    expect((s as any).waitingSale.size).toBe(0);
    await s.handleCompanyFile(OWNER, [IMG], "");
    vi.advanceTimersByTime(30 * 60_000 + 1);
    expect((s as any).waitingSale.size).toBe(0);
  });
});

describe("the reader's request", () => {
  afterEach(() => vi.unstubAllGlobals());
  const ask = async (files: PaperFile[], note?: string, answer: object | null = { documents: ["aadhaar"], buyers: [RAM] }) => {
    const { ColonyPaperExtractor } = await import("./colony-paper.js");
    const fetch = vi.fn(async (_url: string, _init: any) => new Response(JSON.stringify({ content: [{ type: "text", text: answer ? `Here:\n${JSON.stringify(answer)}` : "no" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const x = new ColonyPaperExtractor();
    (x as any).log = { error: (m: string) => logs.push(m) };
    return { raw: await x.extract(files, note), fetch, body: fetch.mock.calls[0] ? JSON.parse(fetch.mock.calls[0][1].body) : null };
  };

  it("every photo up to twelve, a PDF as a document, the typed words as a note; other files are left out", async () => {
    const pdf: PaperFile = { buf: Buffer.from("%PDF"), mime: "application/pdf" };
    const r = await ask([...Array(11).fill(IMG), pdf, IMG], " 95, कुल 40 लाख ");
    expect(r.raw).toMatchObject({ buyers: [{ name: "राम प्रसाद" }] });
    const parts = r.body.messages[0].content;
    expect(parts.map((c: any) => c.type)).toEqual([...Array(11).fill("image"), "document", "text"]);
    expect(parts.at(-1).text).toBe("The sender's note:\n<note>\n95, कुल 40 लाख\n</note>\n\nExtract the JSON.");
    expect((await ask([{ ...IMG, mime: "image/heic" }, IMG])).body.messages[0].content).toHaveLength(2);
  });

  it("a note alone is asked; nothing at all is not; a refusal or a broken answer is null", async () => {
    expect((await ask([], "खर्च क्रेता का")).body.messages[0].content).toHaveLength(1);
    expect((await ask([], "  ")).fetch).not.toHaveBeenCalled();
    expect((await ask([IMG], "", null)).raw).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("राम 234567890124", { status: 400 })));
    const { ColonyPaperExtractor } = await import("./colony-paper.js");
    const x = new ColonyPaperExtractor();
    (x as any).log = { error: (m: string) => logs.push(m) };
    expect(await x.extract([IMG])).toBeNull();
    expect(logs).toEqual(["paper read failed 400"]);
  });
});
