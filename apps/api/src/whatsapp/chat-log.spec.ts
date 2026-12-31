import { ForbiddenException, Logger, NotFoundException } from "@nestjs/common";
import { WA_TEMPLATES } from "@sampada/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dayOf, heardIn, istMidnight, readWho, saidIn, whoText } from "./chat-log.js";
import { ChatLogService } from "./chat-log.service.js";
import { ChatsController } from "./chats.controller.js";
import { choicesOf, interactivePayload } from "./wa-choices.js";
import { templatePayload, WaOutboxService } from "./wa-outbox.service.js";
import { MENU_TEXT } from "./wa-smart.js";
import { WhatsappService } from "./whatsapp.service.js";

// Invented people and numbers only.
const ORG = "org-nsk";
const OWNER = "919000000001";
const STAFF = "919000000002";
const RAVI = "919000000011";
const SITA = "919000000012";
const VENDOR = "919000000013";
const now = new Date("2026-12-31T11:00:00Z"); // 4:30 PM in India
const ago = (min: number) => new Date(now.getTime() - min * 60_000);

/** Enough of Prisma for these queries; with /tmp/prismatry's set-up the same tests run on a real PostgreSQL. */
function memory(): any {
  const is = (v: any, c: any): boolean => {
    if (c === null || typeof c !== "object" || c instanceof Date) return c instanceof Date ? +v === +c : (v ?? null) === c;
    const low = (x: any) => (c.mode === "insensitive" ? String(x ?? "").toLowerCase() : String(x ?? ""));
    return (
      (!("not" in c) || (v ?? null) !== c.not) &&
      (!c.in || c.in.includes(v)) &&
      (!c.notIn || !c.notIn.includes(v)) &&
      (!c.gte || v >= c.gte) &&
      (!c.lt || (v != null && v < c.lt)) &&
      (!("contains" in c) || low(v).includes(low(c.contains)))
    );
  };
  const fits = (r: any, w: any = {}): boolean =>
    Object.entries(w).every(([k, c]: [string, any]) => (k === "AND" ? c.every((x: any) => fits(r, x)) : k === "OR" ? c.some((x: any) => fits(r, x)) : is(r[k], c)));
  const table = (key: string, defaults: any = {}) => {
    const rows: any[] = [];
    const put = (r: any, data: any) => {
      for (const [k, v] of Object.entries(data) as [string, any][]) r[k] = v && typeof v === "object" && "increment" in v ? (r[k] ?? 0) + v.increment : v;
      return r;
    };
    return {
      rows,
      create: async ({ data }: any) => {
        if (rows.some((r) => r[key] === data[key] && data[key] != null)) throw Object.assign(new Error("unique"), { code: "P2002" });
        rows.push({ createdAt: new Date(), ...defaults, ...data });
      },
      upsert: async ({ where, create, update }: any) => {
        const r = rows.find((x) => fits(x, where));
        return r ? put(r, update) : void rows.push({ ...defaults, ...create });
      },
      updateMany: async ({ where, data }: any) => ({ count: rows.filter((r) => fits(r, where)).map((r) => put(r, data)).length }),
      deleteMany: async ({ where }: any) => {
        const gone = rows.filter((r) => fits(r, where));
        for (const g of gone) rows.splice(rows.indexOf(g), 1);
        return { count: gone.length };
      },
      count: async ({ where }: any = {}) => rows.filter((r) => fits(r, where)).length,
      findUnique: async ({ where }: any) => rows.find((r) => fits(r, where)) ?? null,
      findMany: async ({ where, orderBy, take }: any = {}) => {
        const [by, dir] = Object.entries(orderBy ?? {})[0] ?? [];
        const out = rows.filter((r) => fits(r, where));
        if (by) out.sort((a, b) => (+a[by] - +b[by]) * (dir === "desc" ? -1 : 1));
        return out.slice(0, take ?? out.length);
      },
    };
  };
  return {
    waContact: table("phone", { inboundCount: 0 }),
    waChatMessage: table("id"),
    draftIntake: table("id", { status: "ACTIVE" }),
    callbackRequest: table("id", { status: "NEW" }),
    appProvider: table("id"),
    membership: { findMany: async () => [{ user: { mobile: "90000 00002" } }, { user: { mobile: null } }, { user: null }] },
  };
}
const world = async (): Promise<{ db: any; chats: ChatLogService }> => {
  const db = (globalThis as any).__chatDb ? await (globalThis as any).__chatDb(ORG, "9000000002") : memory();
  return { db, chats: new ChatLogService(db) };
};
const text = (id: string, body: string) => ({ id, type: "text", text: { body } });

