/**
 * "हर सवाल का जवाब, उसी भाषा में": the assistant that answers any property question, through the whole bot.
 * Claude is played by the test; no message and no request leaves.
 */
import { Logger } from "@nestjs/common";
import { DEFAULT_ATTENDANCE_SETTINGS } from "@sampada/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnswerAllService } from "./answer-all.service.js";
import { CHECK_SYSTEM } from "./law-answer.js";
import { FrontDoorService, GO_ON, NOT_SURE } from "./front-door.service.js";
import { MENU_ASK_TEXT } from "./wa-smart.js";
import { keepAmounts, readParts, saidSame } from "./tongue.js";
import { TongueService } from "./tongue.service.js";
import { WhatsappService } from "./whatsapp.service.js";

const P = "919000001111";
const OWNER = "919000002222";
beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "k");
  vi.stubEnv("WA_AI_TEST_NUMBERS", "9000001111");
  vi.stubEnv("WA_OWNER_NUMBERS", "9000002222");
  vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
  vi.stubEnv("WA_DEBOUNCE_MS", "0");
  vi.stubEnv("WA_ACCESS_TOKEN", "t");
  vi.stubEnv("WA_PHONE_NUMBER_ID", "111");
  for (const l of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, l).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const said = (t: string) => ({ ok: true, status: 200, json: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] }) }) as Response;
/** Claude's replies in order; the requests are kept. The second reader finds nothing and the look-up no page, unless told. */
function claude(...replies: (string | Response | Error)[]) {
  const asks: any[] = [];
  const checks: any[] = [];
  const looks: any[] = [];
  const more = { check: [] as string[], look: [] as any[] };
  const f = vi.fn(async (_u: any, init: any) => {
    const body = JSON.parse(init.body);
    if (body.system === CHECK_SYSTEM) {
      checks.push(body);
      return said(more.check.shift() ?? "OK");
    }
    if (body.tools) {
      looks.push(body);
      const r = more.look.shift() ?? { stop_reason: "end_turn", content: [{ type: "text", text: "NOTHING" }] };
      return typeof r === "number" ? ({ ok: false, status: r } as Response) : ({ ok: true, status: 200, json: async () => r } as Response);
    }
    asks.push(body);
    const r = replies[Math.min(asks.length, replies.length) - 1]!;
    if (r instanceof Error) throw r;
    return typeof r === "string" ? said(r) : r;
  });
  return { f: f as any, asks, checks, looks, more };
}

