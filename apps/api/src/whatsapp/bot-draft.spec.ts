import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deedDocx, draftKind, parseDraftAnswer, parseDraftCommand } from "./bot-draft.js";
import { BotDraftService, factsForModel } from "./bot-draft.service.js";
import { DraftIntakeService } from "./draft-intake.service.js";
import { OwnerAssistantService } from "./owner-assistant.service.js";

const media = new Map<string, Buffer>();
vi.mock("./wa-media.js", () => ({
  putMedia: vi.fn(async (k: string, b: Buffer) => void media.set(k, b)),
  readMedia: vi.fn(async (k: string) => {
    const b = media.get(k);
    if (!b) throw new Error("missing");
    return b;
  }),
  deleteMedia: vi.fn(async () => undefined),
}));


const CUSTOMER = "919876543210";
const OWNER = "919111111111";
const DEED = `संशोधन विलेख
(पंजीकृत विक्रय पत्र में त्रुटि सुधार)
यह संशोधन विलेख आज दिनांक ________ को ग्वालियर में प्रथम पक्ष श्री रमेश कुमार पुत्र श्री सुरेश कुमार एवं द्वितीय पक्ष श्री दिनेश कुमार पुत्र श्री रामपाल के मध्य निष्पादित किया गया।
1. मूल विक्रय पत्र ई-रजिस्ट्री क्र. MP00IGR00002026A100000000 दिनांक 29-07-2026 के अनुबंध भाग में क्रेता के पिता का नाम "रामलाल" गलत लिखा गया है, सही नाम "रामपाल" है।
2. इस विलेख से कोई नया अंतरण नहीं हो रहा है, कोई प्रतिफल नहीं दिया गया है; संपत्ति, क्षेत्रफल, चतुर्सीमा, राशि एवं अन्य सभी शर्तें मूल विक्रय पत्र अनुसार यथावत रहेंगी।
3. यह विलेख मूल विक्रय पत्र का भाग माना जाएगा।
प्रथम पक्ष ________    द्वितीय पक्ष ________
गवाह 1: नाम ________ पिता ________ पता ________
गवाह 2: नाम ________ पिता ________ पता ________`;
const ANSWER = `<DEED>\n${DEED}\n</DEED>\n<FILL>\n- निष्पादन की तारीख\n- दोनों गवाहों के नाम\n</FILL>\n<NOTES>\n- रिसाइटल में क्रेता का पता भी अलग है — नहीं बदला।\n</NOTES>`;

function sse(text: string) {
  const ev = [
    { type: "message_start", message: { usage: { input_tokens: 1200 } } },
    { type: "content_block_delta", delta: { type: "text_delta", text } },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 900 } },
  ];
  const body = ev.map((e) => `data: ${JSON.stringify(e)}\n`).join("");
  return new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(body)), c.close()) }), { status: 200 });
}

