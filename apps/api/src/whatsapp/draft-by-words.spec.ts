import { Logger } from "@nestjs/common";
import { DEFAULT_ATTENDANCE_SETTINGS } from "@sampada/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const media = new Map<string, Buffer>();
vi.mock("./wa-media.js", () => ({
  putMedia: vi.fn(async (k: string, b: Buffer) => void media.set(k, b)),
  readMedia: vi.fn(async (k: string) => media.get(k) ?? Buffer.from("%PDF-1.4")),
  deleteMedia: vi.fn(async () => undefined),
}));
import { wantsDeedMade } from "./document-words.js";
import { BotDraftService } from "./bot-draft.service.js";
import { DraftIntakeService } from "./draft-intake.service.js";
import { FrontDoorService } from "./front-door.service.js";

const C = "919876543210";
const OWNER = "919111111111";
const DEED = "संशोधन विलेख\n" + "यह संशोधन विलेख ________ को ग्वालियर में निष्पादित किया गया। ".repeat(8);
const ANSWER = `<DEED>\n${DEED}\n</DEED>\n<FILL>\n- तारीख\n</FILL>\n<NOTES>\n</NOTES>`;
function sse(text: string) {
  const ev = [
    { type: "message_start", message: { usage: { input_tokens: 10 } } },
    { type: "content_block_delta", delta: { type: "text_delta", text } },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 10 } },
  ];
  return new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(ev.map((e) => `data: ${JSON.stringify(e)}\n`).join(""))), c.close()) }));
}

let calls: any[] = [];
beforeEach(() => {
  for (const l of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, l).mockImplementation((() => undefined) as never);
  vi.stubEnv("ANTHROPIC_API_KEY", "k");
  vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
  vi.stubEnv("WA_TAP_CHOICES", "off");
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init: any) => (calls.push(JSON.parse(init.body)), sse(ANSWER))));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** The customer's phone as the webhook routes it: an open draft request → intake, else the front door; a file → intake. */
function phone() {
  const contacts = new Map<string, any>();
  const rows: any[] = [];
  const sent: any[] = [];
  const prisma: any = {
    waContact: {
      findUnique: async ({ where }: any) => contacts.get(where.phone) ?? null,
      upsert: async ({ where, create, update }: any) => {
        const c = contacts.get(where.phone);
        contacts.set(where.phone, c ? { ...c, ...update } : { gibberishStreak: 0, ...create });
      },
      update: async ({ where, data }: any) => contacts.set(where.phone, { ...(contacts.get(where.phone) ?? {}), ...data }),
      updateMany: async ({ where, data }: any) => (contacts.set(where.phone, { ...(contacts.get(where.phone) ?? {}), ...data }), { count: 1 }),
    },
    draftIntake: {
      findFirst: async ({ where }: any) => rows.find((r) => (where.id ? r.id === where.id : r.phone === where.phone && r.status === "ACTIVE")) ?? null,
      findMany: async () => rows.filter((r) => r.status === "SUBMITTED"),
      update: async ({ where, data }: any) => Object.assign(rows.find((r) => r.id === where.id), data),
      create: async ({ data }: any) => {
        const r = { id: `cmrq${rows.length}xyzab1c2`, status: "ACTIVE", ...data };
        rows.push(r);
        return r;
      },
      count: async () => 0,
    },
    deedTemplate: { create: async () => ({}), findFirst: async () => null, findMany: async () => [] },
    membership: { findFirst: async () => ({ userId: "u" }), findMany: async () => [] },
    waOfficeFeeConfig: { findUnique: async () => null },
  };
  prisma.$unscoped = prisma; // the archive is read without a signed-in user
  const outbox: any = {
    ownerNumbers: async () => [OWNER],
    alertOwners: vi.fn(async () => 1),
    inWindow: async () => true,
    post: async () => ({ ok: false }),
    send: vi.fn(async (m: any) => (sent.push(m), { id: `n${sent.length}`, status: "SENT" })),
  };
  const bot = new BotDraftService(prisma, outbox);
  const intake = new DraftIntakeService(prisma, { extract: async () => ({ isSaleDeed: true, documentType: "विक्रय पत्र" }) } as any, {} as any, {} as any, outbox, { classify: async () => null } as any, undefined, bot);
  const settings = { ...DEFAULT_ATTENDANCE_SETTINGS, startTime: "10:30", endTime: "19:00", weeklyOff: [0] };
  // The AI assistant is on in production: here it never answers, so the rule-based path must.
  const front = new FrontDoorService(prisma, outbox, {} as any, { lookup: async () => null } as any, { create: async () => ({ number: 7 }) } as any, { reply: async () => null } as any, { settings: async () => settings, holidays: async () => [] } as any);
  const ctx = { phone: C, name: "दिनेश" };
  return {
    sent,
    rows,
    outbox,
    settle: () => new Promise((r) => setTimeout(r, 30)),
    text: async (t: string): Promise<string> => {
      if (await intake.hasActive(C)) return ((await intake.handleText(ctx, t)) ?? []).join("\n");
      const r = await front.handle(C, t, async () => intake.handleText(ctx, t));
      return r.replies.join("\n");
    },
    file: async () => (await intake.handleDocument(ctx, { buf: Buffer.from("%PDF-1.4"), mime: "application/pdf", key: "whatsapp/org-1/r.pdf" } as any)).join("\n"),
  };
}

