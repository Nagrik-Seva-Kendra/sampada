import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const media = new Map<string, Buffer>();
vi.mock("./wa-media.js", () => ({
  putMedia: vi.fn(async (k: string, b: Buffer) => void media.set(k, b)),
  readMedia: vi.fn(async (k: string) => media.get(k) ?? Buffer.from(k)),
  deleteMedia: vi.fn(async (k: string) => void media.delete(k)),
}));
import { BotDraftService } from "./bot-draft.service.js";
import { ADVOCATE_WORK, ALL_DRAFTS, NO_BACKDATE } from "./document-words.js";
import { DraftIntakeService } from "./draft-intake.service.js";
import { DraftReviewService } from "./draft-review.service.js";
import { LANG_ASK, TALK_FILES_MS, TALK_MS, WHEN_READY } from "./draft-talk.js";
import { FrontDoorService, GO_ON } from "./front-door.service.js";
import { IdPhotoRetentionService } from "./id-photo-retention.service.js";
import { OwnerAssistantService } from "./owner-assistant.service.js";
import { DRAFT_HOWTO } from "./papers.js";
import { WaOutboxService } from "./wa-outbox.service.js";
import { WhatsappService } from "./whatsapp.service.js";

// Whole conversations through the real message service: every paper the bot drafts, from the first word to the file.
const CUSTOMER = "919000005648";
const OWNER = "919111111111";
const HI = `किरायानामा\n${"यह कि, किरायेदार प्रत्येक माह की 5 तारीख तक किराया अदा करेगा। ".repeat(6)}`;
const EN = `RENT AGREEMENT\n${"The tenant shall pay the rent by the 5th day of every month. ".repeat(6)}`;
const answer = (deed: string, more: { fill?: string; notes?: string; cards?: string } = {}) =>
  `<DEED>\n${deed}\n</DEED>\n<FILL>\n${more.fill ?? ""}\n</FILL>\n<NOTES>\n${more.notes ?? ""}\n</NOTES>\n<CARDS>\n${more.cards ?? ""}\n</CARDS>`;

function sse(text: string) {
  const ev = [
    { type: "message_start", message: { usage: { input_tokens: 1 } } },
    { type: "content_block_delta", delta: { type: "text_delta", text } },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
  ];
  return new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(ev.map((e) => `data: ${JSON.stringify(e)}\n`).join(""))), c.close()) }), { status: 200 });
}