let calls: any[] = [];
beforeEach(() => {
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, level).mockImplementation((() => undefined) as never);
  vi.stubEnv("ANTHROPIC_API_KEY", "k");
  vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
  vi.stubEnv("WA_OWNER_NUMBERS", OWNER);
  calls = [];
  media.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function world(answer: string | ((n: number) => string) = ANSWER) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_u: string, init: any) => {
      calls.push(JSON.parse(init.body));
      return sse(typeof answer === "function" ? answer(calls.length) : answer);
    }),
  );
  media.set("whatsapp/org-1/old-registry.pdf", Buffer.from("%PDF-1.4 old registry"));
  const rows: any[] = [];
  const deeds: any[] = [];
  const sent: any[] = [];
  const prisma: any = {
    draftIntake: {
      findFirst: vi.fn(async ({ where }: any) => rows.find((r) => (where.id ? r.id === where.id : r.phone === where.phone && r.status === "ACTIVE")) ?? null),
      findMany: vi.fn(async () => rows.filter((r) => r.status === "SUBMITTED")),
      update: vi.fn(async ({ where, data }: any) => Object.assign(rows.find((r) => r.id === where.id), data)),
      create: vi.fn(async ({ data }: any) => {
        const r = { id: `cmrq${rows.length}xyzab1c2`, status: "ACTIVE", data: {}, needsStaff: false, ...data };
        rows.push(r);
        return r;
      }),
      count: vi.fn(async () => 0),
    },
    deedTemplate: {
      create: vi.fn(async ({ data }: any) => deeds.push(data)),
      findFirst: vi.fn(async ({ where }: any) => deeds.find((d) => d.id === where.id) ?? null),
      findMany: vi.fn(async () => []),
    },
    membership: { findFirst: vi.fn(async () => ({ userId: "u-owner" })), findMany: vi.fn(async () => []) },
    waContact: { findUnique: vi.fn(async () => null), upsert: vi.fn(async () => ({})), updateMany: vi.fn(async () => ({})) },
  };
  prisma.$unscoped = prisma; // the archive is read without a signed-in user
  const outbox: any = {
    ownerNumbers: vi.fn(async () => [OWNER]),
    alertOwners: vi.fn(async () => 1),
    inWindow: vi.fn(async () => true),
    send: vi.fn(async (m: any) => {
      sent.push(m);
      return { id: `n${sent.length}`, status: "SENT" };
    }),
  };
  const bot = new BotDraftService(prisma, outbox);
  const intake = new DraftIntakeService(
    prisma,
    { extract: vi.fn(async () => ({ isSaleDeed: true, documentType: "विक्रय पत्र", sellers: [{ name: "रमेश कुमार", relation: null }], buyers: [{ name: "दिनेश कुमार", relation: null }] })) } as any,
    {} as any,
    {} as any,
    outbox,
    { classify: async () => null } as any,
    undefined,
    bot,
  );
  const owner = new OwnerAssistantService(prisma, { create: vi.fn() } as any, {} as any, { extract: vi.fn() } as any, outbox, undefined, undefined, undefined, undefined, undefined, bot);
  const settle = () => new Promise((r) => setTimeout(r, 30));
  return {
    rows,
    deeds,
    sent,
    outbox,
    settle,
    customerFile: () => intake.handleDocument({ phone: CUSTOMER, name: "दिनेश" }, { buf: Buffer.from("%PDF-1.4 old registry"), mime: "application/pdf", key: "whatsapp/org-1/old-registry.pdf" } as any),
    customer: (t: string) => intake.handleText({ phone: CUSTOMER, name: "दिनेश" }, t),
    owner: (t: string) => owner.handle(OWNER, { type: "text", text: t } as any),
  };
}

