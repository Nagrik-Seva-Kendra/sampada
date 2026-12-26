import { ForbiddenException, Logger, NotFoundException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseDraftCommand } from "./bot-draft.js";
import { BotDraftService } from "./bot-draft.service.js";
import { DraftIntakeService } from "./draft-intake.service.js";
import { NO_PAY } from "./draft-pay.js";
import { DraftPayService } from "./draft-pay.service.js";
import { DraftReviewService } from "./draft-review.service.js";
import { FrontDoorService } from "./front-door.service.js";
import { MunshiOrderController } from "./munshi-order.controller.js";
import { MUNSHI_DRAFT, munshiRefIn, NO_SUCH_DRAFT, NOT_NOW, orderedText, OTHERS_DRAFT } from "./munshi-order.js";
import { MunshiOrderService } from "./munshi-order.service.js";
import { documentById, DOCUMENTS } from "./documents.js";
import { OwnerAssistantService } from "./owner-assistant.service.js";
import { SelfCheckService } from "./self-check.service.js";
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

const REF = "K7QM2XWPZ4";
const SAYS = `नमस्ते, मुंशी जी ने मेरा ड्राफ्ट बनाया है: किरायानामा। पूरा ड्राफ्ट चाहिए।\nड्राफ्ट नंबर: NSK-M-${REF}`;
const DEED = `किरायानामा\nभवन स्वामी - श्री मोहन लाल पुत्र श्री सोहन लाल (आ.नं. XXXX XXXX 4821)\nनिवासी - 12, गोकुल नगर, रामपुर\nकिरायेदार - श्री राजेश पुत्र श्री रामपाल\n1. यह कि, उक्त दुकान 11 माह के लिए रूपये 8,000/- प्रतिमाह पर दी जाती है।\nइति दिनांक ________`;
const DRAFT = { ref: REF, kind: "rent", lang: "hi", title: "किरायानामा", deed: DEED, fill: ["दस्तख़त की तारीख"], notes: ["जमानत राशि नहीं बताई"], said: "दुकान 11 महीने के लिए 8000 में देनी है, मेरा आधार 2345 6789 0124 है" };

describe("the number of a draft in a message", () => {
  it.each([
    [SAYS, REF],
    [`nsk-m-${REF.toLowerCase()}`, REF],
    [`Draft number: NSK-M-${REF}.`, REF],
    ["NSK-gwalior-844-k3x-SP-a1500f-c-z7q", null],
    [`NSK-M-${REF}9`, null],
    ["NSK-M-K7QM2", null],
    ["NSK-M-O0I1K7QM2X", null],
    ["मुंशी जी से ड्राफ्ट बनवाना है", null],
  ])("%s", (t, ref) => expect(munshiRefIn(t as string)).toBe(ref));
});

describe("what the app's server brings", () => {
  it("only a paper that this bot knows, with a text", () => {
    expect(MUNSHI_DRAFT.safeParse(DRAFT).success).toBe(true);
    expect(MUNSHI_DRAFT.safeParse({ ...DRAFT, kind: "other", title: "मेला समिति का पत्र" }).success).toBe(true);
    for (const bad of [{ kind: "bomb" }, { lang: "ta" }, { deed: "" }, { ref: "x" }, { deed: 5 }, { fill: "all" }]) expect(MUNSHI_DRAFT.safeParse({ ...DRAFT, ...bad }).success, JSON.stringify(bad)).toBe(false);
    expect(MUNSHI_DRAFT.parse({ ...DRAFT, fill: ["", " a ", ...Array(40).fill("b")] }).fill).toHaveLength(20);
  });
  it("the customer hears what comes next, for every paper", () => {
    const pay = { ...NO_PAY, upi: "nsk@okbank" };
    for (const d of DOCUMENTS) {
      const t = orderedText(documentById(d.id)!, "en", "AB12CD", pay);
      expect(t).toContain(d.hindi);
      expect(t).toContain("₹99 का QR");
      expect(t).not.toMatch(/undefined|null|\s{3,}/);
    }
    expect(orderedText(documentById("rent")!, "hi", "AB12CD", null)).not.toContain("₹");
  });
});