beforeEach(() => {
  vi.stubEnv("WA_DEFAULT_ORG_ID", ORG);
  vi.stubEnv("WA_OWNER_NUMBERS", OWNER);
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, level).mockImplementation((() => {}) as never);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the words of a message", () => {
  it("as the customer sent it", () => {
    expect(heardIn(text("1", " bandhak mukti ka kharcha "))).toEqual({ kind: "text", text: "bandhak mukti ka kharcha" });
    expect(heardIn({ type: "interactive", interactive: { button_reply: { id: "c:2", title: "2. खर्च" } } }).text).toBe("2. खर्च");
    expect(heardIn({ type: "interactive", interactive: { list_reply: { id: "c:5", title: "5. बंधक / EM (लो…", description: "बंधक / EM (लोन)" } } }).text).toBe("बंधक / EM (लोन)");
    expect(heardIn({ type: "button", button: { text: "मैं करूँगा" } }).text).toBe("मैं करूँगा");
    expect(heardIn({ type: "document", document: { filename: "registry.pdf", caption: "purani registry" } })).toEqual({ kind: "document", text: "registry.pdf\npurani registry" });
    expect(heardIn({ type: "image", image: {} })).toEqual({ kind: "image", text: "" });
    expect(heardIn({ type: "location", location: { latitude: 26.2, longitude: 78.1 } })).toEqual({ kind: "location", text: "26.2, 78.1" });
    for (const m of [{ type: "sticker" }, { type: "unsupported" }, {}, null]) expect(heardIn(m)).toEqual({ kind: "other", text: "" });
  });

  it("as we sent it: a menu with its options, a template with its words filled in", () => {
    const menu = saidIn(interactivePayload(choicesOf(MENU_TEXT)!))!;
    expect(menu.kind).toBe("text");
    expect(menu.text.split("\n").filter((l) => l.startsWith("▫️")).length).toBeGreaterThan(3);
    const t = WA_TEMPLATES.status;
    expect(saidIn({ type: "template", template: templatePayload({ name: t.name, language: t.language, params: ["AB12CD", "ड्राफ्ट तैयार है"] }) })!.text).toBe(
      "नमस्ते, नागरिक सेवा केंद्र से सूचना: अनुरोध नंबर AB12CD — ड्राफ्ट तैयार है। धन्यवाद।",
    );
    expect(saidIn({ type: "document", document: { id: "9", filename: "draft.pdf", caption: "देखिए" } })).toEqual({ kind: "document", text: "draft.pdf\nदेखिए" });
    for (const m of [{ status: "read" }, {}, null]) expect(saidIn(m)).toBeNull();
  });
});