describe("the bot drafts a correction deed (the 07-12 sanshodhan example) and the owner sends it", () => {
  it("registry PDF → 3 → संशोधन → what is wrong → submitted → draft (Word) to the owner → 'ड्राफ्ट <ref> भेजो' → customer gets it", async () => {
    const w = world();
    await w.customerFile();
    const r1 = (await w.customer("3"))!.join("\n");
    expect(r1).toContain("कौन सा दस्तावेज़");
    const r2 = (await w.customer("संशोधन विलेख बनवाना है"))!.join("\n");
    expect(r2).toContain("क्या गलत लिखा है और सही क्या होना चाहिए");
    const r3 = (await w.customer("kreta ke pita ka naam ramlal galat likha hai, sahi rampal hai"))!.join("\n");
    expect(r3).toContain("ड्राफ्ट किस भाषा में चाहिए?");
    const r4 = (await w.customer("1"))!.join("\n");
    expect(r4).toContain("अनुरोध दर्ज");
    expect(r4).toContain("दस्तावेज़: संशोधन विलेख\nभाषा: हिंदी");
    expect(r4).toContain("ड्राफ्ट तैयार करके जाँच के बाद");
    await w.settle();

    // The model saw the old registry PDF, the instruction, and was asked for a correction deed.
    expect(calls).toHaveLength(1);
    const content = calls[0].messages[0].content;
    expect(content[0]).toMatchObject({ type: "document", source: { media_type: "application/pdf" } });
    expect(content.at(-1).text).toContain("संशोधन विलेख (Correction Deed)");
    expect(content.at(-1).text).toContain("ramlal galat");
    expect(content.at(-1).text).toContain("CORRECTION DEED");
    expect(calls[0].system).toContain("PURE HINDI");

    // Owner got the Word file with blanks/notes and the commands; nothing went to the customer yet.
    const toOwner = w.sent.filter((m) => m.to === OWNER && m.document);
    expect(toOwner).toHaveLength(1);
    expect(toOwner[0].document.fileName).toMatch(/^draft-[A-Z0-9]{6}\.docx$/);
    expect(toOwner[0].text).toContain("भरना बाकी:");
    expect(toOwner[0].text).toContain("रिसाइटल में क्रेता का पता");
    expect(w.sent.some((m) => m.to === CUSTOMER && m.kind === "DRAFT")).toBe(false);
    expect(w.deeds[0]).toMatchObject({ type: "amendment-deed", aiDraftStatus: "REVIEW_PENDING", organizationId: "org-1" });

    const ref = toOwner[0].document.fileName.slice(6, 12);
    const ok = await w.owner(`ड्राफ्ट ${ref} भेजो`);
    expect(ok[0]).toContain("ग्राहक को भेज दिया");
    const toCustomer = w.sent.find((m) => m.to === CUSTOMER && m.kind === "DRAFT");
    expect(toCustomer.document.key).toBe(toOwner[0].document.key);
    expect(w.rows[0].workStatus).toBe("DRAFT_READY");
    expect((await w.owner(`ड्राफ्ट ${ref} भेजो`))[0]).toContain("पहले ही");
  });

  it("'ड्राफ्ट बदलो ...' redrafts from the current text with that change, and the new one comes to the owner", async () => {
    const w = world((n) => (n === 1 ? ANSWER : ANSWER.replace("रामपाल के मध्य", "रामपाल निवासी चंडीगढ़ के मध्य")));
    await w.customerFile();
    await w.customer("3");
    await w.customer("संशोधन विलेख");
    await w.customer("pita ka naam galat hai, sahi rampal hai");
    await w.customer("हिंदी");
    await w.settle();
    const r = await w.owner("ड्राफ्ट बदलो द्वितीय पक्ष का पता चंडीगढ़ लिखो");
    expect(r[0]).toContain("बदल रहा हूँ");
    await w.settle();
    expect(calls).toHaveLength(2);
    expect(calls[1].messages[0].content[0].text).toContain("द्वितीय पक्ष का पता चंडीगढ़ लिखो");
    expect(calls[1].messages[0].content[0].text).toContain("CURRENT DRAFT");
    expect(w.sent.filter((m) => m.to === OWNER && m.document)).toHaveLength(2);
  });

  it("'ड्राफ्ट रद्द' keeps it from the customer; a model answer with no deed tells the owner staff must draft", async () => {
    const w = world();
    await w.customerFile();
    await w.customer("3");
    await w.customer("दान पत्र");
    await w.customer("पिता अपने बेटे को प्लॉट दान कर रहे हैं");
    expect((await w.customer("1"))!.join()).toContain("अनुरोध दर्ज");
    await w.settle();
    expect((await w.owner("draft cancel"))[0]).toContain("नहीं भेजा जाएगा");
    expect((await w.owner("ड्राफ्ट भेजो"))[0]).toContain("कोई बॉट ड्राफ्ट इंतज़ार में नहीं");

    const bad = world("माफ़ कीजिए, मैं नहीं बना सका।");
    await bad.customerFile();
    await bad.customer("3");
    await bad.customer("वसीयत");
    await bad.customer("नहीं");
    await bad.customer("1");
    await bad.settle();
    expect(bad.outbox.alertOwners).toHaveBeenCalledWith(expect.stringContaining("ड्राफ्ट बॉट नहीं बना सका"));
    expect(bad.sent.some((m) => m.document)).toBe(false);
  });

  it("without the AI key nothing changes: 'other' is submitted at once for staff", async () => {
    const w = world();
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await w.customerFile();
    await w.customer("3");
    expect((await w.customer("संशोधन विलेख"))!.join()).toContain("स्टाफ आपसे जल्द संपर्क");
  });
});