beforeEach(() => {
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, level).mockImplementation((() => undefined) as never);
  for (const [k, v] of Object.entries({ ANTHROPIC_API_KEY: "k", WA_DEFAULT_ORG_ID: "org-1", WA_OWNER_NUMBERS: OWNER, WA_ALERT_NUMBERS: OWNER, WA_ACCESS_TOKEN: "t", WA_PHONE_NUMBER_ID: "1", WA_DEBOUNCE_MS: "0", WA_TAP_CHOICES: "off", WA_ANSWER_ALL: "on" })) vi.stubEnv(k, v);
  media.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

interface Options {
  /** What the reader of papers finds in a file. */
  reads?: any;
  /** The drafting model's answers, one after another (the last one repeats). */
  drafts?: string[];
  /** The assistant's answer to a question; null = it has none. */
  says?: (q: string) => any;
}
function world({ reads = { isSaleDeed: false, documentType: null }, drafts = [answer(HI)], says = () => null }: Options = {}) {
  const posts: any[] = [];
  const asks: any[] = [];
  const questions: string[] = [];
  const contacts = new Map<string, any>([[OWNER, { lastInboundAt: new Date() }]]);
  const rows: any[] = [];
  const deeds: any[] = [];
  let files = 0;
  let photos = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
    const u = String(url);
    if (u.includes("api.anthropic.com")) {
      asks.push(JSON.parse(init.body));
      return sse(drafts[Math.min(asks.length, drafts.length) - 1]!);
    }
    if (u.endsWith("/media")) return new Response(JSON.stringify({ id: `file${++files}` }), { status: 200 });
    if (u.endsWith("/messages")) {
      const b = JSON.parse(init.body);
      if (b.type) posts.push(b);
      return new Response(JSON.stringify({ messages: [{ id: `w${posts.length}` }] }), { status: 200 });
    }
    if (u.includes("cdn")) return new Response(Buffer.from("picture"), { status: 200 });
    return new Response(JSON.stringify({ url: "https://cdn/x", mime_type: "image/jpeg" }), { status: 200 });
  }));
  const matches = (r: any, w: any = {}) => Object.entries(w).every(([k, v]: any) => (v && typeof v === "object" ? (v.not !== undefined ? r[k] !== v.not : v.in ? v.in.includes(r[k]) : v.lte ? r[k] && r[k] <= v.lte : true) : (r[k] ?? null) === v));
  const copy = (x: any) => (x ? structuredClone(x) : x);
  const notes: any[] = [];
  const prisma: any = {
    waInboundMessage: { create: async () => ({}) },
    waContact: {
      findUnique: async ({ where }: any) => copy(contacts.get(where.phone) ?? null),
      upsert: async ({ where, create, update }: any) => void contacts.set(where.phone, contacts.has(where.phone) ? { ...contacts.get(where.phone), ...copy(update) } : { gibberishStreak: 0, ...copy(create) }),
      update: async ({ where, data }: any) => void contacts.set(where.phone, { ...(contacts.get(where.phone) ?? {}), ...copy(data) }),
      updateMany: async ({ where, data }: any) => (where.phone && contacts.has(where.phone) && !where.OR && !where.leadAt && contacts.set(where.phone, { ...contacts.get(where.phone), ...copy(data) }), { count: 1 }),
    },
    waNotification: {
      create: async ({ data }: any) => (notes.push({ id: `n${notes.length + 1}`, createdAt: new Date(), ...data }), notes.at(-1)),
      findMany: async () => [],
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
        const r = { id: `cmrq${rows.length}xyzab1c${rows.length + 2}`, status: "ACTIVE", workStatus: null, data: {}, needsStaff: false, documentKey: null, deedTemplateId: null, closedAt: null, ...copy(data) };
        rows.push(r);
        return copy(r);
      },
      count: async () => 0,
    },
    waOfficeFeeConfig: { findUnique: async () => null },
    holiday: { findMany: async () => [] },
    membership: { findFirst: async () => ({ userId: "u" }), findMany: async () => [] },
    $unscoped: {
      deedTemplate: {
        create: async ({ data }: any) => deeds.push(data),
        findFirst: async ({ where }: any) => deeds.find((d) => matches(d, where)) ?? null,
        findMany: async () => [],
      },
      deedCorrectionRequest: { create: async () => ({}) },
    },
  };
  const outbox = new WaOutboxService(prisma);
  const bot = new BotDraftService(prisma, outbox);
  const extractor: any = { extract: vi.fn(async () => reads) };
  const intake = new DraftIntakeService(prisma, extractor, {} as any, {} as any, outbox, { classify: async () => null } as any, undefined, bot);
  const attendance: any = { settings: async () => null, holidays: async () => [] };
  const all: any = {
    lastTalk: () => null,
    answer: async (_p: string, q: string) => {
      questions.push(q);
      const a = says(q);
      return a && { text: null, law: [], act: "none", missed: false, ...a };
    },
  };
  const front = new FrontDoorService(prisma, outbox, extractor, { lookup: async () => null } as any, { create: async () => ({ number: 7 }) } as any, { reply: async () => null } as any, attendance, undefined, undefined, undefined, undefined, all);
  const owner = new OwnerAssistantService(prisma, { openTasks: async () => [] } as any, {} as any, { extract: async (t: string) => ({ title: t, partyName: null, workType: "OTHER" }) } as any, outbox, undefined, undefined, undefined, undefined, undefined, bot);
  const wa = new WhatsappService(prisma, intake, outbox, new DraftReviewService(prisma, {} as any, outbox), front, owner, { handle: async () => null, ownerText: async () => null, ownerButton: async () => null } as any);
  let n = 0;
  const send = async (msg: any) => {
    const before = posts.length;
    await wa.handlePayload({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { contacts: [{ profile: { name: "ग्राहक" } }], messages: [{ id: `m${++n}`, ...msg }] } }] }] });
    return posts.slice(before);
  };
  const plain = (p: any) => (p.type === "text" ? p.text.body : p.type === "document" ? `[FILE ${p.document.filename}] ${p.document.caption ?? ""}` : JSON.stringify(p));
  const his = (sent: any[], phone: string) => sent.filter((p) => p.to === phone).map(plain).join("\n~\n");
  return {
    rows, asks, posts, deeds, contacts, questions, extractor, prisma, bot,
    settle: () => new Promise((r) => setTimeout(r, 30)),
    /** What the customer reads after his message. */
    say: async (body: string) => his(await send({ from: CUSTOMER, type: "text", text: { body } }), CUSTOMER),
    photo: async (caption?: string) => his(await send({ from: CUSTOMER, type: "image", image: { id: `p${++photos}`, mime_type: "image/jpeg", caption } }), CUSTOMER),
    owner: async (body: string) => {
      const sent = await send({ from: OWNER, type: "text", text: { body } });
      return { owner: his(sent, OWNER), customer: his(sent, CUSTOMER) };
    },
    toOwner: () => his(posts, OWNER),
    ref: () => rows.at(-1)!.id.slice(-6).toUpperCase() as string,
    state: () => contacts.get(CUSTOMER)?.state ?? null,
    /** As if his last message had been so long ago. */
    later: (ms: number) => {
      const c = contacts.get(CUSTOMER);
      contacts.set(CUSTOMER, { ...c, state: { ...c.state, at: c.state.at - ms } });
    },
    ask: (i = -1) => asks.at(i).messages[0].content.at(-1).text as string,
  };
}