describe("the owner asks on WhatsApp who wrote", () => {
  it.each([
    ["ab bot pe kis kis ne msg kiye mujhe dekhna hai", "today"],
    ["aaj kisne message kiya", "today"],
    ["kis kis ne massage kiya hai", "today"],
    ["bot par kaun kaun aaya", "today"],
    ["आज किस-किस ने मैसेज किया", "today"],
    ["बॉट पर कौन कौन आया", "today"],
    ["kal kisne msg kiya tha", "yesterday"],
    ["कल किसने मैसेज किया", "yesterday"],
    ["is hafte kitne logo ne bot ko msg kiya", "week"],
    ["7 दिन में कितने लोगों ने मैसेज किया", "week"],
    ["chat dikhao", "today"],
    ["चैट", "today"],
    ["WhatsApp chat list", "today"],
  ])("%s → %s", (q, when) => expect(readWho(q)).toBe(when));

  it.each([
    "haziri kisne nahi lagai",
    "vasiyat kisne likhi hai ye kaise pata chalega",
    "Rahul ko bolo kis kis ne msg kiya hai pata kare",
    "sab party ko msg bhejo ki kis ne paper nahi diya",
    "registry ka kharcha",
    "chat gpt kya hai",
    "kaun kaun chutti par hai",
    "",
  ])("another matter: %s", (q) => expect(readWho(q)).toBeNull());

  it("the answer: name, number, time and his last words; no more than fits into one message", () => {
    const p = { phone: RAVI, name: "Ravi Test", lastAt: ago(10).toISOString(), lastText: "bandhak mukti\nka kharcha", lastKind: "text" as const };
    expect(whoText("today", [p], 1, "https://x/chats", now)).toBe('📩 आज (31-12-2026) बॉट पर 1 व्यक्ति ने लिखा:\n\n1. Ravi Test, 90000 00011, 4:20 PM\n    "bandhak mukti ka kharcha"\n\nपूरी बातचीत: https://x/chats');
    expect(whoText("today", [], 0, "https://x/chats", now)).toContain("किसी ग्राहक ने नहीं लिखा");
    expect(whoText("today", [{ ...p, lastText: "26.2183, 78.1828", lastKind: "location" }], 1, "https://x/chats", now)).toContain('\n    "📍 जगह"\n');
    const many = Array.from({ length: 40 }, () => ({ ...p, name: "न".repeat(60), lastText: "क".repeat(200), lastKind: "image" as const }));
    const long = whoText("week", many, 90, "https://app.example.com/chats", now);
    expect(long.length).toBeLessThan(4096);
    expect(long).toContain("… और 65");
    expect(long).toContain("31-12 4:20 PM");
  });

  it("a day begins at midnight in India", () => {
    expect(istMidnight(new Date("2026-12-31T18:29:00Z")).toISOString()).toBe("2026-12-30T18:30:00.000Z");
    expect(istMidnight(new Date("2026-12-31T18:31:00Z")).toISOString()).toBe("2026-12-31T18:30:00.000Z");
    expect(dayOf(new Date("2026-12-31T18:31:00Z"))).toBe("01-01-2027");
  });
});