// ---------------------------------------------------------------- whole conversations

const CUSTOMER = "919000005648";
const OTHER = "919000007777";
const OWNER = "919111111111";

beforeEach(() => {
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, level).mockImplementation((() => undefined) as never);
  vi.stubEnv("ANTHROPIC_API_KEY", "k");
  vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
  vi.stubEnv("WA_OWNER_NUMBERS", OWNER);
  vi.stubEnv("WA_ALERT_NUMBERS", OWNER);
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

function world(o: { upi?: boolean } = {}) {
  const posts: any[] = [];
  const asked: { url: string; body: any }[] = []; // of the app's server
  const ai: any[] = [];
  const contacts = new Map<string, any>([[OWNER, { lastInboundAt: new Date() }]]);
  const rows: any[] = [];
  const deeds: any[] = [];
  const configs = new Map<string, any>(o.upi === false ? [] : [["org-1:draft-pay", { upi: "nsk@okbank", price: 99, on: true }]]);
  let app: "brings" | "none" | "down" | "forgets" | "wrong" = "brings";
  let draft: any = DRAFT;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
    const u = String(url);
    if (u.includes("/api/munshi/drafts/")) {
      const body = JSON.parse(init.body);
      asked.push({ url: u, body });
      if (app === "down") throw new TypeError("fetch failed");
      if (app === "none") return new Response("{}", { status: 404 });
      if (app !== "forgets") orders.receive({ nonce: body.nonce, draft: app === "wrong" ? { ...draft, ref: "AAAAAAAAAA" } : draft });
      return new Response("{}", { status: app === "forgets" ? 502 : 200 });
    }
    if (u.includes("api.anthropic.com")) {
      ai.push(JSON.parse(init.body));
      if (ai.length <= failing) return new Response("busy", { status: 529 });
      const text = `<DEED>\n${DEED.replace("राजेश", "राजेश कुमार")}\n</DEED>\n<FILL>\n</FILL>\n<NOTES>\n</NOTES>`;
      const ev = [{ type: "message_start", message: { usage: { input_tokens: 1 } } }, { type: "content_block_delta", delta: { type: "text_delta", text } }, { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }];
      const body2 = ev.map((e) => `data: ${JSON.stringify(e)}\n`).join("");
      return new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(body2)), c.close()) }), { status: 200 });
    }
    if (u.endsWith("/media")) return new Response(JSON.stringify({ id: `file${posts.length}` }), { status: 200 });
    if (u.endsWith("/messages")) {
      const b = JSON.parse(init.body);
      if (b.type) posts.push(b);
      return new Response(JSON.stringify({ messages: [{ id: `w${posts.length}` }] }), { status: 200 });
    }
    if (u.includes("cdn")) return new Response(Buffer.from("picture"), { status: 200 });
    return new Response(JSON.stringify({ url: "https://cdn/x", mime_type: "image/jpeg" }), { status: 200 });
  }));
  let failing = 0;
  const matches = (r: any, w: any = {}) =>
    Object.entries(w).every(([k, v]: any) => (v && typeof v === "object" ? (v.path ? r[k]?.[v.path[0]] === v.equals : v.endsWith ? String(r[k]).endsWith(v.endsWith) : v.not !== undefined ? r[k] !== v.not : true) : r[k] === v));
  const copy = (x: any) => (x ? structuredClone(x) : x);
  const notes: any[] = [];
  const prisma: any = {
    waInboundMessage: { create: async () => ({}) },
    waContact: {
      findUnique: async ({ where }: any) => contacts.get(where.phone) ?? null,
      upsert: async ({ where, create, update }: any) => void contacts.set(where.phone, contacts.has(where.phone) ? { ...contacts.get(where.phone), ...update } : { gibberishStreak: 0, ...create }),
      update: async ({ where, data }: any) => contacts.set(where.phone, { ...(contacts.get(where.phone) ?? {}), ...data }),
      updateMany: async ({ where, data }: any) => void contacts.set(where.phone, { ...(contacts.get(where.phone) ?? {}), ...data }),
    },
    waNotification: {
      create: async ({ data }: any) => (notes.push({ id: `n${notes.length + 1}`, createdAt: new Date(), ...data }), notes.at(-1)),
      findMany: async () => [],
      findFirst: async () => null,
    },
    waQuestion: { count: async () => 0, findFirst: async () => null },
    waLearnedAnswer: { findMany: async () => [] },
    draftIntake: {
      findFirst: async ({ where }: any) => copy([...rows].reverse().find((r) => matches(r, where)) ?? null),
      findMany: async ({ where }: any) => copy(rows.filter((r) => matches(r, where)).reverse()),
      update: async ({ where, data }: any) => copy(Object.assign(rows.find((r) => r.id === where.id), copy(data))),
      create: async ({ data }: any) => {
        const r = { id: `cmrq${rows.length}xyzab1c${rows.length + 2}`, status: "ACTIVE", workStatus: null, data: {}, deed: null, documentKey: null, needsStaff: false, deedTemplateId: null, closedAt: null, ...copy(data) };
        rows.push(r);
        return copy(r);
      },
      count: async () => 0,
    },
    waOfficeFeeConfig: { findUnique: async ({ where }: any) => (configs.has(where.organizationId) ? { config: configs.get(where.organizationId) } : null), upsert: async () => undefined },
    membership: { findFirst: async () => ({ userId: "u" }), findMany: async () => [] },
    $unscoped: {
      deedTemplate: {
        create: async ({ data }: any) => deeds.push(data),
        findFirst: async ({ where }: any) => deeds.find((d) => matches(d, where)) ?? null,
        findMany: async () => [],
      },
    },
  };
  const outbox = new WaOutboxService(prisma);
  const pay = new DraftPayService(prisma, outbox);
  const botDraft = new BotDraftService(prisma, outbox, pay);
  const orders = new MunshiOrderService(prisma, outbox, botDraft, pay);
  const extractor: any = { extract: async () => null };
  const intake = new DraftIntakeService(prisma, extractor, {} as any, {} as any, outbox, { classify: async () => null } as any, undefined, botDraft);
  const attendance: any = { settings: async () => null, holidays: async () => [] };
  const front = new FrontDoorService(prisma, outbox, extractor, { lookup: async () => null } as any, { create: async () => ({ number: 7 }) } as any, { reply: async () => null } as any, attendance);
  const owner = new OwnerAssistantService(prisma, { openTasks: async () => [] } as any, {} as any, { extract: async (t: string) => ({ title: t, partyName: null, workType: "OTHER" }) } as any, outbox, undefined, undefined, undefined, undefined, undefined, botDraft);
  const review = new DraftReviewService(prisma, {} as any, outbox);
  const wa = new WhatsappService(prisma, intake, outbox, review, front, owner, { handle: async () => null, ownerText: async () => null, ownerButton: async () => null } as any, undefined, undefined, undefined, pay, orders);
  let n = 0;
  const send = async (msg: any) => {
    const before = posts.length;
    await wa.handlePayload({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [{ id: `m${++n}`, ...msg }] } }] }] });
    await new Promise((r) => setTimeout(r, 30));
    return posts.slice(before).map((p) => ({ to: p.to, said: p.type === "text" ? p.text.body : p.type === "image" ? `[QR] ${p.image.caption ?? ""}` : p.type === "document" ? `[FILE ${p.document.filename}] ${p.document.caption ?? ""}` : `[TEMPLATE]` }));
  };
  return {
    rows, asked, ai, deeds, notes, contacts, orders, botDraft,
    app: (how: typeof app, d: any = DRAFT) => ((app = how), (draft = d)),
    busyAi: (k: number) => (failing = k),
    says: (from: string, body: string) => send({ from, type: "text", text: { body } }),
    photo: (from: string, caption?: string) => send({ from, type: "image", image: { id: `photo${n}`, mime_type: "image/jpeg", caption } }),
    ref: () => rows.at(-1)!.id.slice(-6).toUpperCase() as string,
  };
}
const to = (sent: { to: string; said: string }[], phone: string) => sent.filter((s) => s.to === phone).map((s) => s.said);