describe("a paper from his words alone", () => {
  it("rent agreement: what is needed, his words, the language, the request; drafted in Hindi, to the owner, then to him with what to do", async () => {
    const w = world();
    const first = await w.say("dukan ka kirayanama banwana hai");
    expect(first).toContain("हाँ, किरायानामे का ड्राफ्ट हम बना देंगे ✅");
    expect(first).toContain("• किराया, जमानत राशि, किस तारीख से कितने महीने");
    expect(first).not.toContain("रजिस्ट्री की PDF");
    const second = await w.say("Dukan number 4 Sadar Bazar, kiraya 5000 mahina, 11 mahine");
    expect(second).toContain("नोट कर लिया ✅");
    expect(second).toContain(LANG_ASK);
    expect(w.rows).toHaveLength(0);
    const last = await w.say("1");
    expect(last).toContain(`अनुरोध नंबर: ${w.ref()}\nदस्तावेज़: किरायानामा\nभाषा: हिंदी`);
    expect(w.state()).toBeNull();
    expect(w.rows[0]).toMatchObject({ status: "SUBMITTED", workStatus: "NEW", documentKey: null, customerName: "ग्राहक", data: { deedType: "other", docKind: "rent", draftLang: "hi", requestedDeed: "dukan ka kirayanama banwana hai" } });
    await w.settle();
    expect(w.asks).toHaveLength(1);
    expect(w.asks[0].system).toContain("PURE HINDI");
    expect(w.ask()).toContain("Draft a किरायानामा (Rent Agreement) for this request.");
    expect(w.ask()).toContain("Dukan number 4 Sadar Bazar, kiraya 5000 mahina, 11 mahine");
    expect(w.ask()).toContain("No papers were attached");
    expect(w.toOwner()).toContain("दस्तावेज़: किरायानामा");
    expect(w.toOwner()).toContain('उसने लिखा: "Dukan number 4');
    expect(w.toOwner()).toContain(`(किरायानामा, हिंदी)`);
    expect(w.toOwner()).toContain(`दूसरी भाषा में चाहिए: ड्राफ्ट ${w.ref()} English`);
    const sent = await w.owner(`ड्राफ्ट ${w.ref()} भेजो`);
    expect(sent.customer).toContain(`[FILE draft-${w.ref()}.docx]`);
    expect(sent.customer).toContain("आगे क्या करें:\n• दोनों पक्ष और 2 गवाह हर पन्ने पर दस्तख़त करें।");
  });

  it("the language named at once is not asked again; more may be added until he says that it is all", async () => {
    const w = world({ drafts: [answer(EN)] });
    expect(await w.say("mujhe english me rent agreement chahiye")).toContain("ड्राफ्ट शुद्ध अंग्रेज़ी में बनेगा");
    const second = await w.say("Shop 4, rent 5000");
    expect(second).toContain('"हो गया"');
    expect(second).not.toContain("किस भाषा");
    await w.say("11 mahine, advance 10000");
    expect(await w.say("ho gaya")).toContain("भाषा: अंग्रेज़ी (English)");
    await w.settle();
    expect(w.rows[0].data).toMatchObject({ draftLang: "en", otherDetail: "Shop 4, rent 5000\n11 mahine, advance 10000" });
    expect(w.asks[0].system).toContain("PURE ENGLISH");
    expect(w.toOwner()).toContain("(किरायानामा, अंग्रेज़ी (English))");
  });

  it("Hindi letters in an English draft are pointed out; 'ड्राफ्ट … Hindi' has the same paper written in Hindi", async () => {
    const w = world({ drafts: [answer(`${EN} मालिक`), answer(HI)] });
    await w.say("rent agreement english me banana hai");
    await w.say("shop 4, 5000 mahina, 11 mahine");
    await w.say("bas");
    await w.settle();
    expect(w.toOwner()).toContain("अंग्रेज़ी ड्राफ्ट में हिंदी के शब्द रह गए: मालिक");
    expect((await w.owner(`ड्राफ्ट ${w.ref()} Hindi`)).owner).toContain("हिंदी में लिख रहा हूँ");
    await w.settle();
    expect(w.asks[1].system).toContain("PURE HINDI");
    expect(w.ask(1)).toContain("CURRENT DRAFT:\nRENT AGREEMENT");
    expect(w.rows[0].data).toMatchObject({ draftLang: "hi", botDraft: { lang: "hi", doc: "rent" } });
  });

  it("a long first message tells the whole story: only the language is asked", async () => {
    const w = world();
    expect(await w.say("Ek agreement banana hai jisme mera bhai aur main dukan ka saman aadha aadha baantenge, wo 2 lakh dega 31 march tak")).toContain('नहीं तो "हो गया" लिखें।');
    expect(w.state()).toMatchObject({ detail: expect.stringContaining("2 lakh dega"), step: "DETAIL" });
    expect(await w.say("aur kuch nahi, itna hi")).toContain(LANG_ASK);
    expect(await w.say("2")).toContain("भाषा: अंग्रेज़ी (English)");
  });

  it("an Aadhaar number typed in the talk is kept with its last four digits only", async () => {
    const w = world();
    await w.say("shapath patra banwana hai");
    await w.say("Naam Ramesh, aadhaar 2345 6789 0124, naam ka antar hai");
    expect(JSON.stringify(w.state())).toContain("XXXX XXXX 0124");
    await w.say("hindi");
    await w.settle();
    expect(JSON.stringify([w.rows, w.asks, [...w.contacts.values()]])).not.toMatch(/2345\s?6789\s?0124/);
  });
});