const ASKS = [
  ["Draft bana doge kya sansodhan ka...??", "संशोधन विलेख"],
  ["sansodhan ka draft chahiye", "संशोधन विलेख"],
  ["संशोधन विलेख बनवाना है", "संशोधन विलेख"],
  ["registry me galti hai sudharni hai", "संशोधन विलेख"],
  ["registry mein sudhar karwana hai", "संशोधन विलेख"],
  ["correction deed banana hai", "संशोधन विलेख"],
  ["Sansodhan karwana hai", "संशोधन विलेख"],
  ["pita ka naam galat likh gaya registry me theek karna hai", "संशोधन विलेख"],
  ["रजिस्ट्री में नाम गलत है सुधार करवाना है", "संशोधन विलेख"],
  ["dan patra banwana hai", "दान पत्र"],
  ["daan patra chahiye", "दान पत्र"],
  ["hak tyag ka draft bana do", "हक त्याग पत्र"],
  ["वसीयत लिखवानी है", "वसीयतनामे"],
  ["mukhtarnama banwana hai", "मुख्तारनामे"],
  ["kirayanama chahiye", "किरायानामे"],
  ["anubandh banwana hai", "अनुबंध पत्र"],
  ["batwara ka draft chahiye", "बंटवारा"],
];

describe("asked in words first (07-12: 'Draft bana doge kya sansodhan ka' went to the office as a question)", () => {
  it.each(ASKS)("'%s' → yes, %s, send papers", async (ask, kind) => {
    const p = phone();
    const r = await p.text(ask);
    expect(r).toContain(`${kind}`);
    expect(r).toContain("ड्राफ्ट हम बना देंगे");
    expect(p.outbox.alertOwners).not.toHaveBeenCalled(); // not a question for the office
  });

  it("the exact phone chat: ask → 'Buyer's father name' → 'Registry' → PDF → drafted, Word to the owner, nothing asked again", async () => {
    const p = phone();
    expect(await p.text("Draft bana doge kya sansodhan ka...??")).toContain("संशोधन विलेख का ड्राफ्ट हम बना देंगे");
    expect(await p.text("Buyer's father name")).toContain("नोट कर लिया");
    expect(await p.text("Registry")).toContain("नोट कर लिया");
    expect(await p.file()).toContain("ड्राफ्ट किस भाषा में चाहिए? नंबर लिखें:\n1. हिंदी\n2. English");
    expect(calls).toHaveLength(0);
    expect(await p.text("1")).toContain("अनुरोध दर्ज");
    await p.settle();
    expect(calls).toHaveLength(1);
    const ask = calls[0].messages[0].content.at(-1).text;
    expect(ask).toContain("संशोधन विलेख (Correction Deed)");
    expect(ask).toContain("Buyer's father name");
    expect(calls[0].messages[0].content[0].type).toBe("document");
    expect(p.sent.filter((m) => m.to === OWNER && m.document)).toHaveLength(1);
  });

  it("ask → PDF straight away → bot asks what is wrong → answer → drafted", async () => {
    const p = phone();
    await p.text("sansodhan ka draft chahiye");
    expect(await p.file()).toContain("क्या गलत लिखा है");
    expect(await p.text("kreta ke pita ka naam ramlal galat hai sahi rampal hai")).toContain("किस भाषा में");
    expect(await p.text("hindi me")).toContain("अनुरोध दर्ज");
    await p.settle();
    expect(calls[0].messages[0].content.at(-1).text).toContain("ramlal galat");
  });

  it("PDF first, then the words (the old way) still works", async () => {
    const p = phone();
    await p.file();
    await p.text("3");
    expect(await p.text("sansodhan")).toContain("क्या गलत लिखा है");
  });

  it.each(["sansodhan vilekh kya hota hai?", "daan patra me kitna kharcha lagega", "वसीयत की फीस कितनी है"])("'%s' is a question / cost, not 'make one'", (t) => {
    expect(wantsDeedMade(t)).toBeNull();
  });

  it("waiting for papers, 'Hi' or a menu number leaves it", async () => {
    const p = phone();
    await p.text("dan patra banwana hai");
    expect(await p.text("Hi")).toContain("या नंबर लिखें");
  });
});
