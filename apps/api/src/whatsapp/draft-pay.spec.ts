import { Logger } from "@nestjs/common";
import { inflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseDraftCommand } from "./bot-draft.js";
import { BotDraftService } from "./bot-draft.service.js";
import { DraftIntakeService } from "./draft-intake.service.js";
import {
  asksDraftPrice,
  asksHowToPay,
  asksMoney,
  askMoneyText,
  BAD_UPI,
  feeLine,
  isUpiId,
  isUpiNumber,
  NO_PAY,
  PAID_THANKS,
  parsePayCommand,
  payPage,
  previewText,
  qrPng,
  readDraftPay,
  readsPaid,
  upiUrl,
  withFee,
} from "./draft-pay.js";
import { DraftPayService } from "./draft-pay.service.js";
import { DraftReviewService } from "./draft-review.service.js";
import { FrontDoorService, GO_ON } from "./front-door.service.js";
import { deleteMedia } from "./wa-media.js";
import { OwnerAssistantService } from "./owner-assistant.service.js";
import { DRAFT_HOWTO, LOAN_PAPERS, PAPERS_TEXT } from "./papers.js";
import { WaOutboxService } from "./wa-outbox.service.js";
import { WhatsappService } from "./whatsapp.service.js";

const media = new Map<string, Buffer>();
vi.mock("./wa-media.js", () => ({
  putMedia: vi.fn(async (k: string, b: Buffer) => void media.set(k, b)),
  readMedia: vi.fn(async (k: string) => {
    const b = media.get(k);
    if (!b) throw new Error("missing");
    return b;
  }),
  deleteMedia: vi.fn(async (k: string) => void media.delete(k)),
}));

const UPI = "nsk.office@okbank";
const PAY = { ...NO_PAY, upi: UPI };
const NOW = new Date("2026-12-26T11:00:00Z"); // 26-12-2026, the 360th day

describe("the settings", () => {
  it("without a UPI ID nobody is asked; odd stored values never become a price", () => {
    expect(asksMoney(NO_PAY)).toBe(false);
    expect(asksMoney(PAY)).toBe(true);
    expect(asksMoney({ ...PAY, on: false })).toBe(false);
    expect(readDraftPay({ upi: UPI, price: 149, on: true, bank: " SBI " })).toMatchObject({ price: 149, upi: UPI, bank: "SBI" });
    for (const price of [-5, 0, 1.5, "x", null, 1e9]) expect(readDraftPay({ upi: UPI, price }).price).toBe(99);
    expect(readDraftPay({ upi: "javascript:alert(1)" }).upi).toBeNull();
    expect(readDraftPay(null)).toEqual(NO_PAY);
  });
  it("a UPI ID is no e-mail address", () => {
    for (const x of ["9812345678@ybl", "nsk.office@okbank", "nsk-1@ptsbi", "a_b@upi"]) expect(isUpiId(x), x).toBe(true);
    for (const x of ["nsk@gmail.com", "9812345678", "@ybl", "a b@ybl", "x@1", "nsk@ybl?am=1"]) expect(isUpiId(x), x).toBe(false);
  });
});