describe("a paper that needs his papers", () => {
  it("gift: his words first, then the photos; the pages are counted, the question is not said again; the language starts it", async () => {
    const w = world();
    const first = await w.say("bete ko makan daan karna hai draft chahiye");
    expect(first).toContain("1. संपत्ति की पुरानी रजिस्ट्री या खसरे की साफ़ फ़ोटो या PDF भेजें");
    const noted = await w.say("pita apne bete ko poora makan de rahe hai");
    expect(noted).toContain("नोट कर लिया ✅\nअब संपत्ति की पुरानी रजिस्ट्री या खसरे की साफ़ फ़ोटो या PDF भेज दें।");
    const page1 = await w.photo();
    expect(page1).toContain("दस्तावेज़ मिल गया ✅");
    expect(page1).toContain(LANG_ASK);
    expect(await w.photo()).toBe("✅ पन्ना 2 मिल गया। सब भेज दें तो भाषा का नंबर लिखें: 1 हिंदी, 2 English।");
    expect(await w.photo()).toContain("✅ पन्ना 3 मिल गया।");
    expect(w.rows).toHaveLength(1);
    expect(w.asks).toHaveLength(0);
    expect(await w.say("हिंदी")).toContain("दस्तावेज़: दान पत्र");
    await w.settle();
    expect(w.asks[0].messages[0].content.filter((c: any) => c.type === "image")).toHaveLength(3);
    expect(w.ask()).toContain("3 file(s), numbered from 1");
    expect(w.ask()).toContain("pita apne bete ko poora makan de rahe hai");
  });

  it("no papers at hand: 'nahi hai' goes on with his words, blanks stay for the rest", async () => {
    const w = world();
    await w.say("daan patra banwana hai");
    expect(await w.say("nahi hai abhi")).toContain("इस दस्तावेज़ की मुख्य बातें");
    expect(await w.say("pita se bete ko, makan ward 12 ka")).toContain(LANG_ASK);
    expect(await w.say("1")).toContain("अनुरोध दर्ज");
    await w.settle();
    expect(w.ask()).toContain("No papers were attached: leave every unknown fact as ________.");
  });

  it("the photo's own words count: the paper is named under it, or its language", async () => {
    const w = world();
    const r = await w.photo("is zameen ka daan patra banana hai english me");
    expect(r).toContain("इस दस्तावेज़ की मुख्य बातें एक संदेश में लिखें");
    expect(w.rows[0].data).toMatchObject({ docKind: "gift", draftLang: "en" });
    expect(await w.say("pita se beti ko, poori zameen")).toContain("भाषा: अंग्रेज़ी");
  });

  it("card photos among the pages: named by the model, deleted with the ID photos after the work is closed", async () => {
    const w = world({ drafts: [answer(HI, { cards: "2" })] });
    await w.say("daan patra banwana hai");
    await w.photo();
    await w.photo();
    await w.say("pita se bete ko");
    await w.say("1");
    await w.settle();
    const [first, card] = [w.rows[0].documentKey, w.rows[0].data.extraDocs[0]];
    expect(w.rows[0].data.idFiles).toEqual([card]);
    expect(w.rows[0].data.extraDocs).toEqual([card]); // staff still sees it
    Object.assign(w.rows[0], { workStatus: "DONE", closedAt: new Date(Date.now() - 200 * 86_400_000), idPhotosPurgedAt: null });
    expect(await new IdPhotoRetentionService(w.prisma).purge()).toBe(1);
    expect(w.rows[0].data.extraDocs).toEqual([]);
    expect(w.rows[0].documentKey).toBe(first);
  });

  it("a registry's own questions are as before, only the language comes before the check list", async () => {
    const w = world({ reads: { isSaleDeed: true, documentType: "विक्रय पत्र", property: { propertyType: "house" }, buyers: [{ name: "रमेश", relation: null }], sellers: [] } });
    expect(await w.say("registry ka draft chahiye")).toContain(DRAFT_HOWTO.split("\n")[0]!);
    expect(await w.photo()).toContain("रजिस्ट्री मिल गई ✅");
    // The last of the registry's questions, then the language, then the list to check.
    Object.assign(w.rows[0], { step: "GEOTAG", data: { deedType: "sale", regAnywhere: false, regDate: null } });
    expect(await w.say("1")).toContain(LANG_ASK);
    expect(await w.say("dono")).toBe(LANG_ASK);
    const list = await w.say("2");
    expect(list).toContain("कृपया विवरण जाँचें:");
    expect(list).toContain("ड्राफ्ट की भाषा: अंग्रेज़ी (English)");
    // Said with the order: not asked again.
    const said = world({ reads: { isSaleDeed: true, documentType: "विक्रय पत्र", property: { propertyType: "house" }, buyers: [], sellers: [] } });
    expect(await said.say("registry ka draft english me chahiye")).toContain(DRAFT_HOWTO.split("\n")[0]!);
    await said.photo();
    expect(said.rows[0].data).toEqual({ draftLang: "en" });
  });
});