describe("keeping and showing", () => {
  it("every message of a customer, his name and last words; the office's own people are left out", async () => {
    const { chats } = await world();
    await chats.heard(text("m1", "namaste"), RAVI, "Ravi Test", ago(30));
    await chats.said(RAVI, { type: "text", text: { body: "नमस्ते! क्या मदद करूँ?" } }, "w1", ago(29));
    await chats.heard(text("m2", "mera aadhaar 2345 6789 0123"), RAVI, "", ago(20));
    await chats.heard(text("m3", "haziri"), STAFF, "Staff", ago(10));
    await chats.heard(text("m4", "kaam: phone karna"), OWNER, "Owner", ago(10));
    await chats.said(OWNER, { type: "text", text: { body: "दर्ज हुआ" } }, "w2", ago(10));
    const list = await chats.people({ since: "all" }, now);
    expect(list.counts).toEqual({ today: 1, week: 1, all: 1 });
    expect(list.data).toEqual([{ phone: RAVI, name: "Ravi Test", lastAt: ago(20).toISOString(), lastText: "mera aadhaar XXXX XXXX 0123", lastKind: "text", unread: true, messages: 2, requestId: null, requestRef: null, tags: [] }]);
    const chat = (await chats.chat(RAVI, null, now))!;
    expect(chat.data.map((m) => [m.out, m.text])).toEqual([
      [false, "namaste"],
      [true, "नमस्ते! क्या मदद करूँ?"],
      [false, "mera aadhaar XXXX XXXX 0123"],
    ]);
    // Opened: no longer new; a message after that makes it new again.
    expect((await chats.people({ since: "all" }, now)).data[0]!.unread).toBe(false);
    await chats.heard(text("m5", "ok"), RAVI, "", new Date(now.getTime() + 60_000));
    expect((await chats.people({ since: "all" }, now)).data[0]!.unread).toBe(true);
    for (const p of [STAFF, OWNER, "919000000099"]) expect(await chats.chat(p, null, now)).toBeNull();
  });

  it("a voice note gets its words later; the same message twice, or a database that is away, breaks nothing", async () => {
    const { chats } = await world();
    await chats.heard({ id: "a1", type: "audio", audio: { id: "9" } }, SITA, "Sita Test", ago(5));
    expect((await chats.people({ since: "today" }, now)).data[0]).toMatchObject({ lastKind: "audio", lastText: "" });
    await chats.spoken("a1", SITA, "daan patra ka kharcha");
    expect((await chats.people({ since: "today" }, now)).data[0]!.lastText).toBe("daan patra ka kharcha");
    expect((await chats.chat(SITA, null, now))!.data[0]).toMatchObject({ kind: "audio", text: "daan patra ka kharcha" });
    await chats.heard({ id: "a1", type: "audio" }, SITA, "Sita Test", ago(5));
    expect((await chats.chat(SITA, null, now))!.data).toHaveLength(1);
    await new ChatLogService({} as any).heard(text("z", "x"), SITA, "");
    await new ChatLogService({} as any).said(SITA, { type: "text", text: { body: "x" } }, "z");
  });

  it("people of before are in the list without words; requests, calls, providers and blocked ones are marked", async () => {
    const { db, chats } = await world();
    await db.waContact.create({ data: { phone: SITA, lastInboundAt: ago(3 * 1440), blockedAt: ago(3 * 1440), blockReason: "spam" } });
    await db.waContact.create({ data: { phone: VENDOR, lastInboundAt: ago(40 * 1440) } });
    await db.appProvider.create({ data: { id: "p1", organizationId: ORG, number: 1, account: "a1", phone: VENDOR, name: "Vendor Test", role: "vendor", licence: "L1", district: "bhopal", status: "OK" } });
    await db.draftIntake.create({ data: { id: "req-old-000001", organizationId: ORG, phone: RAVI, customerName: "रवि परीक्षण", status: "SUBMITTED", step: "DONE", createdAt: ago(100) } });
    await db.draftIntake.create({ data: { id: "req-new-00ab12", organizationId: ORG, phone: RAVI, customerName: null, status: "SUBMITTED", step: "DONE", createdAt: ago(50) } });
    await db.callbackRequest.create({ data: { id: "c1", organizationId: ORG, number: 1, phone: RAVI, purpose: "रजिस्ट्री", status: "NEW" } });
    await chats.heard(text("m1", "namaste"), RAVI, "🙏 ravi", ago(1));
    const list = await chats.people({ since: "all" }, now);
    expect(list.counts).toEqual({ today: 1, week: 2, all: 3 });
    expect(list.data.map((p) => [p.phone, p.name, p.tags, p.unread, p.requestRef])).toEqual([
      [RAVI, "रवि परीक्षण", ["call"], true, "00AB12"],
      [SITA, null, ["blocked"], false, null],
      [VENDOR, "Vendor Test", ["provider"], false, null],
    ]);
    expect(list.data[1]).toMatchObject({ lastText: null, lastKind: null, messages: 0 });
    expect((await chats.people({ since: "week" }, now)).data).toHaveLength(2);
    const found = async (q: string) => (await chats.people({ since: "all", q }, now)).data.map((p) => p.phone);
    expect(await found("परीक्षण")).toEqual([RAVI]);
    expect(await found("RAVI")).toEqual([RAVI]);
    expect(await found("00000 012")).toEqual([SITA]);
    expect(await found("+91 90000 00013")).toEqual([VENDOR]);
    expect(await found("nobody")).toEqual([]);
    expect((await chats.chat(VENDOR, null, now))!.data).toEqual([]);
  });

  it("long lists and long chats come in parts", async () => {
    const { db, chats } = await world();
    for (let i = 0; i < 53; i++) await db.waContact.create({ data: { phone: `9180000000${String(i).padStart(2, "0")}`, lastInboundAt: ago(i + 1) } });
    const first = await chats.people({ since: "all" }, now);
    expect([first.data.length, first.more]).toEqual([50, true]);
    const next = await chats.people({ since: "all", before: new Date(first.data.at(-1)!.lastAt) }, now);
    expect([next.data.length, next.more, next.data[0]!.phone]).toEqual([3, false, "918000000050"]);
    for (let i = 0; i < 103; i++) await chats.heard(text(`l${i}`, `line ${i}`), RAVI, "", ago(200 - i));
    const last = (await chats.chat(RAVI, null, now))!;
    expect([last.data.length, last.more, last.data.at(-1)!.text, last.data[0]!.text]).toEqual([100, true, "line 102", "line 3"]);
    const before = (await chats.chat(RAVI, new Date(last.data[0]!.at), now))!;
    expect([before.data.map((m) => m.text), before.more]).toEqual([["line 0", "line 1", "line 2"], false]);
  });

  it("after 30 days the words are gone, who wrote stays; 0 days keeps no words at all", async () => {
    const { chats } = await world();
    await chats.heard(text("o1", "purani baat"), SITA, "Sita Test", ago(31 * 1440));
    await chats.heard(text("n1", "nayi baat"), RAVI, "Ravi Test", ago(29 * 1440));
    expect(await chats.purge(now)).toBe(1);
    expect((await chats.people({ since: "all" }, now)).data.map((p) => [p.name, p.lastText])).toEqual([["Ravi Test", "nayi baat"], ["Sita Test", null]]);
    expect((await chats.chat(SITA, null, now))!.data).toEqual([]);
    vi.stubEnv("WA_CHAT_DAYS", "0");
    await chats.heard(text("n2", "kuch nahi rakhna"), RAVI, "", now);
    await chats.said(RAVI, { type: "text", text: { body: "ठीक" } }, "w9", now);
    expect((await chats.people({ since: "today" }, now)).data[0]).toMatchObject({ name: "Ravi Test", lastText: null, messages: 2 });
    expect((await chats.chat(RAVI, null, now))!.data).toHaveLength(1);
  });

  it("the owner's question: today, yesterday (also who wrote again today), the week", async () => {
    const { chats } = await world();
    await chats.heard(text("y1", "kal ki baat"), RAVI, "Ravi Test", ago(1440));
    await chats.heard(text("t1", "aaj ki baat"), RAVI, "Ravi Test", ago(5));
    await chats.heard(text("w1", "somvar"), SITA, "Sita Test", ago(3 * 1440));
    const [today] = (await chats.ownerText("aaj kis kis ne msg kiya", now))!;
    expect(today).toContain('1. Ravi Test, 90000 00011, 4:25 PM\n    "aaj ki baat"');
    expect(today).not.toContain("Sita");
    expect(today).toContain("https://app.nsk.mpe-registry.com/chats");
    const [kal] = (await chats.ownerText("kal kisne msg kiya", now))!;
    expect(kal).toContain("📩 कल (30-12-2026) बॉट पर 1 व्यक्ति ने लिखा:");
    expect(kal).toContain('"kal ki baat"');
    expect((await chats.ownerText("is hafte kisne msg kiya", now))![0]).toContain("2 लोगों ने लिखा");
    expect(await chats.ownerText("kaam: Rahul ko phone karna", now)).toBeNull();
  });
});