describe("a draft of the app, from its number to the Word file", () => {
  it("number → the office gets the whole draft → ₹99 → the file", async () => {
    const w = world();
    const sent = await w.says(CUSTOMER, SAYS);
    expect(w.asked).toHaveLength(1);
    expect(w.asked[0]!.url).toBe(`https://api.mpe-registry.com/api/munshi/drafts/${REF}/send`);
    expect(w.asked[0]!.body.nonce).toMatch(/^[\w-]{32}$/);
    expect(w.ai).toHaveLength(0); // it is written already
    const ref = w.ref();
    const [said] = to(sent, CUSTOMER);
    expect(said).toContain("मुंशी जी का बनाया ड्राफ्ट मिल गया: किरायानामा, हिंदी");
    expect(said).toContain(`अनुरोध नंबर: ${ref}`);
    expect(said).toContain("₹99 का QR");
    expect(said).toContain("अभी कुछ नहीं देना है");
    const [office] = to(sent, OWNER);
    expect(office).toContain(`[FILE draft-${ref}.docx] 📲 ऐप में मुंशी जी ने ड्राफ्ट बनाया — अनुरोध ${ref} (किरायानामा, हिंदी)`);
    expect(office).toContain("ग्राहक ने बताया था: दुकान 11 महीने के लिए 8000 में देनी है, मेरा आधार XXXX XXXX 0124 है");
    expect(office).toContain("• दस्तख़त की तारीख");
    expect(office).toContain("• जमानत राशि नहीं बताई");
    expect(office).toContain(`ड्राफ्ट ${ref} भेजो (पहले उससे ₹99 माँगे जाएँगे)`);
    expect(w.rows[0]).toMatchObject({ phone: CUSTOMER, status: "SUBMITTED", workStatus: "NEW", organizationId: "org-1", data: { deedType: "other", docKind: "rent", draftLang: "hi", munshiRef: REF, botDraft: { status: "AWAITING_OWNER", doc: "rent" } } });
    expect(JSON.stringify(w.rows[0])).not.toContain("2345 6789 0124");
    expect(w.deeds[0]).toMatchObject({ content: DEED, type: "lease-deed", organizationId: "org-1", createdByName: "मुंशी जी (ऐप)" });

    expect(to(await w.says(OWNER, `ड्राफ्ट ${ref} भेजो`), CUSTOMER).join("\n")).toMatch(/आपके ड्राफ्ट की शुरुआत[\s\S]*\[QR\][\s\S]*₹99/);
    const paid = await w.says(OWNER, `पैसा मिला ${ref}`);
    expect(to(paid, CUSTOMER)[0]).toContain(`[FILE draft-${ref}.docx]`);
    expect(to(paid, CUSTOMER)[0]).toContain("आगे क्या करें");
  });

  it("the photos for the check join the request, some hours later too; the owner is told once", async () => {
    const w = world();
    await w.says(CUSTOMER, SAYS);
    const ref = w.ref();
    const one = await w.photo(CUSTOMER);
    expect(to(one, CUSTOMER)[0]).toContain(`यह अनुरोध ${ref} में जोड़ दिया`);
    expect(to(one, OWNER)[0]).toContain(`ड्राफ्ट ${ref} बदलो नए पन्नों के हिसाब से`);
    w.rows[0].data.submittedAt = Date.now() - 5 * 3600_000;
    const two = await w.photo(CUSTOMER);
    expect(to(two, CUSTOMER)[0]).toContain("पन्ना 2");
    expect(to(two, OWNER)).toEqual([]);
    expect(w.rows).toHaveLength(1);
    // The owner has them taken into the draft: the text of the app and both pages go to the model.
    for (const k of w.rows[0].data.extraDocs) media.set(k, Buffer.from("picture"));
    await w.says(OWNER, `ड्राफ्ट ${ref} बदलो नए पन्नों के हिसाब से`);
    const content = w.ai[0].messages[0].content;
    expect(content.filter((c: any) => c.type === "image")).toHaveLength(2);
    expect(content.at(-1).text).toContain("CURRENT DRAFT:\nकिरायानामा");
    expect(w.rows[0].data.botDraft.status).toBe("AWAITING_OWNER");
  });

  it("the same number again tells how it stands; from another phone it is not given out", async () => {
    const w = world();
    await w.says(CUSTOMER, SAYS);
    const ref = w.ref();
    expect(to(await w.says(CUSTOMER, SAYS), CUSTOMER)[0]).toContain("जाँच हो रही है");
    expect(to(await w.says(OTHER, SAYS), OTHER)).toEqual([OTHERS_DRAFT]);
    await w.says(OWNER, `ड्राफ्ट ${ref} भेजो`);
    expect(to(await w.says(CUSTOMER, SAYS), CUSTOMER)[0]).toContain("[QR]");
    await w.says(OWNER, `पैसा मिला ${ref}`);
    expect(to(await w.says(CUSTOMER, SAYS), CUSTOMER)[0]).toContain("भेजा जा चुका है");
    expect(w.asked).toHaveLength(1);
    expect(w.rows).toHaveLength(1);
  });

  it("in the middle of other questions the number is still the order", async () => {
    const w = world();
    await w.says(CUSTOMER, "2");
    expect(to(await w.says(CUSTOMER, SAYS), CUSTOMER)[0]).toContain("मुंशी जी का बनाया ड्राफ्ट मिल गया");
  });

  it("no UPI ID yet: no fee is spoken of, and the owner's word sends the file at once", async () => {
    const w = world({ upi: false });
    const sent = await w.says(CUSTOMER, SAYS);
    expect(to(sent, CUSTOMER)[0]).not.toContain("₹");
    expect(to(await w.says(OWNER, `ड्राफ्ट ${w.ref()} भेजो`), CUSTOMER)[0]).toContain("[FILE");
  });

  it("the owner tries it on his own phone: as a customer", async () => {
    const w = world();
    const sent = to(await w.says(OWNER, SAYS), OWNER);
    expect(sent.join("\n")).toContain("मुंशी जी का बनाया ड्राफ्ट मिल गया");
    expect(w.rows[0].phone).toBe(OWNER);
  });

  it("an unknown or old number; the app's server not there, or bringing something else", async () => {
    const w = world();
    w.app("none");
    expect(to(await w.says(CUSTOMER, SAYS), CUSTOMER)).toEqual([NO_SUCH_DRAFT]);
    for (const how of ["down", "forgets"] as const) {
      w.app(how);
      const sent = await w.says(CUSTOMER, SAYS);
      expect(to(sent, CUSTOMER)).toEqual([NOT_NOW]);
      expect(to(sent, OWNER)[0]).toContain(`NSK-M-${REF}`);
    }
    expect(w.rows).toHaveLength(0);
    w.app("brings");
    expect(to(await w.says(CUSTOMER, SAYS), CUSTOMER)[0]).toContain("मिल गया");
  });

  it("nothing is taken in that was not asked for", async () => {
    const w = world();
    const door = new MunshiOrderController(w.orders);
    for (const body of [null, {}, { nonce: "x", draft: DRAFT }, { nonce: 5 }, "text"]) expect(() => door.bring(body)).toThrow(ForbiddenException);
    expect(w.rows).toHaveLength(0);
  });

  it("another draft than the one asked for is refused", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const w = world();
    w.app("wrong");
    const take = w.orders.take({ phone: CUSTOMER, name: "" }, REF);
    await vi.advanceTimersByTimeAsync(21_000);
    vi.useRealTimers();
    expect(await take).toEqual([NOT_NOW]);
    expect(w.rows).toHaveLength(0);
  });
});