describe("notices and applications", () => {
  const NOTICE = { isSaleDeed: false, documentType: "कारण बताओ नोटिस (सेवा प्रदाता लाइसेंस)" };

  it("a service provider's notice: the rule and the time first, the photo, his facts; the model may name only that law", async () => {
    const w = world({ reads: NOTICE, drafts: [answer(HI.replace("किरायानामा", "कारण बताओ सूचना पत्र का उत्तर"))] });
    const first = await w.say("service provider ka notice aaya hai registrar office se");
    expect(first).toContain("तीन सप्ताह");
    expect(first).toContain("1. नोटिस के सभी पन्नों की साफ़ फ़ोटो या PDF भेजें");
    expect(await w.photo()).toContain("हर आरोप पर आपकी सच्ची बात");
    expect(await w.say("Register poora hai, 12 tarikh ko main office me tha, raseed ki photo hai")).toContain(LANG_ASK);
    await w.photo();
    const r = await w.say("1");
    expect(r).toContain("दस्तावेज़: सेवा प्रदाता / दस्तावेज़ लेखक के नोटिस का जवाब");
    await w.settle();
    expect(w.ask()).toContain("मध्यप्रदेश स्टाम्प नियम, 1942 का नियम 27");
    expect(w.ask()).toContain("(2014) 9 SCC 105");
    expect(w.ask()).toContain("a personal hearing before any order");
    expect(w.ask()).toContain("Register poora hai");
    // Named a plain notice by many who get one: the notice itself decides, so the rules of all of them are there.
    expect(w.ask()).toContain("What the notice itself is about decides which of these you write:\n1. Reply to a show cause notice");
    expect(w.ask()).toContain("use when: a document was returned");
    expect(w.asks[0].output_config.effort).toBe("high");
    const sent = await w.owner(`ड्राफ्ट ${w.ref()} भेजो`);
    expect(sent.customer).toContain("• नोटिस की आख़िरी तारीख से पहले जमा करें।");
  });

  it("the ID is stopped already: another application, with the sixty days", async () => {
    const w = world();
    const r = await w.say("district registrar ne meri sampada ID band kar di hai");
    expect(r).toContain("निलंबन या निरस्ती के विरुद्ध आवेदन");
    expect(r).toContain("60 दिन के अंदर");
  });

  it("a notice sent without a word is recognised; another paper can still be named", async () => {
    const w = world({ reads: NOTICE });
    const r = await w.photo();
    expect(r).toContain("नोटिस मिल गया ✅ इसका जवाब हम बना देंगे।");
    expect(r).toContain("हर आरोप पर आपकी सच्ची बात");
    expect(w.rows[0].data.docKind).toBe("licence-reply");
    expect(await w.say("nahi, stamp refund ka avedan likhna hai")).toContain("पंजीयन कार्यालय को आवेदन का ड्राफ्ट बनाते हैं");
    expect(w.rows[0].data.docKind).toBe("application-registrar");
    const other = world({ reads: { isSaleDeed: false, documentType: "न्यायालय का समन / नोटिस" } });
    expect(await other.photo()).toContain("आपको कौन सा दस्तावेज़ बनवाना है?"); // an advocate answers a court
  });

  it("an application to the registration office costs less thought than a deed", async () => {
    const w = world();
    expect(await w.say("registrar office ko e-stamp refund ka avedan likhna hai")).toContain("पंजीयन कार्यालय को आवेदन का ड्राफ्ट हम बना देंगे");
    await w.say("5000 ka e-stamp 12-11-2026 ko liya tha, sauda nahi hua");
    await w.say("hindi me");
    await w.settle();
    expect(w.asks[0].output_config.effort).toBe("medium");
    expect(w.ask()).toContain("Application to a Sub-Registrar");
  });

  it("a paper that must not be written: the reason goes to the owner, nothing to the customer", async () => {
    const w = world({ drafts: ["<DEED>\n</DEED>\n<FILL>\n</FILL>\n<NOTES>\nयह न्यायालय का समन है, जवाब वकील देगा।\n</NOTES>"] });
    await w.say("nagar nigam ka notice aaya hai jawab banana hai");
    await w.photo();
    await w.say("hamne tax bhar diya tha");
    await w.say("1");
    await w.settle();
    expect(w.toOwner()).toContain("बॉट ने यह ड्राफ्ट नहीं बनाया");
    expect(w.toOwner()).toContain("• यह न्यायालय का समन है, जवाब वकील देगा।");
    expect(w.rows[0].data.botDraft).toBeUndefined();
  });
});