describe("the owner's words", () => {
  it.each([
    ["UPI 9812345678@ybl", { kind: "upi", upi: "9812345678@ybl" }],
    ["upi id: nsk.office@okbank", { kind: "upi", upi: "nsk.office@okbank" }],
    ["meri upi id nsk@okbank hai", { kind: "upi", upi: "nsk@okbank" }],
    ["मेरी यूपीआई आईडी है nsk@okbank", { kind: "upi", upi: "nsk@okbank" }],
    ["nsk@okbank", { kind: "upi", upi: "nsk@okbank" }],
    ["upi nsk@gmail.com", { kind: "badUpi" }],
    ["UPI naam Ramesh Kumar", { kind: "payee", payee: "Ramesh Kumar" }],
    ["UPI नाम: रमेश कुमार है", { kind: "payee", payee: "रमेश कुमार" }],
    ["upi me naam RAMESH KUMAR dikhega", { kind: "payee", payee: "RAMESH KUMAR" }],
    ["UPI naam Ramesh Kumar S/o Shri Mohan Lal", { kind: "payee", payee: "Ramesh Kumar S/o Shri Mohan Lal" }],
    ["ड्राफ्ट फीस 99", { kind: "price", price: 99 }],
    ["ड्राफ़्ट की फ़ीस ₹१४९ कर दो", { kind: "price", price: 149 }],
    ["draft fees 99 rs", { kind: "price", price: 99 }],
    ["draft ka charge 150 rupaye", { kind: "price", price: 150 }],
    ["ड्राफ्ट का रेट 99 है", { kind: "price", price: 99 }],
    ["99 rs per draft", { kind: "price", price: 99 }],
    ["draft 99 rs", { kind: "price", price: 99 }],
    ["draft fees band karo", { kind: "off" }],
    ["ड्राफ्ट फीस चालू", { kind: "on" }],
    ["ड्राफ्ट फीस", { kind: "show" }],
    ["draft fees kitni hai?", { kind: "show" }],
    ["खाता: नागरिक सेवा केन्द्र, SBI, 00000012345, IFSC SBIN0001234", { kind: "bank", bank: "नागरिक सेवा केन्द्र, SBI, 00000012345, IFSC SBIN0001234" }],
    ["khata hatao", { kind: "bank", bank: null }],
    ["पैसा मिला AB12CD", { kind: "paid", ref: "AB12CD" }],
    ["paisa mil gaya ab12cd", { kind: "paid", ref: "AB12CD" }],
    ["AB12CD ka paisa aa gaya hai", { kind: "paid", ref: "AB12CD" }],
    ["AB12CD ke... paisa", null],
    ["99 rs mil gaye AB12CD", { kind: "paid", ref: "AB12CD" }],
    ["payment aa gaya", { kind: "paid", ref: null }],
    ["पैसे आ गए AB12CD।", { kind: "paid", ref: "AB12CD" }],
    ["पैसा नहीं मिला AB12CD", { kind: "unpaid", ref: "AB12CD" }],
    ["paisa nahi aaya ab12cd", { kind: "unpaid", ref: "AB12CD" }],
    ["paise abhi nahi mile AB12CD", { kind: "unpaid", ref: "AB12CD" }],
  ])("%s", (t, want) => expect(parsePayCommand(t as string)).toEqual(want));
  it.each([
    "रमेश से पैसा लेना है",
    "रमेश शर्मा से 5000 मिले, खाते में डालो",
    "खाता: रमेश का नया खाता खुलवाना है",
    "draft banana hai",
    "draft 25 tareek tak",
    "ड्राफ्ट 1200 वर्गफुट वाला",
    "ड्राफ्ट AB12CD भेजो",
    "ड्राफ्ट फीस रमेश से 99 लेनी है",
    "paisa mil gaya kya",
    "Suresh ko bolo paisa mil gaya",
    "kal bank jana hai",
    "9812345678",
    "nsk@gmail.com par bhejo",
    "upi naam kya dikhega",
    "upi naam <script>",
  ])("%s is no such command", (t) => expect(parsePayCommand(t)).toBeNull());
  it("'मुफ़्त भेजो' sends without money, everything else as before", () => {
    for (const t of ["ड्राफ्ट AB12CD मुफ़्त भेजो", "ड्राफ्ट AB12CD मुफ्त भेज दो", "draft ab12cd free bhejo", "draft AB12CD muft me bhejo", "draft AB12CD bina paise bhejo", "ड्राफ्ट AB12CD बिना पैसे के भेजो", "draft AB12CD free"])
      expect(parseDraftCommand(t), t).toEqual({ kind: "send", ref: "AB12CD", free: true });
    expect(parseDraftCommand("ड्राफ्ट मुफ़्त भेजो")).toEqual({ kind: "send", ref: null, free: true });
    expect(parseDraftCommand("ड्राफ्ट AB12CD भेजो")).toEqual({ kind: "send", ref: "AB12CD" });
    expect(parseDraftCommand("draft AB12CD free me banana hai")).toBeNull();
    expect(parseDraftCommand("ड्राफ्ट AB12CD मत भेजो")).toEqual({ kind: "cancel", ref: "AB12CD" });
  });
});

describe("a customer who is asked for the fee", () => {
  it("a UPI payment's number: the day is in its first four digits; an Aadhaar-like number is never taken for one", () => {
    expect(isUpiNumber("636012345678", NOW)).toBe(true); // 26-12-2026 → 6 360
    expect(isUpiNumber("635912345678", NOW)).toBe(true); // the day before
    expect(isUpiNumber("700112345678", new Date("2027-01-01T06:00:00Z"))).toBe(true);
    expect(isUpiNumber("636512345678", new Date("2027-01-02T06:00:00Z"))).toBe(true); // 31-12-2026
    for (const n of ["412345678901", "636112345678901", "601012345678", "63601234567"]) expect(isUpiNumber(n, NOW), n).toBe(false);
  });
  it.each(["payment kar diya", "paise bhej diye hai", "₹99 भेज दिए हैं", "99 bhej diya", "पेमेंट हो गया", "Payment done", "paid", "अनुरोध AB12CD: ₹99 भेज दिए हैं", "paisa transfer kar diya bhai"])("%s = paid", (t) => expect(readsPaid(t, NOW)).toEqual({ utr: null }));
  it("the number is read; a bare 'कर दिया' only when nothing else is asked of him", () => {
    expect(readsPaid("UTR 636012345678", NOW)).toEqual({ utr: "636012345678" });
    expect(readsPaid("६३६०१२३४५६७८", NOW)).toEqual({ utr: "636012345678" });
    expect(readsPaid("payment ho gaya 412345678901", NOW)).toEqual({ utr: null });
    expect(readsPaid("कर दिया", NOW, true)).toEqual({ utr: null });
    expect(readsPaid("कर दिया", NOW)).toBeNull();
  });
  it.each(["paise kaise bheju?", "payment nahi hua", "payment fail ho gaya", "paise kal bhejunga", "412345678901", "kitne paise bhejne hai", "mera naam ramesh hai", "ho gaya kya mera draft"])("%s is not 'paid'", (t) => expect(readsPaid(t, NOW, true)).toBeNull());
  it.each(["QR fir se bhejo", "paise kaise du", "UPI id kya hai", "phone pe se ho jayega kya", "link nahi khul raha", "पैसे कहाँ भेजूँ", "account number do", "kitne paise dene hai"])("%s: the ways to pay again", (t) => expect(asksHowToPay(t)).toBe(true));
  it.each(["registry kaise hoti hai", "stamp duty kitni lagegi aur paise kaise dene hain", "namantaran kitne din me hota hai", "mera draft kab milega", "loan ki emi kaise bharu"])("%s is another question", (t) => expect(asksHowToPay(t)).toBe(false));
  it("the price of a draft alone, not of a registry", () => {
    for (const t of ["draft ka charge kitna hai", "ड्राफ्ट बनवाने के कितने पैसे लगेंगे", "drafting fees?", "draft banane ka rate"]) expect(asksDraftPrice(t), t).toBe(true);
    for (const t of ["registry ka draft aur stamp duty kitni", "draft bana do", "registry ka kharch kitna", "draft kab tak banega"]) expect(asksDraftPrice(t), t).toBe(false);
  });
});