describe("one question, one answer from the book", () => {
  const svc = (...r: (string | Response | Error)[]) => {
    const s = new AnswerAllService();
    const c = claude(...r);
    s.fetchImpl = c.f;
    return { s, ...c };
  };
  /** 26-12-2026, 5:16 am in Gwalior. */
  const NOW = Date.UTC(2026, 11, 25, 23, 46);

  it("the answer with the name of the law, a sum worked out by the program", async () => {
    const { s, asks } = svc("हाँ, 1% TDS कटेगा: ₹{=6000000*1/100}।\nFORM 141 से 30 दिन में जमा कीजिए।\n===\nlaw: TDS\ndo: none");
    const a = await s.answer(P, "60 लाख के मकान पर TDS कितना?", "hi", NOW);
    expect(a).toEqual({ text: "हाँ, 1% TDS कटेगा: ₹60,000।\nFORM 141 से 30 दिन में जमा कीजिए।\n\n📖 आयकर अधिनियम, 2025 की धारा 393(1)", act: "none" });
    expect(asks[0].model).toBe("claude-haiku-5-5");
    expect(asks[0].system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(asks[0].messages[0].content).toBe("[Now in Gwalior: Saturday, 26-12-2026, 5:16 am. Customer writes in: Hindi, in Devanagari]\n60 लाख के मकान पर TDS कितना?");
  });

  it("a figure from nowhere is written again; the second answer goes", async () => {
    const { s, asks } = svc("5% TDS lagega.\n===\nlaw: TDS\ndo: none", "1% TDS lagega.\n===\nlaw: TDS\ndo: none");
    expect((await s.answer(P, "tds kitna", "hinglish"))?.text).toBe("1% TDS lagega.\n\n📖 Income-tax Act, 2025, s. 393(1)");
    expect(asks[1].messages.at(-1).content).toContain("5%");
  });

  it("still wrong the second time: nothing of it goes, the office is asked", async () => {
    const { s, asks } = svc("7 साल में कर सकते हैं।\n===\nlaw: CANCEL\ndo: none");
    expect(await s.answer(P, "धोखे की रजिस्ट्री कब तक रद्द हो सकती है?", "hi")).toEqual({ text: "", act: "ask", missed: true });
    expect(asks).toHaveLength(2);
  });

  it("a right figure used for something else is wrong", async () => {
    const { s } = svc("30% TDS कटेगा।\n===\nlaw: TDS\ndo: none");
    expect((await s.answer(P, "TDS?", "hi"))?.act).toBe("ask");
  });

  it("a sum of an invented figure is wrong", async () => {
    const { s } = svc("₹{=7500000*1/100} TDS।\n===\nlaw: TDS\ndo: none");
    expect((await s.answer(P, "60 लाख पर TDS?", "hi"))?.act).toBe("ask");
  });

  it("not reached, refused or empty: null, the usual flow goes on", async () => {
    expect(await svc({ ok: false, status: 529 } as Response).s.answer(P, "tax?", "hi")).toBeNull();
    expect(await svc(new Error("x")).s.answer(P, "tax?", "hi")).toBeNull();
    expect(await svc("===\nlaw: none\ndo: none").s.answer(P, "tax?", "hi")).toBeNull();
  });

  it("remembers the talk: a figure said before may be said again", async () => {
    const { s, asks } = svc("Haan, 1% katega.\n===\nlaw: TDS\ndo: none", "Aapke 80 lakh par ₹{=8000000*1/100}.\n===\nlaw: TDS\ndo: none");
    await s.answer(P, "80 lakh ke makan par tds lagega?", "hinglish");
    expect((await s.answer(P, "kitna banega", "hinglish"))?.text).toContain("₹80,000");
    expect(asks[1].messages).toHaveLength(3);
  });

  it("numbers that name a person never leave, amounts do", () => {
    expect(keepAmounts("Aadhaar 4821 7306 1159, PAN ABCPS1234K, 98765 43210, a@b.in, ₹6000000 और 25,00,000")).toBe("Aadhaar [NUMBER], PAN [ID], [NUMBER], [EMAIL] ₹6000000 और 25,00,000");
  });
});

describe("the fixed replies in the customer's language", () => {
  const svc = (...r: (string | Response)[]) => {
    const s = new TongueService();
    const c = claude(...r);
    s.fetchImpl = c.f;
    return { s, asks: c.asks };
  };

  it("hears the language, keeps it for bare numbers, and one asked for stays", () => {
    const { s } = svc("");
    expect(s.hear(P, "Hello")).toBe("hi");
    expect(s.hear(P, "registry kab hogi")).toBe("hinglish");
    expect(s.hear(P, "2")).toBe("hinglish");
    expect(s.hear(P, "बेटी का हिस्सा")).toBe("hi");
    expect(s.hear(P, "please reply in English")).toBe("en");
    expect(s.hear(P, "registry kab hogi")).toBe("en");
    expect(s.hear(P, "हिंदी में बताओ")).toBe("hi");
  });

  it("said once, kept for the next time", async () => {
    const { s, asks } = svc("<m1>Kitna area hai? Jaise 1200 sqft likhiye.</m1>");
    const hindi = "कितना क्षेत्रफल है? जैसे 1200 वर्गफुट लिखें।";
    expect(await s.say("hinglish", [hindi])).toEqual(["Kitna area hai? Jaise 1200 sqft likhiye."]);
    await s.say("hinglish", [hindi]);
    expect(asks).toHaveLength(1);
    expect(asks[0].messages[0].content).toContain("Hinglish");
  });

  it("a changed figure, link or script: the Hindi goes", async () => {
    const h = "₹1,000 पंजीयन शुल्क। https://nsk.example/a";
    expect(saidSame(h, "₹1,000 registration fee. https://nsk.example/a", "en")).toBe(true);
    expect(saidSame(h, "₹10,000 registration fee. https://nsk.example/a", "en")).toBe(false);
    expect(saidSame(h, "₹1,000 registration fee.", "en")).toBe(false);
    expect(saidSame(h, h, "en")).toBe(false);
    const { s } = svc("<m1>₹2,000 registration fee.</m1>");
    expect(await s.say("en", ["₹1,000 पंजीयन शुल्क।"])).toEqual(["₹1,000 पंजीयन शुल्क।"]);
  });

  it("an answer already in his language is left alone", async () => {
    const { s, asks } = svc("");
    expect(await s.say("en", ["Yes, 1% TDS.\n\n📖 Income-tax Act, 2025, s. 393(1)"])).toEqual(["Yes, 1% TDS.\n\n📖 Income-tax Act, 2025, s. 393(1)"]);
    expect(asks).toHaveLength(0);
  });

  it("another script is read as Hindi for the step-by-step questions", async () => {
    const { s, asks } = svc("<m1>मुरार</m1>");
    expect(await s.read("gu", "મુરાર")).toBe("मुरार");
    expect(await s.read("hinglish", "murar")).toBe("murar");
    expect(await s.read("gu", "2")).toBe("2");
    expect(asks).toHaveLength(1);
  });

  it("parts", () => {
    expect(readParts("<m1>a</m1>\n<m2>b\nc</m2>", 2)).toEqual(["a", "b\nc"]);
    expect(readParts("<m1>a</m1>", 2)).toBeNull();
  });
});

/** The front door with everything around it played; `all` = Claude's replies. */
function world(replies: string[], turn: (t: string, texts: string[]) => string[] = (_t, x) => x) {
  const contacts = new Map<string, any>();
  const prisma: any = {
    waInboundMessage: { create: async () => ({}) },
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
    draftIntake: { findMany: async () => [], findFirst: async () => null },
    waOfficeFeeConfig: { findUnique: async () => null },
  };
  const outbox = { alertOwners: vi.fn(async () => 1), post: async () => ({ ok: false }), touchContact: async () => undefined };
  const questions = { learnedAnswer: vi.fn(async (_t: string): Promise<string | null> => null), record: vi.fn(async () => 5) };
  const all = new AnswerAllService();
  const c = claude(...replies);
  all.fetchImpl = c.f;
  const tongues = new TongueService();
  tongues.say = vi.fn(async (t: any, x: string[]) => (t === "hi" ? x : turn(t, x)));
  const front = new FrontDoorService(prisma, outbox as any, {} as any, { lookup: async () => null } as any, { create: async () => ({ number: 7 }) } as any, { reply: async () => null } as any, { settings: async () => DEFAULT_ATTENDANCE_SETTINGS, holidays: async () => [] } as any, undefined, undefined, questions as any, undefined, all, tongues);
  return { contacts, prisma, outbox, questions, front, tongues, asks: c.asks, say: (t: string, phone = P) => { tongues.hear(phone, t); return front.handle(phone, t, async () => null); } };
}

describe("at the front door", () => {
  it("income tax on a gift is not the gift deed's cost", async () => {
    const w = world(["पिता से मिले दान पर कोई इनकम टैक्स नहीं लगता।\n===\nlaw: GIFTTAX\ndo: none"]);
    const r = await w.say("दान पत्र पर इनकम टैक्स कितना लगेगा?");
    expect(r.route).toBe("law");
    expect(r.replies[0]).toContain("📖 आयकर अधिनियम, 2025 की धारा 92");
  });

  it("the deed's cost still is the calculator's", async () => {
    const w = world(["x"]);
    const r = await w.say("दान पत्र का खर्च कितना लगेगा?");
    expect(r.route).toBe("cost");
    expect(w.asks).toHaveLength(0);
  });

  it("a question in the middle of the calculator's: answered, and the calculator waits", async () => {
    const w = world(["Haan, dono maalik chahiye.\n===\nlaw: SELLSHARE\ndo: none"]);
    await w.say("registry ka kharch batao");
    const open = w.contacts.get(P).state;
    expect(open).toMatchObject({ mode: "guide" });
    const r = await w.say("plot do logo ke naam hai to kya dono ko aana hoga?");
    expect(r.replies.at(-1)).toBe(GO_ON);
    expect(w.contacts.get(P).state).toEqual(open);
  });

  it("an answer the book does not have goes to the office too", async () => {
    const w = world(["आम तौर पर बिजली दफ़्तर में रजिस्ट्री की नकल देकर नाम बदलता है। ऑफिस यहीं पक्का बता देगा।\n===\nlaw: none\ndo: ask"]);
    const r = await w.say("मकान खरीदा है, बिजली का कनेक्शन अपने नाम कैसे होगा");
    expect(r.replies[0]).toContain("बिजली");
    expect(w.questions.record).toHaveBeenCalledOnce();
  });

  it("not sure twice: one honest line, and the office is asked", async () => {
    const w = world(["99 दिन।\n===\nlaw: none\ndo: none"]);
    expect((await w.say("नामांतरण कितने दिन में होता है?")).replies).toEqual([NOT_SURE]);
    expect(w.questions.record).toHaveBeenCalledOnce();
  });

  it("the owner's own remembered answer comes first", async () => {
    const w = world(["x"]);
    w.questions.learnedAnswer.mockResolvedValueOnce("हमारा जवाब");
    expect((await w.say("नामांतरण कितने दिन में होता है?")).replies).toEqual(["हमारा जवाब"]);
    expect(w.asks).toHaveLength(0);
  });

  it("cost, draft and status start the bot's own steps", async () => {
    expect((await world(["===\nlaw: none\ndo: cost"]).say("bhaiya hamare plot ka pura hisaab bana dijiye")).route).toBe("cost");
    expect((await world(["===\nlaw: none\ndo: draft"]).say("ek kagaz banwana tha aapke yahan se bhaiya")).route).toBe("draft-howto");
    const w = world(["===\nlaw: none\ndo: staff"]);
    expect((await w.say("mujhe kisi bade adhikari se milwao bahut pareshan hu")).route).toBe("staff");
    expect(w.outbox.alertOwners).toHaveBeenCalledOnce();
  });

  it("a greeting still gets the menu, a mutation request still the staff", async () => {
    const w = world(["x"]);
    expect((await w.say("नमस्ते")).replies).toEqual([MENU_ASK_TEXT]);
    expect((await w.say("नामांतरण करवाना है")).route).toBe("mutation");
    expect(w.asks).toHaveLength(0);
  });

  it("the office hears of somebody it can help", async () => {
    const w = world(["Haan, videsh se mukhtarnama bana kar.\n===\nlaw: ABROAD\ndo: none"]);
    await w.say("mera bhai America me hai, wo registry kaise karega?");
    expect(w.outbox.alertOwners).toHaveBeenCalledWith(expect.stringContaining("NRI"));
  });

  it("everybody gets it; with WA_ANSWER_ALL=test only the owner and the test numbers", async () => {
    vi.stubEnv("WA_ANSWER_ALL", "test");
    const w = world(["x"]);
    const r = await w.say("नामांतरण कितने दिन में होता है?", "919000009999");
    expect(r.route).toBe("mutation");
    expect(w.asks).toHaveLength(0);
    vi.stubEnv("WA_ANSWER_ALL", "");
    const on = world(["30 दिन में, कोई आपत्ति न हो तो।\n===\nlaw: MUTATE\ndo: none"]);
    expect((await on.say("नामांतरण कितने दिन में होता है?", "919000009999")).route).toBe("law");
  });
});

describe("through the webhook", () => {
  function service(replies: string[], o: { active?: boolean; owner?: boolean; tap?: boolean; turn?: (t: string, x: string[]) => string[] } = {}) {
    vi.stubEnv("WA_TAP_CHOICES", o.tap ? "on" : "off");
    const posts: any[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: any) => {
      const b = JSON.parse(init.body);
      if (b.type) posts.push(b);
      return new Response(JSON.stringify({ messages: [{ id: "w" }] }), { status: 200 });
    }));
    const w = world(replies, o.turn);
    const intake = { hasActive: async () => !!o.active, handleText: vi.fn(async () => ["अगला सवाल"]) };
    const owner = { isOwner: (p: string) => p === OWNER, inCustomerTest: async () => false, handleStaff: async () => null, linkRequest: async () => undefined, handle: vi.fn(async () => ["काम दर्ज"]) };
    const wa = new WhatsappService(w.prisma, intake as any, w.outbox as any, { handleReply: async () => null, awaiting: async () => false, flushPending: async () => undefined } as any, w.front, owner as any, { handle: async () => null, ownerText: async () => null, ownerButton: async () => null } as any, undefined, undefined, w.tongues);
    let n = 0;
    const say = (body: string, from = P) => wa.handlePayload({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [{ id: `m${++n}`, from, type: "text", text: { body } }] } }] }] });
    return { ...w, posts, texts: () => posts.map((p) => p.text?.body ?? p.interactive?.body?.text), intake, owner, wa, say };
  }

  it("in the middle of a draft request a question is answered, the request waits", async () => {
    const s = service(["हाँ, दोनों की सहमति चाहिए।\n===\nlaw: SELLSHARE\ndo: none"], { active: true });
    await s.say("क्या भाई की सहमति के बिना मकान बिक सकता है?");
    expect(s.texts()).toEqual([expect.stringContaining("सहमति चाहिए"), GO_ON]);
    expect(s.intake.handleText).not.toHaveBeenCalled();
    await s.say("रमेश कुमार पुत्र श्री मोहन लाल");
    expect(s.intake.handleText).toHaveBeenCalledOnce();
    expect(s.asks).toHaveLength(1);
  });

  it("Hinglish in, Hinglish out: also the bot's own fixed questions", async () => {
    const s = service(["x"], { turn: (t, x) => x.map((r) => `${t}:${r.length}`) });
    await s.say("registry ka kharch batao");
    expect(s.texts().every((t) => t.startsWith("hinglish:"))).toBe(true);
  });

  it("the menu's buttons too, with the same numbers behind them", async () => {
    const s = service(["x"], { tap: true, turn: (_t, x) => x.map((r) => (r.includes("\n") ? "Menu\n1. a\n2. b" : "Label")) });
    s.tongues.hear(P, "registry kab hogi bhai");
    await s.say("Hi");
    const p = s.posts[0];
    expect(p.type).toBe("interactive");
    const rows = p.interactive.action.sections?.[0].rows ?? p.interactive.action.buttons.map((b: any) => b.reply);
    expect(rows.map((r: any) => r.id).slice(0, 2)).toEqual(["opt:1", "opt:2"]);
    expect(rows[0].title).toContain("Label");
  });
});