describe("in the middle of the talk", () => {
  it("a question is answered and the talk goes on; it is no detail of the paper", async () => {
    const w = world({ says: (q) => (/kitne din/.test(q) ? { text: "Kagaz milne par draft jaldi ban jaata hai." } : null) });
    await w.say("kirayanama banwana hai");
    const r = await w.say("kitne din me milega?");
    expect(r).toContain("draft jaldi ban jaata hai");
    expect(r).toContain(GO_ON);
    expect(w.questions[0]).toBe("kitne din me milega? (किरायानामा)");
    expect(w.state().detail).toBeNull();
    await w.say("Dukan 4, 5000 mahina");
    expect(w.state().detail).toBe("Dukan 4, 5000 mahina");
  });

  it("what it costs: a will's fixed sum is known, else the assistant, else how to get the sum; with a request open too", async () => {
    const w = world();
    await w.say("vasiyat banwani hai");
    const will = await w.say("kharcha kitna lagega?");
    expect(will).toContain("कुल सरकारी खर्च");
    expect(will).toContain(GO_ON);
    expect(w.state()).toMatchObject({ mode: "draft", doc: "will", detail: null });
    const gift = world();
    await gift.say("daan patra banwana hai");
    expect(await gift.say("kharcha kitna lagega?")).toContain('लिखें: "दान पत्र का खर्च"');
    await gift.photo();
    expect(await gift.say("kharcha kitna lagega?")).toContain('लिखें: "दान पत्र का खर्च"');
    expect(gift.rows[0].data.otherDetail).toBeNull();
    // The document named: the calculator's own questions.
    const named = world();
    await named.say("daan patra banwana hai");
    expect(await named.say("daan patra ka kharch kitna aayega")).toContain("संपत्ति कहाँ है?");
  });

  it("another paper is ordered: that one now; the same order again: what to send, again", async () => {
    const w = world();
    await w.say("kirayanama banwana hai");
    expect(await w.say("kirayanama banwana hai")).toContain("हाँ, किरायानामे का ड्राफ्ट हम बना देंगे");
    expect(await w.say("nahi, vasiyat banwani hai")).toContain("हाँ, वसीयतनामे का ड्राफ्ट हम बना देंगे");
    expect(w.state()).toMatchObject({ doc: "will", detail: null });
    expect(await w.say("registry karwani hai")).toContain("पुरानी रजिस्ट्री");
    expect(w.state()).toBeNull();
  });

  it("'cancel' ends it, 'bas' only ends his words; a greeting leaves it", async () => {
    const w = world();
    await w.say("kirayanama banwana hai");
    expect(await w.say("cancel")).toContain("बंद कर दिया");
    expect(w.state()).toBeNull();
    await w.say("kirayanama banwana hai");
    await w.say("Dukan 4, 5000 mahina, 11 mahine");
    expect(await w.say("bas")).toContain(LANG_ASK);
    // What he has told is not lost for a "hello" or a wrong number; "मेनू" leaves it.
    expect(await w.say("Hello")).toBe(LANG_ASK);
    expect(await w.say("4")).toBe(LANG_ASK);
    expect(w.state()).toMatchObject({ detail: "Dukan 4, 5000 mahina, 11 mahine" });
    expect(await w.say("मेनू")).toContain("नंबर लिखें");
    expect(w.state()).toBeNull();
    await w.say("daan patra banwana hai");
    expect(await w.say("ok")).toBe(WHEN_READY);
    expect(w.state()).toMatchObject({ doc: "gift", detail: null });
    await w.photo();
    expect(await w.say("theek hai")).toBe(WHEN_READY);
    expect(w.rows[0].data.otherDetail).toBeNull();
    expect(await w.say("pita se bete ko")).toContain(LANG_ASK);
    expect(await w.say("hello")).toBe(LANG_ASK);
    expect(w.rows[0].data.otherDetail).toBe("pita se bete ko");
  });

  it("a word of the law in an order does not send it to the assistant", async () => {
    const w = world({ says: () => ({ text: "Jawab." }) });
    expect(await w.say("legal notice bhejna hai")).toContain("हाँ, सूचना पत्र (नोटिस) का ड्राफ्ट हम बना देंगे");
    expect(w.questions).toHaveLength(0);
  });

  it("after a day his words are new ones, after a week the papers too", async () => {
    const w = world({ says: () => ({ text: "Ji bilkul." }) });
    await w.say("daan patra banwana hai");
    w.later(TALK_MS + 60_000);
    await w.say("makan ka naksha kaha banta hai");
    expect(w.state()?.detail ?? null).toBeNull(); // not taken for the gift's details
    await w.photo();
    expect(w.rows[0].data.docKind).toBe("gift"); // but the photo still belongs to it
    const old = world();
    await old.say("daan patra banwana hai");
    old.later(TALK_FILES_MS + 60_000);
    expect(await old.photo()).toContain("आपको कौन सा दस्तावेज़ बनवाना है?");
  });

  it("court papers, an old date, 'what do you make?'", async () => {
    const w = world();
    expect(await w.say("talaq ka draft banana hai")).toBe(ADVOCATE_WORK);
    expect(await w.say("purani date me agreement banana hai")).toBe(NO_BACKDATE);
    expect(await w.say("kaun kaun se draft bante hai")).toBe(ALL_DRAFTS);
    await w.say("kirayanama banwana hai");
    expect(await w.say("pichhli date me bana do draft")).toBe(NO_BACKDATE);
    expect(w.state()).toMatchObject({ doc: "rent", detail: null });
  });

  it("the assistant says 'draft': the paper he named is started, without saying its law twice", async () => {
    const w = world({ says: () => ({ text: "Haan, iska draft yahan banta hai. Pehle nyayalay manzoor karta hai.", act: "draft" }) });
    const r = await w.say("कोर्ट की डिक्री के पालन में विक्रय पत्र का ड्राफ्ट है किसी के पास?");
    expect(r).toContain("Pehle nyayalay manzoor karta hai.");
    expect(r).toContain("हाँ, विक्रय पत्र (न्यायालय की डिक्री के पालन में) का ड्राफ्ट हम बना देंगे");
    expect(r).not.toContain("⚖️");
    expect(w.state()).toMatchObject({ doc: "court-sale", detail: null });
    // Ordered straight away it is a talk like every other.
    const direct = world();
    expect(await direct.say("court ki digri par vikray patra banwana hai")).toContain("⚖️ इसमें हारे हुए विक्रेता की जगह");
    expect(direct.questions).toHaveLength(0);
  });
});