describe("a draft that the model did not answer", () => {
  const start = async (w: ReturnType<typeof world>) => {
    await w.says(CUSTOMER, SAYS); // a row to work on
    w.rows[0].data = { deedType: "other", docKind: "rent", requestedDeed: "किरायानामा", otherDetail: "दुकान", draftLang: "hi" };
    return w.ref();
  };
  it("is tried again, and then the owner is told how to have it written later", async () => {
    const w = world();
    const ref = await start(w);
    w.busyAi(2);
    w.botDraft.start(w.rows[0].id);
    await new Promise((r) => setTimeout(r, 60));
    expect(w.ai).toHaveLength(3);
    expect(w.rows[0].data.botDraft.status).toBe("AWAITING_OWNER");

    w.rows[0].data.botDraft = undefined;
    w.busyAi(99);
    w.botDraft.start(w.rows[0].id);
    await new Promise((r) => setTimeout(r, 60));
    expect(w.ai).toHaveLength(6);
    expect(w.rows[0].data.noDraft).toBe(true);
    w.busyAi(0);
    const again = to(await w.says(OWNER, `ड्राफ्ट ${ref} दोबारा`), OWNER).join("\n");
    expect(again).toContain("शुरू से बना रहा हूँ");
    expect(w.rows[0].data.botDraft.status).toBe("AWAITING_OWNER");
  });
  it("the owner's words for it", () => {
    for (const t of ["ड्राफ्ट AB12CD दोबारा", "draft ab12cd dobara banao", "ड्राफ्ट AB12CD फिर से बनाओ", "draft AB12CD again"]) expect(parseDraftCommand(t), t).toEqual({ kind: "again", ref: "AB12CD" });
    expect(parseDraftCommand("ड्राफ्ट AB12CD बदलो फिर से नाम देखो")).toMatchObject({ kind: "change" });
  });
});

