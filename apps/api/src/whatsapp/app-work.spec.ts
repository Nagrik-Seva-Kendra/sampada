import { DEFAULT_ATTENDANCE_SETTINGS } from "@sampada/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppCall } from "./app-call.js";
import { average, awake, JOIN, type Lead, leadText, listText, mayKnock, officeDue, type Provider, rankOf, readOwner, rounds, saysTake, secondDue, sees, takenText, wishHi } from "./app-work.js";
import { AppWorkService, type Who } from "./app-work.service.js";

const ist = (s: string) => new Date(`${s}+05:30`);
const DAY = ist("2026-12-31T11:00"); // a Thursday
const min = (n: number, from = DAY) => new Date(from.getTime() + n * 60_000);
const OWNER = "919000000001";

/** The three tables in memory: conditions, order, defaults and the unique keys of the real ones. */
function memory() {
  const KEYS: Record<string, string[][]> = { appProvider: [["organizationId", "number"], ["organizationId", "account"]], appLead: [], appLeadTake: [["leadId", "seat"], ["leadId", "providerId"]] };
  const FRESH: Record<string, any> = {
    appProvider: { firm: null, status: "WAIT", paused: false, starSum: 0, starCount: 0, starsFrom: null, lowAt: null, decidedAt: null },
    appLead: { name: null, cost: null, status: "OPEN", told: 0, toldAt: null, secondAt: null },
    appLeadTake: { stars: null, starsAt: null },
  };
  let seq = 0;
  const same = (x: any, y: any) => (x instanceof Date && y instanceof Date ? x.getTime() === y.getTime() : x === y);
  const fits = (row: any, where: any = {}) =>
    Object.entries(where).every(([k, v]: [string, any]) => {
      const x = row[k];
      if (v === null || typeof v !== "object" || v instanceof Date) return same(x, v);
      return Object.entries(v).every(([op, y]: [string, any]) => (op === "in" ? y.includes(x) : op === "not" ? !same(x, y) : x !== null && (op === "gte" ? x >= y : op === "lte" ? x <= y : op === "lt" ? x < y : false)));
    });
  const table = (name: string) => {
    let rows: any[] = [];
    const find = (a: any = {}) => {
      const [k, dir] = Object.entries(a.orderBy ?? {})[0] ?? [];
      const all = rows.filter((r) => fits(r, a.where));
      return (k ? [...all].sort((x, y) => (+x[k] - +y[k]) * (dir === "desc" ? -1 : 1)) : all).slice(0, a.take ?? 1e9).map((r) => ({ ...r }));
    };
    const check = (row: any) => {
      for (const key of KEYS[name]!) if (rows.some((r) => r.id !== row.id && key.every((k) => same(r[k], row[k])))) throw Object.assign(new Error("unique"), { code: "P2002" });
    };
    return {
      findMany: async (a?: any) => find(a),
      findFirst: async (a?: any) => find(a)[0] ?? null,
      findUnique: async (a: any) => find(a)[0] ?? null,
      create: async ({ data }: any) => {
        const row = { id: `${name}-${++seq}`, createdAt: new Date(), ...FRESH[name], ...data };
        check(row);
        rows.push(row);
        return { ...row };
      },
      update: async ({ where, data }: any) => {
        const row = rows.find((r) => fits(r, where));
        check({ ...row, ...data });
        return { ...Object.assign(row, data) };
      },
      updateMany: async ({ where, data }: any) => {
        const hit = rows.filter((r) => fits(r, where));
        hit.forEach((r) => Object.assign(r, data));
        return { count: hit.length };
      },
      deleteMany: async ({ where }: any) => {
        const n = rows.length;
        rows = rows.filter((r) => !fits(r, where));
        return { count: n - rows.length };
      },
    };
  };
  return { appProvider: table("appProvider"), appLead: table("appLead"), appLeadTake: table("appLeadTake") };
}
/** Set by whoever wants the same checks on a real database. */
const makeDb: () => Promise<any> = (globalThis as any).__appWorkDb ?? (async () => memory());