describe("a finished draft waits for his word", () => {
  const finished = async () => {
    const w = world();
    await w.say("kirayanama banwana hai");
    await w.say("Dukan 4, 5000 mahina, 11 mahine");
    await w.say("1");
    await w.settle();
    await w.owner(`ड्राफ्ट ${w.ref()} भेजो`);
    return w;
  };
  it("a hello or the order for another paper is no correction; its details neither; then 'sahi hai' still is his word", async () => {
    const w = await finished();
    expect(await w.say("Hello")).toContain("नंबर लिखें");
    expect(await w.say("vasiyat bhi banwani hai")).toContain("हाँ, वसीयतनामे का ड्राफ्ट हम बना देंगे");
    expect(await w.say("Pita ki do dukan, dono beton ko aadhi aadhi")).toContain(LANG_ASK);
    expect(await w.say("1")).toContain("दस्तावेज़: वसीयतनामा");
    expect(w.rows[0].workStatus).toBe("DRAFT_READY");
    expect(await w.say("sahi hai")).toContain("पुष्टि दर्ज हो गई");
    expect(w.rows[0].workStatus).toBe("CUSTOMER_APPROVED");
  });
  it("what speaks of the draft is a correction", async () => {
    for (const t of ["isme kiraya 6000 likhna hai", "naam galat hai Ramesh hoga", "kirayanama ki jagah lease likhna chahiye"]) {
      const w = await finished();
      expect(await w.say(t), t).toContain("आपका सुधार दर्ज हो गया");
      expect(w.rows[0].workStatus).toBe("CORRECTION_REQUESTED");
    }
  });
});