describe("the words", () => {
  it("the fee is said where a draft is offered, and in the check list just above 'हाँ लिखें'", () => {
    expect(withFee(DRAFT_HOWTO, PAY)).toBe(`${DRAFT_HOWTO}\n${feeLine(PAY)}`);
    expect(withFee(LOAN_PAPERS, PAY)).toContain("₹99");
    expect(withFee(PAPERS_TEXT, PAY)).toBe(PAPERS_TEXT);
    const list = 'कृपया विवरण जाँचें:\nक्रेता का नाम: अ\nराशि: ₹5,00,000\n\nसही है तो "हाँ" लिखें। दोबारा भरने के लिए "बदलें" लिखें।';
    expect(withFee(list, PAY)).toBe(`कृपया विवरण जाँचें:\nक्रेता का नाम: अ\nराशि: ₹5,00,000\n\n${feeLine(PAY)}\nसही है तो "हाँ" लिखें। दोबारा भरने के लिए "बदलें" लिखें।`);
  });
  it("the request for money fits under a picture, also with a long account", () => {
    const t = askMoneyText({ ...PAY, bank: "क".repeat(300) }, "AB12CD", "विक्रय पत्र");
    expect([...t].length).toBeLessThanOrEqual(1024);
    expect(t).toMatch(/1\. यह QR[\s\S]*2\. यह लिंक[\s\S]*\/pay\/AB12CD[\s\S]*3\. इस UPI ID पर भेजें: nsk\.office@okbank[\s\S]*4\. बैंक खाते में/);
    expect(askMoneyText(PAY, "AB12CD", "विक्रय पत्र", false)).not.toContain("QR");
  });
  it("the start of his draft carries no whole Aadhaar number", () => {
    const t = previewText(`विक्रय पत्र\n\nश्री मोहन, आधार क्रमांक 4123 4567 8901, ${"शब्द ".repeat(200)}`);
    expect(t).not.toContain("4123 4567");
    expect(t).toContain("8901");
    expect(t.endsWith("...")).toBe(true);
  });
});

/** The QR's own modules back from the picture. */
function read(png: Buffer): { size: number; black: (x: number, y: number) => boolean } {
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  const size = png.readUInt32BE(16);
  let at = 8;
  const parts: Buffer[] = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + len));
    at += len + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  expect(raw.length).toBe(size * (size + 1));
  return { size, black: (x, y) => raw[y * (size + 1) + 1 + x] === 0 };
}

describe("the QR and the page", () => {
  it("a UPI app gets whom, how much and for what", () => {
    expect(upiUrl(PAY, "AB12CD")).toBe("upi://pay?pa=nsk.office@okbank&pn=Nagrik%20Seva%20Kendra&am=99.00&cu=INR&tn=Draft%20AB12CD");
  });
  it("the picture has a quiet border and the three corner squares", () => {
    const { size, black } = read(qrPng(upiUrl(PAY, "AB12CD"), 10, 4));
    expect(size % 10).toBe(0);
    for (let i = 0; i < size; i += 7) for (const [x, y] of [[i, 5], [5, i], [i, size - 5], [size - 5, i]] as const) expect(black(x, y)).toBe(false);
    for (const [x, y] of [[45, 45], [size - 45, 45], [45, size - 45]] as const) expect(black(x, y)).toBe(true);
    expect(black(size - 45, size - 45)).toBeTypeOf("boolean");
  });
  it("shows how to pay this request, at its own price", () => {
    const html = payPage({ ...PAY, bank: "SBI 00000012345" }, "AB12CD", { status: "ASKED", price: 79 });
    expect(html).toContain('href="upi://pay?pa=nsk.office@okbank&amp;pn=Nagrik%20Seva%20Kendra&amp;am=79.00');
    expect(html).toContain("₹79");
    expect(html).not.toContain("00000012345"); // the account stands in his message, not on an open page
    expect(html).toContain("wa.me/918517056224?text=");
  });
  it("the name his UPI app will show is told beforehand, in the message, on the page and to the app", () => {
    const p = { ...PAY, payee: "Ramesh Kumar" };
    expect(askMoneyText(p, "AB12CD", "विक्रय पत्र")).toContain("nsk.office@okbank (ऐप में नाम Ramesh Kumar दिखेगा)");
    const html = payPage(p, "AB12CD", { status: "ASKED", price: 99 });
    expect(html).toContain("<dt>UPI ऐप में नाम दिखेगा</dt><dd>Ramesh Kumar</dd>");
    expect(html).toContain("यही नाम दिखे तभी भेजें");
    expect(upiUrl(p, "AB12CD")).toContain("pn=Ramesh%20Kumar");
    expect(readDraftPay({ upi: UPI, payee: "<b>x" }).payee).toBeNull();
    expect(payPage({ ...PAY, payee: "Ramesh Kumar S/o Mohan" }, "AB12CD", { status: "ASKED", price: 99 })).toContain("pn=Ramesh%20Kumar%20S%2Fo%20Mohan");
    expect(readDraftPay({ upi: UPI, payee: "रमेश कुमार" }).payee).toBe("रमेश कुमार");
  });
  it("says that it is a private office's fee and where the office is, in the message and on every page", () => {
    expect(askMoneyText(PAY, "AB12CD", "विक्रय पत्र")).toContain("कार्यालय का, सरकारी फीस नहीं");
    for (const s of [null, { status: "ASKED", price: 99 }, { status: "PAID", price: 99 }] as any[]) {
      const html = payPage(PAY, "AB12CD", s);
      expect(html).toContain("निजी कार्यालय का शुल्क है, सरकारी फीस नहीं");
      expect(html).toContain('href="tel:+917898475648"');
    }
  });
  it("paid or unknown: nothing to pay is shown", () => {
    expect(payPage(PAY, "AB12CD", { status: "PAID", price: 99 })).toContain("पैसा मिल चुका है");
    for (const s of [null, { status: "PAID", price: 99 }, { status: "FREE", price: 0 }] as any[]) expect(payPage(PAY, "AB12CD", s)).not.toContain("upi://");
    expect(payPage(NO_PAY, "AB12CD", { status: "ASKED", price: 99 })).not.toContain("upi://");
  });
});