describe("the page asks", () => {
  const page = async (role: string, organizationId = ORG) => {
    const { chats } = await world();
    await chats.heard(text("m1", "namaste"), RAVI, "Ravi Test");
    return new ChatsController(chats, { get: () => ({ organizationId, userId: "u1", role }) } as any);
  };
  it("owner and admin only, and only of the office whose number it is", async () => {
    const own = await page("OWNER");
    expect((await own.list({})).data).toHaveLength(1);
    expect((await own.one(RAVI, {})).data[0]!.text).toBe("namaste");
    await expect(own.one("919999999999", {})).rejects.toThrow(NotFoundException);
    await expect(own.one("x' or 1", {})).rejects.toThrow(NotFoundException);
    await expect((await page("EMPLOYEE")).list({})).rejects.toThrow(ForbiddenException);
    const other = await page("OWNER", "org-other");
    expect(await other.list({})).toMatchObject({ data: [], counts: { all: 0 } });
    await expect(other.one(RAVI, {})).rejects.toThrow(NotFoundException);
  });
});

describe("from the webhook to the page", () => {
  it("a customer's message and the bot's answers are kept, also what the office sends; the owner's question is answered, not a task", async () => {
    vi.stubEnv("WA_DEBOUNCE_MS", "0");
    vi.stubEnv("WA_ACCESS_TOKEN", "t");
    vi.stubEnv("WA_PHONE_NUMBER_ID", "1");
    const { db, chats } = await world();
    let n = 0;
    const sent: any[] = [];
    vi.stubGlobal("fetch", async (_u: string, o: any) => {
      const body = JSON.parse(o.body);
      if (body.status === "read") return { ok: true, status: 200, json: async () => ({}) };
      sent.push(body);
      return { ok: true, status: 200, json: async () => ({ messages: [{ id: `out-${++n}` }] }) };
    });
    const outbox = new WaOutboxService(db, chats);
    const ownerHandle = vi.fn(async () => ["काम दर्ज हुआ"]);
    const wa = new WhatsappService(
      { ...db, waInboundMessage: { create: async () => ({}) }, draftIntake: { ...db.draftIntake, findFirst: async () => null } } as any,
      { hasActive: async () => false } as any,
      outbox,
      { handleReply: async () => null, flushPending: async () => undefined } as any,
      {
        allowInbound: async () => true,
        isBlocked: async () => false,
        checkAbuse: async () => false,
        handle: async () => ({ route: "menu", replies: [MENU_TEXT], force: true }),
      } as any,
      { isOwner: (p: string) => p === OWNER, inCustomerTest: async () => false, handle: ownerHandle, linkRequest: async () => undefined } as any,
      { handle: async () => null, ownerText: async () => null } as any,
      undefined, undefined, undefined, undefined, undefined, undefined,
      chats,
    );
    const come = (from: string, name: string, msg: any) => wa.handlePayload({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { contacts: [{ profile: { name } }], messages: [{ from, ...msg }] } }] }] });
    await come(RAVI, "Ravi Test", text("in-1", "hello"));
    await outbox.post(RAVI, { type: "text", text: { body: "ऑफिस से: आपका काम हो गया" } });
    await vi.waitFor(async () => expect((await chats.chat(RAVI, null))!.data).toHaveLength(3));
    const chat = (await chats.chat(RAVI, null))!;
    expect(chat.person).toMatchObject({ name: "Ravi Test", messages: 1, lastText: "hello" });
    expect(chat.data.map((m) => m.out)).toEqual([false, true, true]);
    expect(chat.data[1]!.text).toContain("▫️");
    expect(chat.data[2]!.text).toBe("ऑफिस से: आपका काम हो गया");
    await come(OWNER, "Owner", text("in-2", "ab bot pe kis kis ne msg kiye mujhe dekhna hai"));
    expect(ownerHandle).not.toHaveBeenCalled();
    expect(sent.at(-1).to).toBe(OWNER);
    expect(sent.at(-1).text.body).toContain("Ravi Test, 90000 00011");
    await come(OWNER, "Owner", text("in-3", "kaam: Rahul ko kal phone karna"));
    expect(ownerHandle).toHaveBeenCalledTimes(1);
    expect((await chats.people({ since: "all" })).counts.all).toBe(1);
  });
});