describe("a restart of the server", () => {
  it("what was cut off is drafted then; not what has its draft, or will have none", async () => {
    const w = world();
    const row = (data: any, more: any = {}) => w.prisma.draftIntake.create({ data: { organizationId: "org-1", phone: CUSTOMER, step: "FINAL", status: "SUBMITTED", workStatus: "NEW", updatedAt: new Date(), data: { deedType: "other", docKind: "rent", requestedDeed: "kirayanama", otherDetail: "Dukan 4", ...data }, ...more } });
    await row({ botDraft: { status: "AWAITING_OWNER" } });
    await row({ noDraft: true });
    await row({}, { workStatus: "DONE" });
    const cut = await row({});
    expect(await w.bot.resume()).toBe(1);
    await w.settle();
    expect(w.asks).toHaveLength(1);
    expect(w.rows.find((r) => r.id === cut.id).data.botDraft.status).toBe("AWAITING_OWNER");
    expect(await w.bot.resume()).toBe(0);
  });
});

describe("details with words of the law in them", () => {
  it("are details, before and after the photo; only a plain question is asked of the assistant", async () => {
    const w = world({ says: () => ({ text: "Jawab." }) });
    await w.say("service provider ka notice aaya hai jawab banana hai");
    await w.say("is notice me stamp niyam dhara 27 likha hai, maine koi galti nahi ki");
    expect(w.questions).toHaveLength(0);
    expect(w.state().detail).toContain("dhara 27");
    await w.photo();
    await w.say("notice kab mila: 12 tarikh ko mila tha");
    expect(w.questions).toHaveLength(0);
    expect(w.rows[0].data.otherDetail).toContain("notice kab mila: 12 tarikh");
    expect(await w.say("kya licence cancel ho sakta hai?")).toContain("Jawab.");
    expect(w.rows[0].data.otherDetail).not.toContain("cancel ho sakta");
  });
  it("a short order breaks into the calculator's questions", async () => {
    const w = world();
    expect(await w.say("daan patra ka kharch")).toContain("संपत्ति कहाँ है?");
    expect(await w.say("kirayanama banwana hai")).toContain("हाँ, किरायानामे का ड्राफ्ट हम बना देंगे");
  });
});

describe("pages that come late", () => {
  const submitted = async (w: ReturnType<typeof world>) => {
    await w.say("daan patra banwana hai");
    await w.photo();
    await w.say("pita se bete ko");
    await w.say("1");
  };

  it("while the draft has not begun: into the same request, one draft", async () => {
    vi.stubEnv("WA_DRAFT_WAIT_MS", "60");
    const w = world();
    await submitted(w);
    expect(await w.photo()).toBe(`✅ पन्ना 2 मिल गया। यह अनुरोध ${w.ref()} में जोड़ दिया।`);
    expect(w.rows).toHaveLength(1);
    expect(w.asks).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 120));
    expect(w.asks).toHaveLength(1);
    expect(w.asks[0].messages[0].content.filter((c: any) => c.type === "image")).toHaveLength(2);
  });

  it("after it was written: kept, the owner decides; 'बदलो' then shows the model the new page only", async () => {
    const w = world();
    await submitted(w);
    await w.settle();
    expect(await w.photo()).toContain("दस्तावेज़ का नाम लिखें");
    expect(w.toOwner()).toContain(`ड्राफ्ट ${w.ref()} बदलो नए पन्ने के हिसाब से`);
    await w.owner(`ड्राफ्ट ${w.ref()} बदलो नए पन्ने के हिसाब से`);
    await w.settle();
    expect(w.asks[1].messages[0].content.filter((c: any) => c.type === "image")).toHaveLength(1);
    expect(w.ask(1)).toContain("1 more page(s) since then");
    // Another paper named first is another request.
    await w.say("kirayanama banwana hai");
    await w.photo();
    expect(w.rows).toHaveLength(2);
    // And after a quarter of an hour a file is a new matter.
    const x = world();
    await submitted(x);
    x.rows[0].data.submittedAt -= 16 * 60_000;
    await x.photo();
    expect(x.rows).toHaveLength(2);
  });
});