describe("the self-check of the live bot", () => {
  const make = (bot: any, all: any = {}) => new SelfCheckService(bot, all);
  it("without the key there is no such page, and nothing is asked", async () => {
    const bot = { enabled: () => true, sample: vi.fn() };
    const all = { answer: vi.fn() };
    const c = make(bot, all);
    for (const k of [undefined, "", "x", "57bd6277283dcec97db4f344aaa3fc85505d90ba455a6a37d56bb11176f37007"]) {
      expect(() => c.draft(k, "rent", "hi", "dukan")).toThrow(NotFoundException);
      await expect(c.answer(k, "stamp duty?")).rejects.toThrow(NotFoundException);
    }
    expect(bot.sample).not.toHaveBeenCalled();
    expect(all.answer).not.toHaveBeenCalled();
  });
  it("a draft for invented people: asked as a customer's, stored nowhere, shown the second time; so many a day", async () => {
    vi.spyOn(SelfCheckService.prototype as any, "open").mockImplementation(() => undefined);
    const w = world();
    const c = make(w.botDraft, { answer: async () => ({ text: "हाँ।", act: "none" }) });
    expect(c.draft("k", "rent", "hi", "dukan 11 mahine 8000")).toContain("begun");
    await new Promise((r) => setTimeout(r, 30));
    const got = c.draft("k", "rent", "hi", "dukan 11 mahine 8000");
    expect(got).toMatch(/^rent hi: \d+ s, in 1, out 1, stop end_turn, example no, stray none\n=== DEED\nकिरायानामा/);
    expect(w.ai).toHaveLength(1);
    expect(w.ai[0].messages[0].content[0].text).toContain('Customer\'s instruction (what the paper must do / what to correct): "dukan 11 mahine 8000"');
    expect([w.rows, w.deeds, w.notes]).toEqual([[], [], []]);
    expect(c.draft("k", "bomb", "hi", "")).toContain("no paper");
    for (let i = 0; i < 15; i++) c.draft("k", "rent", "hi", `no. ${i}`);
    expect(c.draft("k", "rent", "hi", "one more")).toBe("enough for today");
    expect(await c.answer("k", "stamp duty kitni hai?")).toContain("हाँ।");
  });
});