describe("pieces", () => {
  it("deed kind from the customer's words", () => {
    expect(draftKind("other", "संशोधन विलेख").archiveType).toBe("amendment-deed");
    expect(draftKind("other", "registry me galti sudhar").archiveType).toBe("amendment-deed");
    expect(draftKind("other", "hak tyag").archiveType).toBe("release-deed");
    expect(draftKind("other", "दान पत्र").archiveType).toBe("gift-deed");
    expect(draftKind("other", "वसीयत").archiveType).toBe("will-deed");
    expect(draftKind("other", "मुख्तारनामा").archiveType).toBe("power-of-attorney");
    expect(draftKind("other", "किरायानामा").archiveType).toBe("lease-deed");
    expect(draftKind("sale", null).archiveType).toBe("sale-deed");
    expect(draftKind("mortgage", null).archiveType).toBe("equitable-mortgage-deed");
  });

  it("owner commands", () => {
    expect(parseDraftCommand("ड्राफ्ट AB12CD भेजो")).toEqual({ kind: "send", ref: "AB12CD" });
    expect(parseDraftCommand("draft ab12cd ok")).toEqual({ kind: "send", ref: "AB12CD" });
    expect(parseDraftCommand("ड्राफ्ट भेजो")).toEqual({ kind: "send", ref: null });
    expect(parseDraftCommand("draft cancel")).toEqual({ kind: "cancel", ref: null });
    expect(parseDraftCommand("ड्राफ्ट AB12CD रद्द")).toEqual({ kind: "cancel", ref: "AB12CD" });
    expect(parseDraftCommand("ड्राफ्ट AB12CD बदलो पिता का नाम रामपाल")).toEqual({ kind: "change", ref: "AB12CD", change: "पिता का नाम रामपाल" });
    expect(parseDraftCommand("draft bana do ramesh ka")).toBeNull();
    expect(parseDraftCommand("रमेश का ड्राफ्ट कल तक")).toBeNull();
  });

  it("answer parsing; facts for the model keep Aadhaar to 4 digits and drop file keys", async () => {
    const a = parseDraftAnswer(ANSWER)!;
    expect(a.deed.startsWith("संशोधन विलेख")).toBe(true);
    expect(a.fill).toEqual(["निष्पादन की तारीख", "दोनों गवाहों के नाम"]);
    expect(parseDraftAnswer("no deed")).toBeNull();
    // the mark of a list goes, a number of the line itself stays
    const b = parseDraftAnswer(ANSWER.replace(/<FILL>[\s\S]*?<\/FILL>/, "<FILL>\n- 11 माह का किराया\n1. पिता का नाम\n2) 2 गवाहों के नाम\n• 12.5% ब्याज\n</FILL>"))!;
    expect(b.fill).toEqual(["11 माह का किराया", "पिता का नाम", "2 गवाहों के नाम", "12.5% ब्याज"]);
    const f = factsForModel({ buyerName: "दिनेश", buyerAadhaar: "1234 5678 9012", docs: { registry: "k" }, idFiles: ["x"] });
    expect(f).toContain("XXXX XXXX 9012");
    expect(f).not.toContain("1234 5678");
    expect(f).not.toContain("registry");
    const buf = await deedDocx(DEED);
    expect(buf.subarray(0, 2).toString()).toBe("PK");
  });
});