const customer = (n: number): Who => ({ id: `c${n}`, phone: `9190000002${String(n).padStart(2, "0")}`, name: `ग्राहक ${n}` });
const man = (n: number): Who => ({ id: `p${n}`, phone: `9190000001${String(n).padStart(2, "0")}`, name: null });
const wish = (who: Who, over: Partial<AppCall> = {}): AppCall => ({ phone: who.phone!, when: "evening", what: "1,000 वर्ग फुट प्लॉट", place: "कोलार मुख्य मार्ग, भोपाल", cost: 929033, role: "self", district: "bhopal", ...over });
const joins = (n: number, over = {}) => JOIN.parse({ on: true, role: "writer", name: `लेखक ${n}`, firm: "", licence: `BPL/2024/${n}`, district: "bhopal", ...over });

describe("customers for the service providers of a district", () => {
  let db: any, w: AppWorkService, sent: { to: string; text: string; ids: string[] }[], calls: any[], windowOpen: Set<string>;
  beforeEach(async () => {
    vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
    vi.stubEnv("WA_OWNER_NUMBERS", OWNER);
    vi.stubEnv("WA_ACCESS_TOKEN", "x");
    db = await makeDb();
    sent = [];
    calls = [];
    windowOpen = new Set([OWNER]);
    const outbox = {
      inWindow: async (to: string) => windowOpen.has(to),
      post: async (to: string, m: any) => (sent.push({ to, text: m.interactive.body.text, ids: m.interactive.action.buttons.map((b: any) => b.reply.id) }), { ok: true }),
      deliverDirect: async (to: string, text: string, t: any) => (sent.push({ to, text, ids: [`template:${t?.name}`, ...(t?.buttons ?? [])] }), { status: "SENT" }),
    };
    const callback = { create: async (c: any) => (calls.push(c), { number: calls.length }) };
    const prisma = { ...Object.fromEntries(["appProvider", "appLead", "appLeadTake"].map((k) => [k, db[k]])), callbackRequest: { findFirst: async () => null } };
    w = new AppWorkService(prisma as any, outbox as any, { settings: async () => DEFAULT_ATTENDANCE_SETTINGS, holidays: async () => [] } as any, callback as any);
  });
  afterEach(() => vi.unstubAllEnvs());

  /** Provider n joins and the owner lets him in. */
  const inside = async (n: number, over = {}) => {
    await w.join(man(n), joins(n, over), DAY);
    await w.knocking;
    const p = await db.appProvider.findFirst({ where: { account: `p${n}` } });
    await w.button(OWNER, `prov:ok:${p.id}`, DAY);
    sent = [];
    return p.id as string;
  };
  const ask = async (n: number, over: Partial<AppCall> = {}, now = DAY) => {
    const r = await w.call(customer(n), wish(customer(n), over), now);
    await w.knocking;
    return r;
  };
  const told = () => sent.map((s) => s.to).sort();
  /** A customer's stars for provider n, from a work that he took. */
  const starred = async (n: number, c: number, stars: number, now = DAY) => {
    await ask(c, {}, now);
    const [l] = await db.appLead.findMany({ where: { account: `c${c}` }, orderBy: { createdAt: "desc" } });
    await db.appLead.updateMany({ where: { id: l.id }, data: { secondAt: now } });
    expect(await w.take(man(n), l.id, now), `provider ${n} takes customer ${c}`).not.toBeNull();
    const [t] = await db.appLeadTake.findMany({ where: { leadId: l.id } });
    await w.stars(customer(c), t.id, stars, now);
    await w.knocking;
  };

  it("joins only after the owner's yes; the owner is asked with buttons", async () => {
    expect((await w.join(man(1), joins(1), DAY)) as any).toMatchObject({ state: "wait", district: "bhopal", fresh: [], mine: [] });
    await w.knocking;
    const p = await db.appProvider.findFirst({ where: { account: "p1" } });
    expect(sent).toEqual([{ to: OWNER, text: expect.stringMatching(/लेखक 1, भोपाल[\s\S]*BPL\/2024\/1[\s\S]*\+91 90000 00101[\s\S]*भोपाल के ग्राहक भेजें\?/), ids: [`prov:ok:${p.id}`, `prov:no:${p.id}`] }]);
    // Until then a customer goes to the office.
    expect(await ask(1)).toEqual({ at: ist("2026-12-31T17:00").toISOString(), told: 0 });
    expect(calls).toHaveLength(1);
    // Nobody but the owner decides.
    expect(await w.button("919000000109", `prov:ok:${p.id}`, DAY)).toBeNull();
    sent = [];
    expect((await w.button(OWNER, `prov:ok:${p.id}`, DAY))![0]).toMatch(/लेखक 1 जुड़ गए। अब भोपाल/);
    expect(sent).toEqual([{ to: "919000000101", text: expect.stringContaining("आप भोपाल के ग्राहकों के लिए जुड़ गए हैं"), ids: ["template:staff_notice_v2"] }]);
    expect((await w.work(man(1), DAY)).state).toBe("on");
    expect((await w.button(OWNER, `prov:ok:${p.id}`, DAY))![0]).toMatch(/पहले से जुड़े/);
  });

  it("outside the owner's 24 hours he is asked by the template, and answers in words", async () => {
    windowOpen.clear();
    await w.join(man(1), joins(1), DAY);
    await w.knocking;
    expect(sent[0]).toMatchObject({ to: OWNER, ids: ["template:staff_notice_v2"] });
    expect(sent[0]!.text).toContain('"वेंडर 1 हाँ"');
    expect((await w.ownerText("वेंडर 1", DAY))![0]).toContain("BPL/2024/1");
    expect((await w.ownerText("वेंडर 1 हाँ", DAY))![0]).toContain("जुड़ गए");
    expect((await w.ownerText("vendor 1 band", DAY))![0]).toContain("नहीं भेजे जाएँगे");
    expect((await w.work(man(1), DAY)).state).toBe("no");
    expect((await w.ownerText("वेंडर 7 हाँ", DAY))![0]).toContain("#7 नहीं मिला");
    expect((await w.ownerText("वेंडर", DAY))![0]).toContain("जुड़े हुए (0)");
    expect(await w.ownerText("वेंडर को फ़ोन करना है", DAY)).toBeNull();
  });

  it("another licence or district needs a new yes; name and firm do not; stopping and going on neither", async () => {
    await inside(1);
    await w.join(man(1), joins(1, { firm: "वर्मा दस्तावेज़ सेवा" }), DAY);
    expect((await w.work(man(1), DAY)).state).toBe("on");
    expect(((await w.join(man(1), joins(1, { on: false }), DAY)) as any).off).toBe(true);
    expect((await ask(1)).told).toBe(0);
    expect(((await w.join(man(1), joins(1), DAY)) as any)).toMatchObject({ off: false, state: "on" });
    await w.join(man(1), joins(1, { licence: "BPL/2025/9" }), DAY);
    await w.knocking;
    expect(await w.work(man(1), DAY)).toMatchObject({ state: "wait", district: "bhopal", licence: "BPL/2025/9" });
    expect(await w.work(man(2), DAY)).toMatchObject({ state: "none", district: null, licence: null });
    expect(sent.at(-1)!.text).toContain("बदला है");
    expect(await db.appProvider.findMany({})).toHaveLength(1);
  });

  it("not for Gwalior, and not without a WhatsApp number", async () => {
    expect(await w.join(man(1), joins(1, { district: "gwalior" }), DAY)).toBe("own");
    expect(await w.join({ ...man(1), phone: null }, joins(1), DAY)).toBe("phone");
    // Gwalior's customers are the owner's, whoever has joined.
    await inside(2);
    await db.appProvider.updateMany({ where: {}, data: { district: "gwalior" } });
    expect((await ask(1, { district: "gwalior" })).told).toBe(0);
    expect(calls[0]).toEqual({ phone: "919000000201", customerName: "ग्राहक 1", preferredAt: ist("2026-12-31T17:00"), preferredText: "शाम", purpose: "ऐप से: 1,000 वर्ग फुट प्लॉट, कोलार मुख्य मार्ग, भोपाल, खर्चा ₹9,29,033", source: "app" });
    expect(sent).toEqual([]);
  });

  it("all of the district are told, the first three get the number, the fourth does not", async () => {
    for (const n of [1, 2, 3, 4]) await inside(n);
    await inside(5, { district: "indore" });
    windowOpen.add("919000000101");
    expect(await ask(1)).toEqual({ at: null, told: 4 });
    expect(told()).toEqual(["919000000101", "919000000102", "919000000103", "919000000104"]);
    const l = await db.appLead.findFirst({ where: {} });
    expect(sent.find((s) => s.to === "919000000101")!.ids).toEqual([`lead:take:${l.id}`]);
    expect(sent.find((s) => s.to === "919000000102")!.ids).toEqual(["template:app_lead_v1", `lead:take:${l.id}`]);
    expect(sent.every((s) => !s.text.includes("00201") && !s.text.includes("ग्राहक 1\n"))).toBe(true); // no number before he takes it
    const seen = await w.work(man(2), DAY);
    expect(seen.fresh).toEqual([{ id: l.id, what: "1,000 वर्ग फुट प्लॉट", place: "कोलार मुख्य मार्ग, भोपाल", cost: 929033, wish: "evening", day: "2026-12-31", taken: 0, at: DAY.toISOString() }]);
    expect(JSON.stringify(seen)).not.toContain("00201");
    expect((await w.work(man(5), DAY)).fresh).toEqual([]);
    expect(await w.take(man(5), l.id, DAY)).toBeNull(); // not his district

    const got = await w.take(man(2), l.id, min(1));
    expect(got!.lead).toMatchObject({ name: "ग्राहक 1", phone: "9000000201", stars: null });
    expect(got!.work.fresh).toEqual([]);
    expect((await w.take(man(2), l.id, min(2)))!.lead.id).toBe(l.id); // pressed again: still his
    expect((await w.button("919000000101", `lead:take:${l.id}`, min(3)))![0]).toMatch(/यह ग्राहक आपका हुआ[\s\S]*ग्राहक 1[\s\S]*\+91 90000 00201[\s\S]*आज शाम/);
    expect((await w.work(man(3), min(3))).fresh[0]!.taken).toBe(2);
    expect((await w.providerText("919000000103", "मैं करूँगा", min(4)))![0]).toContain("90000 00201");
    expect(await w.take(man(4), l.id, min(5))).toBeNull();
    expect((await w.button("919000000104", `lead:take:${l.id}`, min(5)))![0]).toMatch(/ले चुके हैं/);
    expect((await w.providerText("919000000104", "main karunga", min(5)))![0]).toMatch(/अभी कोई नया ग्राहक नहीं/);
    expect(await w.providerText("919000000299", "मैं करूँगा", min(5))).toBeNull(); // not one of them
    expect(await db.appLead.findFirst({ where: {} })).toMatchObject({ status: "FULL" });

    // The customer sees who will call him, in the order in which they came.
    const his = (await w.work(customer(1), min(6))).asked;
    expect(his).toMatchObject([{ state: "full", told: 4, takers: [{ name: "लेखक 2", phone: "9000000102", stars: null, rated: 0, mine: null }, { name: "लेखक 1" }, { name: "लेखक 3" }] }]);
    expect(calls).toEqual([]);
  });

  it("two at the same moment never get one place", async () => {
    for (let n = 1; n <= 8; n++) await inside(n);
    await ask(1);
    const l = await db.appLead.findFirst({ where: {} });
    const got = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((n) => w.take(man(n), l.id, DAY)));
    expect(got.filter(Boolean)).toHaveLength(3);
    expect((await db.appLeadTake.findMany({ where: {} })).map((t: any) => t.seat).sort()).toEqual([1, 2, 3]);
  });

  it("pressed twice is one wish; and his own wish does not come to himself", async () => {
    await inside(1);
    await ask(1);
    expect(await ask(1, {}, min(5))).toEqual({ at: null, told: 1 });
    expect(await db.appLead.findMany({})).toHaveLength(1);
    const self = { ...man(1), name: "लेखक 1" };
    expect((await w.call(self, wish(self), DAY)).told).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it("whoever has more stars is told first, the others half an hour later, the bad ones not at all", async () => {
    for (const n of [1, 2, 3]) await inside(n);
    for (const [i, s] of [5, 5, 4].entries()) await starred(1, 10 + i, s);
    for (const [i, s] of [3, 4, 3].entries()) await starred(2, 20 + i, s);
    sent = [];
    for (const [i, s] of [1, 2, 0].entries()) await starred(3, 30 + i, s);
    // The owner hears of the bad one, once.
    expect(sent.filter((s) => s.to === OWNER)).toEqual([{ to: OWNER, text: expect.stringMatching(/लेखक 3, भोपाल की रेटिंग 1\.3 हो गई है \(3 ग्राहक\)/), ids: ["template:staff_notice_v2"] }]);
    expect((await w.work(man(1), DAY))).toMatchObject({ state: "on", stars: 4.7, rated: 3 });
    expect((await w.work(man(3), DAY))).toMatchObject({ state: "low", stars: 1.3, rated: 3, fresh: [] });
    await db.appLead.updateMany({ where: {}, data: { status: "CLOSED" } });
    sent = [];
    expect((await ask(40)).told).toBe(1);
    expect(told()).toEqual(["919000000101"]);
    const l = await db.appLead.findFirst({ where: { account: "c40" } });
    expect(await w.take(man(2), l.id, min(5))).toBeNull();
    await w.tick(min(29));
    expect(told()).toEqual(["919000000101"]);
    await w.tick(min(30));
    expect(told()).toEqual(["919000000101", "919000000102"]);
    await w.tick(min(31));
    expect(sent).toHaveLength(2);
    expect(await w.take(man(2), l.id, min(32))).not.toBeNull();
    expect(await w.take(man(3), l.id, min(32))).toBeNull();
    // The owner gives the bad one another chance: he begins anew.
    expect((await w.ownerText("वेंडर 3 हाँ", min(40)))![0]).toContain("जुड़ गए");
    expect(await w.work(man(3), min(40))).toMatchObject({ state: "on", stars: null, rated: 0, fresh: [{ id: l.id }] });
    await starred(3, 41, 2, min(50));
    expect(await w.work(man(3), min(51))).toMatchObject({ state: "on", stars: 2, rated: 1 });
  });

  it("stars: only the customer's own, and he may change them", async () => {
    await inside(1);
    await starred(1, 1, 2);
    const [t] = await db.appLeadTake.findMany({ where: {} });
    expect(await w.stars(customer(2), t.id, 5, DAY)).toBeNull();
    expect(await w.stars(customer(1), "nothing", 5, DAY)).toBeNull();
    expect((await w.stars(customer(1), t.id, 5, DAY))!.asked[0]!.takers[0]).toMatchObject({ mine: 5, stars: 5, rated: 1 });
    expect((await w.stars(customer(1), t.id, 0, DAY))!.asked[0]!.takers[0]).toMatchObject({ mine: 1, stars: 1, rated: 1 });
    expect((await w.work(man(1), DAY)).mine[0]).toMatchObject({ stars: 1 });
  });

  it("nobody takes it for two hours of the day: the owner's office calls", async () => {
    await inside(1);
    await ask(1);
    await w.tick(min(119));
    expect(calls).toEqual([]);
    await w.tick(min(120));
    await w.tick(min(121));
    expect(calls).toEqual([{ phone: "919000000201", customerName: "ग्राहक 1", preferredAt: null, preferredText: "शाम", purpose: "ऐप से: 1,000 वर्ग फुट प्लॉट, कोलार मुख्य मार्ग, भोपाल, खर्चा ₹9,29,033। भोपाल के 1 सेवा प्रदाता में से किसी ने नहीं लिया", source: "app" }]);
    expect((await w.work(customer(1), min(122))).asked[0]).toMatchObject({ state: "office", takers: [] });
    expect((await w.work(man(1), min(122))).fresh).toEqual([]);
    // With one who has taken it the office is not needed.
    await ask(2, {}, min(200));
    const l = await db.appLead.findFirst({ where: { account: "c2" } });
    await w.take(man(1), l.id, min(201));
    await w.tick(min(400));
    expect(calls).toHaveLength(1);
  });

  it("at night: he stands in the app at once, WhatsApp waits for the morning", async () => {
    await inside(1);
    const night = ist("2026-12-31T23:30");
    expect((await ask(1, { when: "now" }, night)).told).toBe(1);
    expect(sent).toEqual([]);
    expect((await w.work(man(1), night)).fresh).toHaveLength(1);
    await w.tick(ist("2027-01-01T07:59"));
    expect(sent).toEqual([]);
    await w.tick(ist("2027-01-01T08:00"));
    await w.tick(ist("2027-01-01T08:01"));
    expect(told()).toEqual(["919000000101"]);
    await w.tick(ist("2027-01-01T10:59")); // two hours are counted from nine
    expect(calls).toEqual([]);
    await w.tick(ist("2027-01-01T11:00"));
    expect(calls).toHaveLength(1);
  });

  it("no more calls when he says so; after three days it is over; after sixty nothing of him is left", async () => {
    await inside(1);
    await ask(1);
    const l = await db.appLead.findFirst({ where: {} });
    await w.close(customer(2), l.id, DAY);
    expect((await db.appLead.findFirst({ where: {} })).status).toBe("OPEN");
    expect((await w.close(customer(1), l.id, DAY)).asked[0]!.state).toBe("closed");
    expect(await w.take(man(1), l.id, DAY)).toBeNull();
    await ask(2);
    const l2 = await db.appLead.findFirst({ where: { account: "c2" } });
    await w.take(man(1), l2.id, DAY);
    await w.tick(min(3 * 1440 + 1));
    expect((await db.appLead.findFirst({ where: { account: "c2" } }))).toMatchObject({ status: "CLOSED", phone: "919000000202" });
    expect((await w.work(man(1), min(59 * 1440))).mine).toHaveLength(1);
    await w.tick(min(61 * 1440));
    expect((await db.appLead.findMany({})).every((x: any) => x.phone === "" && x.name === null)).toBe(true);
    expect((await w.work(man(1), min(59 * 1440))).mine).toHaveLength(0);
  });

  it("an account that is deleted in the app is forgotten here", async () => {
    await inside(1);
    await ask(1);
    await w.forget(customer(1));
    expect(await db.appLead.findFirst({ where: {} })).toMatchObject({ phone: "", name: null, status: "CLOSED" });
    await w.forget(man(1));
    expect(await db.appProvider.findMany({})).toEqual([]);
    expect((await w.work(man(1), DAY)).state).toBe("none");
  });

  it("a new number of his, or another account with his number, is still him", async () => {
    await inside(1);
    expect((await w.work({ ...man(1), phone: "919000000177" }, DAY)).state).toBe("on");
    expect((await db.appProvider.findFirst({ where: {} })).phone).toBe("919000000177");
    expect((await w.work({ id: "joined", phone: "919000000177", name: null }, DAY)).state).toBe("on");
    expect(await db.appProvider.findMany({ where: { account: "joined" } })).toHaveLength(1);
    expect((await w.work({ id: "joined", phone: null, name: null }, DAY)).state).toBe("on");
    expect((await w.work({ id: "other", phone: null, name: null }, DAY)).state).toBe("none");
  });

  it("the list for the ERP: how each one stands, by his account in the app", async () => {
    for (const n of [1, 2, 3, 4]) await w.join(man(n), joins(n), min(n));
    const id = async (n: number) => (await db.appProvider.findFirst({ where: { account: `p${n}` } })).id;
    await w.button(OWNER, `prov:ok:${await id(1)}`, min(5));
    await w.button(OWNER, `prov:no:${await id(2)}`, min(5));
    await w.button(OWNER, `prov:ok:${await id(3)}`, min(5));
    await db.appProvider.update({ where: { id: await id(3) }, data: { starSum: 6, starCount: 3 } });
    await db.appProvider.update({ where: { id: await id(1) }, data: { starSum: 9, starCount: 2, paused: true } });
    const all = await w.everybody();
    expect(all.map((p) => [p.id, p.state, p.off, p.stars, p.rated])).toEqual([["p1", "on", true, 4.5, 2], ["p2", "no", false, null, 0], ["p3", "low", false, 2, 3], ["p4", "wait", false, null, 0]]);
    expect(all[0]).toMatchObject({ number: 1, role: "writer", licence: "BPL/2024/1", district: "bhopal" });
    expect(JSON.stringify(all)).not.toMatch(/9190000/); // the numbers are in the app's own accounts
  });

  it("the owner's list", async () => {
    await inside(1);
    await w.join(man(2), joins(2), DAY);
    for (const [i, s] of [5, 4, 5].entries()) await starred(1, 10 + i, s);
    await ask(50);
    const said = (await w.ownerText("vendor list", min(1)))![0]!;
    expect(said).toMatch(/आपकी मंज़ूरी बाकी \(1\)\*\n#2 लेखक 2, भोपाल, लाइसेंस BPL\/2024\/2/);
    expect(said).toMatch(/जुड़े हुए \(1\)\*\n#1 लेखक 1, भोपाल, ★4\.7 \(3\)/);
    expect(said).toContain("4 ग्राहक भेजे, 3 को सेवा प्रदाता मिला, 0 आपके ऑफिस आए");
  });
});

describe("the rules by themselves", () => {
  const P = (over: Partial<Provider> = {}): Provider => ({ id: "x", number: 1, account: "a", phone: "919000000101", name: "रमेश वर्मा", firm: null, role: "writer", licence: "1", district: "bhopal", status: "OK", paused: false, starSum: 0, starCount: 0, starsFrom: null, lowAt: null, ...over });
  const L = (over: Partial<Lead> = {}): Lead => ({ id: "l", account: "c", phone: "919000000201", name: "मोहन", district: "bhopal", wish: "now", wishDay: "2026-12-31", what: "प्लॉट", place: "भोपाल", cost: null, status: "OPEN", told: 1, toldAt: DAY, secondAt: null, createdAt: DAY, ...over });
  it("how good somebody is", () => {
    const r = (starSum: number, starCount: number) => rankOf({ starSum, starCount });
    expect([r(0, 0), r(1, 1), r(2, 2), r(3, 3), r(9, 3), r(11, 3), r(12, 3), r(20, 4)]).toEqual(["first", "first", "first", "none", "second", "second", "first", "first"]);
    expect([average({ starSum: 14, starCount: 3 }), average({ starSum: 0, starCount: 0 })]).toEqual([4.7, null]);
  });
  it("nobody good there: the middling ones are told at once", () => {
    const mid = P({ id: "m", starSum: 9, starCount: 3 }), low = P({ id: "b", starSum: 3, starCount: 3 });
    expect(rounds([mid, low], "c")).toEqual({ now: [mid], later: [] });
    expect(rounds([mid, low, P()], "c")).toEqual({ now: [P()], later: [mid] });
    expect(rounds([low, P({ paused: true }), P({ status: "WAIT" }), P({ account: "c" })], "c")).toEqual({ now: [], later: [] });
  });
  it("whom he sees", () => {
    expect(sees(P(), L(), DAY)).toBe(true);
    for (const [p, l, t] of [[P({ district: "indore" }), L(), DAY], [P(), L({ status: "FULL" }), DAY], [P(), L({ account: "a" }), DAY], [P(), L(), min(3 * 1440 + 1)], [P({ starSum: 9, starCount: 3 }), L(), DAY]] as const) expect(sees(p, l, t)).toBe(false);
    expect(sees(P({ starSum: 9, starCount: 3 }), L({ secondAt: DAY }), DAY)).toBe(true);
  });
  it("the clock: people sleep", () => {
    expect(awake(ist("2026-12-31T20:00"))).toEqual(ist("2027-01-01T09:00"));
    expect(awake(ist("2026-12-31T03:00"))).toEqual(ist("2026-12-31T09:00"));
    expect(awake(DAY)).toEqual(DAY);
    expect([mayKnock(ist("2026-12-31T07:59")), mayKnock(ist("2026-12-31T08:00")), mayKnock(ist("2026-12-31T20:59")), mayKnock(ist("2026-12-31T21:00"))]).toEqual([false, true, true, false]);
    expect([secondDue(L(), min(29)), secondDue(L(), min(30)), officeDue(L(), min(119)), officeDue(L(), min(120))]).toEqual([false, true, false, true]);
  });
  it("when he wants the call, seen from another day", () => {
    const e = { wish: "evening", wishDay: "2027-01-01" };
    expect([wishHi(e, ist("2026-12-31T18:00")), wishHi(e, ist("2027-01-01T09:00")), wishHi(e, ist("2027-01-03T09:00")), wishHi({ wish: "now", wishDay: "2026-12-31" }, DAY)]).toEqual(["कल शाम", "आज शाम", "01-01-2027 शाम", "जल्दी"]);
  });
  it("words", () => {
    expect(leadText(L({ cost: 929033 }), DAY)).toBe('🔔 *भोपाल में नया ग्राहक*\nप्लॉट, भोपाल\nरजिस्ट्री का खर्चा ₹9,29,033\nकॉल चाहिए: *जल्दी*\n\nसबसे पहले "मैं करूँगा" दबाने वाले 3 लोगों को ग्राहक का नंबर मिलेगा।');
    expect(takenText(L({ name: null }), DAY)).not.toContain("नाम:");
    expect(listText([], { leads: 0, taken: 0, office: 0 })).toContain("अभी कोई सेवा प्रदाता नहीं");
  });
  it("the owner's words, and a provider's", () => {
    expect(["वेंडर", "Vendor list", "वेंडर सूची", "vendors"].map(readOwner)).toEqual(Array(4).fill({ kind: "list" }));
    expect([readOwner("वेंडर १२ हाँ"), readOwner("vendor #12 ok"), readOwner("Vendor 12 nahi"), readOwner("वेंडर 12 रोक दो"), readOwner("वेंडर 12")]).toEqual([{ kind: "decide", n: 12, yes: true }, { kind: "decide", n: 12, yes: true }, { kind: "decide", n: 12, yes: false }, { kind: "decide", n: 12, yes: false }, { kind: "show", n: 12 }]);
    for (const no of ["वेंडर को फ़ोन करना है", "vendor 12 ko call karo", "मंज़ूर 5", "vendor payment", "12 हाँ"]) expect(readOwner(no), no).toBeNull();
    for (const yes of ["मैं करूँगा", "Main karunga", "मैं करूंगी!", "main karungi"]) expect(saysTake(yes), yes).toBe(true);
    for (const no of ["मैं कल करूँगा रजिस्ट्री", "करूँगा", "main kya karu"]) expect(saysTake(no), no).toBe(false);
  });
  it("who may join: a licence number with a digit, a name, one of the 52 districts", () => {
    const ok = { on: true, role: "vendor", name: " रमेश  वर्मा ", firm: "देखिए www.x.example सेवा", licence: "GWL-77", district: "bhopal" };
    expect(JOIN.parse(ok)).toMatchObject({ name: "रमेश वर्मा", firm: "देखिए सेवा" });
    for (const bad of [{ role: "lawyer" }, { role: "dealer" }, { licence: "नहीं है" }, { licence: "" }, { name: "र" }, { district: "delhi" }]) expect(JOIN.safeParse({ ...ok, ...bad }).success, JSON.stringify(bad)).toBe(false);
  });
});