// ---------------------------------------------------------------- whole conversations

const CUSTOMER = "919000005648";
const OWNER = "919111111111";
const SECOND = "919222222222";
const DEED = `संशोधन विलेख\nयह संशोधन विलेख आज दिनांक ________ को ग्वालियर में प्रथम पक्ष श्री मुकेश पुत्र श्री सुन्दर एवं द्वितीय पक्ष श्री दिनेश पुत्र श्री रामपाल के मध्य निष्पादित किया गया।\n1. मूल विक्रय पत्र में क्रेता के पिता का नाम "रामलाल" गलत लिखा गया है, सही नाम "रामपाल" है।\n2. इस विलेख से कोई नया अंतरण नहीं हो रहा है, अन्य सभी शर्तें यथावत रहेंगी।`;

function sse(text: string) {
  const ev = [
    { type: "message_start", message: { usage: { input_tokens: 1 } } },
    { type: "content_block_delta", delta: { type: "text_delta", text } },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
  ];
  const body = ev.map((e) => `data: ${JSON.stringify(e)}\n`).join("");
  return new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(body)), c.close()) }), { status: 200 });
}

beforeEach(() => {
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, level).mockImplementation((() => undefined) as never);
  vi.stubEnv("ANTHROPIC_API_KEY", "k");
  vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
  vi.stubEnv("WA_OWNER_NUMBERS", OWNER);
  vi.stubEnv("WA_ALERT_NUMBERS", `${OWNER},${SECOND}`);
  vi.stubEnv("WA_ACCESS_TOKEN", "t");
  vi.stubEnv("WA_PHONE_NUMBER_ID", "1");
  vi.stubEnv("WA_DEBOUNCE_MS", "0");
  vi.stubEnv("WA_TAP_CHOICES", "off");
  media.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function world(o: { archive?: any[] } = {}) {
  const posts: any[] = [];
  const asks: any[] = [];
  const contacts = new Map<string, any>();
  const rows: any[] = [];
  const deeds: any[] = o.archive ?? [];
  const configs = new Map<string, any>([["org-1", { registrySlabs: [{ upTo: 5_000_000, fee: 5500 }], registryAbove: null, gdaPatta: 10_000, otherDocs: 6000 }]]);
  let pictureOk = true;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
    const u = String(url);
    if (u.includes("api.anthropic.com")) {
      asks.push(JSON.parse(init.body));
      return sse(`<DEED>\n${DEED}\n</DEED>\n<FILL>\n</FILL>\n<NOTES>\n</NOTES>`);
    }
    if (u.endsWith("/media")) return new Response(JSON.stringify(pictureOk ? { id: `file${posts.length}` } : {}), { status: pictureOk ? 200 : 500 });
    if (u.endsWith("/messages")) {
      const b = JSON.parse(init.body);
      if (b.type) posts.push(b);
      return new Response(JSON.stringify({ messages: [{ id: `w${posts.length}` }] }), { status: 200 });
    }
    if (u.includes("cdn")) return new Response(Buffer.from("picture"), { status: 200 });
    return new Response(JSON.stringify({ url: "https://cdn/x", mime_type: "image/jpeg" }), { status: 200 });
  }));
  const matches = (r: any, w: any = {}) => Object.entries(w).every(([k, v]: any) => (v && typeof v === "object" ? (v.endsWith ? String(r[k]).endsWith(v.endsWith) : v.not !== undefined ? r[k] !== v.not : true) : r[k] === v));
  const notes: any[] = [];
  const copy = (x: any) => (x ? structuredClone(x) : x);
  const prisma: any = {
    waInboundMessage: { create: async () => ({}) },
    waContact: {
      findUnique: async ({ where }: any) => contacts.get(where.phone) ?? null,
      upsert: async ({ where, create, update }: any) => {
        const c = contacts.get(where.phone);
        contacts.set(where.phone, c ? { ...c, ...update } : { gibberishStreak: 0, ...create });
      },
      update: async ({ where, data }: any) => contacts.set(where.phone, { ...(contacts.get(where.phone) ?? {}), ...data }),
      updateMany: async () => ({ count: 1 }),
    },
    waNotification: {
      create: async ({ data }: any) => {
        const n = { id: `n${notes.length + 1}`, createdAt: new Date(), ...data };
        notes.push(n);
        return n;
      },
      findMany: async ({ where }: any) => notes.filter((n) => n.toPhone === where.toPhone && n.status === where.status && n.kind === where.kind),
      findFirst: async ({ where }: any) => notes.find((n) => n.id === where.id) ?? null,
      update: async ({ where, data }: any) => Object.assign(notes.find((n) => n.id === where.id), data),
    },
    waQuestion: { count: async () => 0, findFirst: async () => null, create: async ({ data }: any) => ({ number: data.number }) },
    waLearnedAnswer: { findMany: async () => [] },
    draftIntake: {
      findFirst: async ({ where }: any) => copy([...rows].reverse().find((r) => matches(r, where)) ?? null),
      findMany: async ({ where }: any) => copy(rows.filter((r) => matches(r, where)).reverse()),
      update: async ({ where, data }: any) => copy(Object.assign(rows.find((r) => r.id === where.id), copy(data))),
      create: async ({ data }: any) => {
        const r = { id: `cmrq${rows.length}xyzab1c${rows.length + 2}`, status: "ACTIVE", workStatus: null, data: {}, needsStaff: false, deedTemplateId: null, ...copy(data) };
        rows.push(r);
        return copy(r);
      },
      count: async () => 0,
    },
    waOfficeFeeConfig: {
      findUnique: async ({ where }: any) => (configs.has(where.organizationId) ? { config: configs.get(where.organizationId) } : null),
      upsert: async ({ where, create }: any) => void configs.set(where.organizationId, create.config),
    },
    membership: { findFirst: async () => ({ userId: "u" }), findMany: async () => [] },
    get deedTemplate(): any {
      throw new Error("Tenant scope violation"); // what the real client does without a signed-in user
    },
    $unscoped: {
      deedTemplate: {
        create: async ({ data }: any) => deeds.push(data),
        findFirst: async ({ where }: any) => deeds.find((d) => matches(d, where)) ?? null,
        findMany: async ({ where }: any) => deeds.filter((d) => matches(d, where)),
      },
      deedCorrectionRequest: { create: async () => ({}) },
    },
  };
  const outbox = new WaOutboxService(prisma);
  const pay = new DraftPayService(prisma, outbox);
  const botDraft = new BotDraftService(prisma, outbox, pay);
  const extractor: any = { extract: async () => ({ isSaleDeed: true, documentType: "विक्रय पत्र", sellers: [{ name: "मुकेश", relation: null }], buyers: [{ name: "दिनेश", relation: null }], property: { propertyType: "house" } }) };
  const intake = new DraftIntakeService(prisma, extractor, {} as any, {} as any, outbox, { classify: async () => null } as any, undefined, botDraft);
  const attendance: any = { settings: async () => null, holidays: async () => [] };
  const front = new FrontDoorService(prisma, outbox, extractor, { lookup: async () => null } as any, { create: async () => ({ number: 7 }) } as any, { reply: async () => null } as any, attendance);
  const owner = new OwnerAssistantService(prisma, { openTasks: async () => [] } as any, {} as any, { extract: async (t: string) => ({ title: t, partyName: null, workType: "OTHER" }) } as any, outbox, undefined, undefined, undefined, undefined, undefined, botDraft);
  const review = new DraftReviewService(prisma, {} as any, outbox);
  const wa = new WhatsappService(prisma, intake, outbox, review, front, owner, { handle: async () => null, ownerText: async () => null, ownerButton: async () => null } as any, undefined, undefined, undefined, pay);
  let n = 0;
  const send = async (msg: any) => {
    const before = posts.length;
    await wa.handlePayload({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [{ id: `m${++n}`, ...msg }] } }] }] });
    return posts.slice(before);
  };
  const plain = (p: any) => (p.type === "text" ? p.text.body : p.type === "image" ? `[QR] ${p.image.caption ?? ""}` : p.type === "document" ? `[FILE ${p.document.filename}] ${p.document.caption ?? ""}` : `[TEMPLATE ${p.template.name}] ${p.template.components[0].parameters.map((x: any) => x.text).join(" | ")}`);
  const text = async (from: string, body: string) => (await send({ from, type: "text", text: { body } })).map((p) => ({ to: p.to, said: plain(p) }));
  const file = async (from: string, type: "image" | "document", caption?: string) => (await send({ from, type, [type]: { id: "1", mime_type: type === "image" ? "image/jpeg" : "application/pdf", caption } })).map((p) => ({ to: p.to, said: plain(p) }));
  const settle = () => new Promise((r) => setTimeout(r, 30));
  const w = {
    rows, posts, asks, deeds, contacts, notes, configs, pay, settle,
    noPictures: () => (pictureOk = false),
    customer: (t: string) => text(CUSTOMER, t),
    owner: (t: string) => text(OWNER, t),
    customerFile: (type: "image" | "document", caption?: string) => file(CUSTOMER, type, caption),
    ref: () => rows.at(-1)!.id.slice(-6).toUpperCase() as string,
    ready: async () => {
      contacts.set(OWNER, { lastInboundAt: new Date() });
      contacts.set(SECOND, { lastInboundAt: new Date() });
      await w.customerFile("document");
      await w.customer("3");
      await w.customer("संशोधन विलेख बनवाना है");
      await w.customer("kreta ke pita ka naam galat hai, sahi rampal hai");
      await w.customer("1"); // in Hindi
      await settle();
      return w.ref();
    },
  };
  return w;
}
const to = (sent: { to: string; said: string }[], phone: string) => sent.filter((s) => s.to === phone).map((s) => s.said);

describe("₹99 for a draft, from the first word to the file", () => {
  it("before the owner has written a UPI ID everything is as it was", async () => {
    const w = world();
    const ref = await w.ready();
    expect(w.posts.map((p) => JSON.stringify(p)).join("")).not.toContain("₹99");
    const sent = await w.owner(`ड्राफ्ट ${ref} भेजो`);
    expect(to(sent, CUSTOMER)[0]).toContain(`[FILE draft-${ref}.docx]`);
    expect(w.rows[0].data.draftPay).toBeUndefined();
  });

  it("the UPI ID: kept apart from the fee table, shown to him with the QR, the second number hears of it", async () => {
    const w = world();
    w.contacts.set(OWNER, { lastInboundAt: new Date() });
    w.contacts.set(SECOND, { lastInboundAt: new Date() });
    const before = structuredClone(w.configs.get("org-1"));
    const sent = await w.owner(`UPI ${UPI}`);
    expect(to(sent, OWNER)[0]).toMatch(/^\[QR\][\s\S]*NAMUNA[\s\S]*nsk\.office@okbank/);
    expect(to(sent, OWNER)[1]).toContain("₹99 चालू है");
    expect(to(sent, SECOND)[0]).toContain("यह आपने नहीं बदला तो तुरंत देखें");
    expect(w.configs.get("org-1")).toEqual(before);
    expect(w.configs.get("org-1:draft-pay")).toMatchObject({ upi: UPI, price: 99, on: true });
    expect(await w.pay.page("NAMUNA")).toContain("upi://pay?pa=nsk.office@okbank");
    expect(to(await w.owner("upi nsk@gmail.com"), OWNER)).toEqual([BAD_UPI]);
    expect(w.configs.get("org-1:draft-pay").upi).toBe(UPI);
    // The name customers will see; the same ID again keeps it, another one does not.
    expect(to(sent, OWNER)[1]).toContain("UPI नाम आपका-नाम");
    expect(to(await w.owner("UPI naam Ramesh Kumar"), OWNER)[0]).toContain("नाम दिखेगा: Ramesh Kumar");
    await w.owner(`UPI ${UPI}`);
    expect(w.configs.get("org-1:draft-pay")).toMatchObject({ upi: UPI, payee: "Ramesh Kumar" });
    await w.owner("UPI other@okbank");
    expect(w.configs.get("org-1:draft-pay")).toMatchObject({ upi: "other@okbank", payee: null });
  });

  it("asked first, then told, then the file; a correction later costs nothing more", async () => {
    const w = world();
    w.contacts.set(OWNER, { lastInboundAt: new Date() });
    await w.owner(`UPI ${UPI}`);
    await w.customerFile("document");
    await w.customer("3");
    const q = to(await w.customer("संशोधन विलेख बनवाना है"), CUSTOMER).join("\n");
    expect(q).toContain(feeLine(PAY));
    w.contacts.set(SECOND, { lastInboundAt: new Date() });
    await w.customer("kreta ke pita ka naam galat hai, sahi rampal hai");
    await w.customer("1");
    await w.settle();
    const ref = w.ref();
    expect(w.posts.filter((p) => p.to === OWNER && p.type === "document").at(-1).document.caption).toContain(`ड्राफ्ट ${ref} भेजो (पहले उससे ₹99 माँगे जाएँगे)`);

    // The owner lets it go: the customer sees how his draft begins, then the QR. No file yet.
    const asked = await w.owner(`ड्राफ्ट ${ref} भेजो`);
    const his = to(asked, CUSTOMER);
    expect(his).toHaveLength(2);
    expect(his[0]).toContain("आपके ड्राफ्ट की शुरुआत:\n\nसंशोधन विलेख");
    expect(his[1]).toMatch(new RegExp(`^\\[QR\\][\\s\\S]*₹99[\\s\\S]*/pay/${ref}[\\s\\S]*${UPI.replace(/\./g, "\\.")}`));
    expect(to(asked, OWNER)[0]).toContain("₹99 का संदेश भेज दिया");
    expect(w.rows[0].data.draftPay).toMatchObject({ status: "ASKED", price: 99 });
    expect(await w.pay.page(ref)).toContain("am=99.00");

    // He asks how; he asks where it stands; he says he has paid.
    expect(to(await w.customer("paise kaise bheju bhai"), CUSTOMER)[0]).toMatch(/^\[QR\]/);
    expect(to(await w.customer("3"), CUSTOMER)[0]).toContain(`${ref} — ड्राफ्ट तैयार है, ₹99 आते ही`);
    const said = await w.customer("payment kar diya, UTR 636012345678");
    expect(to(said, CUSTOMER)).toEqual([PAID_THANKS]);
    for (const o of [OWNER, SECOND]) expect(to(said, o)[0]).toMatch(new RegExp(`पैसा मिला ${ref}`));
    // Saying it again does not ring the owner again, and never sends the file.
    const again = await w.customer("payment kar diya");
    expect(to(again, OWNER)).toEqual([]);
    expect(w.posts.some((p) => p.to === CUSTOMER && p.type === "document")).toBe(false);
    expect(to(await w.owner(`ड्राफ्ट ${ref} भेजो`), CUSTOMER)).toEqual([]);

    // The owner has seen it in his account.
    const done = await w.owner(`पैसा मिला ${ref}`);
    expect(to(done, CUSTOMER)[0]).toContain(`[FILE draft-${ref}.docx]`);
    expect(to(done, OWNER)).toEqual([expect.stringContaining("₹99 मिलना दर्ज"), expect.stringContaining("ग्राहक को भेज दिया")]);
    expect(await w.pay.page(ref)).toContain("पैसा मिल चुका है");
    expect(to(await w.owner(`पैसा मिला ${ref}`), OWNER)[0]).toContain("पहले ही दर्ज");
    expect(to(await w.owner("ड्राफ्ट फीस"), OWNER)[0]).toContain("इस महीने मिला: ₹99 (1 ड्राफ्ट)");

    // A correction: the new draft goes without a second fee.
    await w.owner(`ड्राफ्ट ${ref} बदलो पिता का नाम अंतराम लिखो`);
    await w.settle();
    expect(w.asks.at(-1).messages[0].content.at(-1).text).toContain("CURRENT DRAFT:");
    expect(w.rows[0].data.draftPay.status).toBe("PAID");
    expect(w.posts.at(-1).document?.caption ?? "").not.toContain("माँगे जाएँगे");
    expect(to(await w.owner(`ड्राफ्ट ${ref} भेजो`), CUSTOMER)[0]).toContain(`[FILE draft-${ref}.docx]`);
  });

  it("the screenshot goes to the owner as a picture and is not kept, nor taken for a new request", async () => {
    const w = world();
    const ref = await w.ready();
    await w.owner(`UPI ${UPI}`);
    await w.owner(`ड्राफ्ट ${ref} भेजो`);
    vi.mocked(deleteMedia).mockClear();
    const sent = await w.customerFile("image");
    expect(to(sent, CUSTOMER)).toEqual([PAID_THANKS]);
    expect(to(sent, OWNER)[0]).toMatch(new RegExp(`^\\[QR\\] 💰 अनुरोध ${ref}: [\\s\\S]*यह फ़ोटो भेजी[\\s\\S]*पैसा मिला ${ref}`));
    expect(deleteMedia).toHaveBeenCalledTimes(1);
    expect(w.rows).toHaveLength(1);
    // Not seen in the account: he is asked for the number, and can send it.
    expect(to(await w.owner(`पैसा नहीं मिला ${ref}`), CUSTOMER)[0]).toContain("नहीं दिखे");
    expect(w.rows[0].data.draftPay.status).toBe("ASKED");
    expect(to(await w.customer("636012345678"), OWNER)[0]).toContain("UTR: 636012345678");
  });

  it("a closed window of the owner: the picture is kept with the message, for sending again", async () => {
    const w = world();
    const ref = await w.ready();
    await w.owner(`UPI ${UPI}`);
    await w.owner(`ड्राफ्ट ${ref} भेजो`);
    w.contacts.set(SECOND, { lastInboundAt: new Date(Date.now() - 30 * 3600_000) });
    vi.mocked(deleteMedia).mockClear();
    await w.customerFile("image");
    const n = w.notes.filter((x) => x.toPhone === SECOND).at(-1);
    expect(n).toMatchObject({ status: "PENDING", kind: "ALERT" });
    expect(n.template.document).toMatchObject({ key: expect.stringMatching(/^whatsapp\//), fileName: `payment-${ref}.jpg` });
    expect(deleteMedia).not.toHaveBeenCalled();
  });

  it("a photo WhatsApp does not take as a picture still reaches the owner, as a file", async () => {
    const w = world();
    const ref = await w.ready();
    await w.owner(`UPI ${UPI}`);
    await w.owner(`ड्राफ्ट ${ref} भेजो`);
    w.noPictures();
    vi.mocked(deleteMedia).mockClear();
    await w.customerFile("image");
    expect(w.notes.filter((x) => x.toPhone === OWNER).at(-1)).toMatchObject({ kind: "ALERT", body: expect.stringContaining(`पैसा मिला ${ref}`), template: { document: { fileName: `payment-${ref}.jpg` } } });
    expect(deleteMedia).not.toHaveBeenCalled();
  });

  it("'मुफ़्त भेजो' and 'फीस बंद' send at once; a cancelled draft asks for nothing any more", async () => {
    const w = world();
    const ref = await w.ready();
    await w.owner(`UPI ${UPI}`);
    expect(to(await w.owner(`ड्राफ्ट ${ref} मुफ़्त भेजो`), CUSTOMER)[0]).toContain("[FILE");
    expect(w.rows[0].data.draftPay.status).toBe("FREE");
    const x = world();
    const r2 = await x.ready();
    await x.owner(`UPI ${UPI}`);
    await x.owner(`ड्राफ्ट ${r2} भेजो`);
    await x.owner(`ड्राफ्ट ${r2} रद्द`);
    expect(await x.pay.page(r2)).not.toContain("upi://");
    const y = world();
    const r3 = await y.ready();
    await y.owner(`UPI ${UPI}`);
    await y.owner("ड्राफ्ट फीस बंद");
    expect(to(await y.owner(`ड्राफ्ट ${r3} भेजो`), CUSTOMER)[0]).toContain("[FILE");
  });

  it("outside his 24 hours a notice with the price goes; the QR as soon as he writes", async () => {
    const w = world();
    const ref = await w.ready();
    await w.owner(`UPI ${UPI}`);
    w.contacts.set(CUSTOMER, { ...w.contacts.get(CUSTOMER), lastInboundAt: new Date(Date.now() - 30 * 3600_000), state: null });
    const sent = await w.owner(`ड्राफ्ट ${ref} भेजो`);
    expect(to(sent, CUSTOMER)).toEqual([expect.stringMatching(/^\[TEMPLATE request_status_update\].*₹99/)]);
    expect(to(sent, OWNER)[0]).toContain("उसके लिखते ही ₹99 का QR");
    const his = to(await w.customer("hello"), CUSTOMER);
    expect(his.at(-2)).toContain("आपके ड्राफ्ट की शुरुआत");
    expect(his.at(-1)).toMatch(/^\[QR\]/);
    expect(to(await w.customer("ok"), CUSTOMER).join()).not.toContain("[QR]");
  });

  it("no picture could be sent: the same words without the QR line", async () => {
    const w = world();
    const ref = await w.ready();
    await w.owner(`UPI ${UPI}`);
    w.noPictures();
    const his = to(await w.owner(`ड्राफ्ट ${ref} भेजो`), CUSTOMER);
    expect(his.at(-1)).toContain("1. यह लिंक खोल कर");
    expect(his.at(-1)).not.toContain("QR");
  });

  it("the price of a draft is told to whoever asks, only once a fee is set", async () => {
    const w = world();
    w.contacts.set(OWNER, { lastInboundAt: new Date() });
    expect(to(await w.customer("draft ka charge kitna hai"), CUSTOMER).join()).not.toContain("₹99");
    await w.owner(`UPI ${UPI}`);
    expect(to(await w.customer("draft ka charge kitna hai"), CUSTOMER)[0]).toContain(feeLine(PAY));
    // In the middle of a request: told, and the request goes on where it was.
    const x = world();
    await x.ready();
    await x.owner(`UPI ${UPI}`);
    await x.customer("daan patra banwana hai");
    await x.customerFile("document");
    expect(to(await x.customer("draft ka charge kitna hai"), CUSTOMER)).toEqual([feeLine(PAY), GO_ON]);
  });

  it("somebody who owes nothing: his words and photos go their usual way", async () => {
    const w = world();
    w.contacts.set(OWNER, { lastInboundAt: new Date() });
    await w.owner(`UPI ${UPI}`);
    expect(to(await w.customer("payment kar diya"), CUSTOMER).join()).not.toContain(PAID_THANKS);
    await w.customerFile("image");
    expect(w.rows).toHaveLength(1); // a new request, as before
    expect(to(await w.owner("paisa mil gaya bhaiya"), OWNER).join()).not.toContain("BHAIYA");
  });
});

describe("the office's archive in the bot's drafts", () => {
  const long = (what: string) => `${what}\n${"विक्रेता एवं क्रेता के मध्य यह विलेख निष्पादित किया गया। ".repeat(40)}`;
  it("one old deed of the same kind of property is shown to the model, masked; the draft is kept for the owner's changes", async () => {
    const base = { organizationId: "org-1", type: "amendment-deed", status: "active", aiDraftStatus: null, starterSourceId: null };
    const w = world({ archive: [{ id: "a", title: "प्लाट नं. 47", content: long("भूखण्ड"), ...base }, { id: "b", title: "मकान नं. 5", content: long("मकान श्री रामेश्वर दयाल पुत्र श्री किशोरी लाल"), ...base }, { id: "c", title: "मकान", content: long("मकान"), ...base, organizationId: "org-2" }] });
    await w.ready();
    const said = w.asks[0].messages[0].content.map((c: any) => c.text ?? "").join("\n");
    expect(said.match(/ARCHIVE EXAMPLE/g)).toHaveLength(1);
    expect(said).toContain("ARCHIVE EXAMPLE (amendment-deed, personal details masked):\nमकान");
    expect(said).not.toContain("रामेश्वर");
    expect(w.deeds.at(-1)).toMatchObject({ organizationId: "org-1", aiDraftStatus: "REVIEW_PENDING", content: expect.stringContaining("संशोधन विलेख") });
  });
});
