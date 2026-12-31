import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { WA_TEMPLATES } from "@sampada/shared";
import { AttendanceService } from "../attendance/attendance.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { type AppCall, appCallAt, appCallPurpose, DISTRICT_HI, WHEN_HI, wishDay } from "./app-call.js";
import {
  average, byHand, decisionParams, type Join, joinParams, joinText, KEEP_MS, KNOCKS, LATE, type Lead, leadParams, leadText, listText, lowText, mayKnock, NONE_OPEN,
  officeDue, OPEN_FOR_MS, OWN_DISTRICT, type Provider, rankOf, readOwner, rounds, saysTake, SEATS, secondDue, sees, TAKE, takenText, takeId, works, YOU_ARE_IN, YOU_ARE_OUT,
} from "./app-work.js";
import { CallbackService } from "./callback.service.js";
import { ownerNumbers } from "./owner-assistant.service.js";
import { WaOutboxService } from "./wa-outbox.service.js";

/** The person in the app: his account there, his WhatsApp number (proved with an OTP; null = he has an e-mail only), his name. */
export interface Who {
  id: string;
  phone: string | null;
  name: string | null;
}
/** How a provider stands: waits for the owner, not let in, too few stars, gets customers. */
type State = "wait" | "no" | "low" | "on";
const stateOf = (p: Provider): State => (p.status === "WAIT" ? "wait" : p.status !== "OK" ? "no" : rankOf(p) === "none" ? "low" : "on");
/** One line of the owner's list in the ERP. */
export interface Joined {
  id: string;
  /** By which the owner names him on WhatsApp: "वेंडर 12 हाँ". */
  number: number;
  state: State;
  off: boolean;
  role: string;
  district: string;
  licence: string;
  stars: number | null;
  rated: number;
}
/** What the app shows (saathi/src/work.js there knows the same names). */
export interface Work {
  state: "none" | State;
  off: boolean;
  /** As the owner has let him in (or is asked to): the app sees when his profile says something else by now. */
  district: string | null;
  licence: string | null;
  stars: number | null;
  rated: number;
  fresh: { id: string; what: string; place: string; cost: number | null; wish: string; day: string; taken: number; at: string }[];
  mine: { id: string; name: string | null; phone: string; what: string; place: string; wish: string; day: string; stars: number | null; at: string }[];
  asked: {
    id: string; what: string; place: string; state: "open" | "full" | "office" | "closed"; told: number; at: string;
    takers: { id: string; name: string; firm: string | null; phone: string; stars: number | null; rated: number; mine: number | null; at: string }[];
  }[];
}
const AGAIN_MS = 10 * 60_000;
const taken = (e: any) => e?.code === "P2002";

/**
 * Customers of the calculator app for the service providers of their district: who joins, whom the owner lets in, who is
 * told of a customer, who gets his number, and his stars. The rules are in app-work.ts. The app reaches this through
 * AppDoorService, the providers and the owner also by WhatsApp. Logs carry numbers of providers and counts only.
 */
@Injectable()
export class AppWorkService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("AppWork");
  private readonly orgId = process.env.WA_DEFAULT_ORG_ID ?? "";
  private timer?: NodeJS.Timeout;
  private cleaned = 0;
  /** The messages that are going out behind an answer (tests wait for them). */
  knocking: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: WaOutboxService,
    private readonly attendance: AttendanceService,
    private readonly callbacks: CallbackService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === "test" || !this.orgId) return;
    this.timer = setInterval(() => this.tick().catch((e) => this.log.error(`round failed: ${e?.code ?? e?.name ?? "error"}`)), 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  // ---------- the customer ----------
  /** "मुझे कॉल कीजिए": to the providers of his district, or to the owner's office. */
  async call(who: Who, c: AppCall, now = new Date()): Promise<{ at: string | null; told: number }> {
    const just = new Date(now.getTime() - AGAIN_MS);
    if (c.district !== OWN_DISTRICT) {
      const again = await this.prisma.appLead.findFirst({ where: { organizationId: this.orgId, account: who.id, district: c.district, status: { in: ["OPEN", "FULL"] }, createdAt: { gte: just } } });
      if (again) return { at: null, told: again.told };
      const { now: first, later } = rounds(await this.providers(c.district), who.id);
      if (first.length) {
        const knock = mayKnock(now);
        const lead = (await this.prisma.appLead.create({
          data: {
            organizationId: this.orgId, account: who.id, phone: c.phone, name: who.name?.trim() || null, district: c.district, wish: c.when, wishDay: wishDay(c.when, now), what: c.what, place: c.place, cost: c.cost,
            told: first.length, toldAt: knock ? now : null, secondAt: later.length ? null : now, createdAt: now,
          },
        })) as Lead;
        this.log.log(`a customer in ${c.district}: ${first.length} told, ${later.length} later`);
        if (knock) this.knocking = this.knock(first, lead, now);
        return { at: null, told: first.length };
      }
    }
    return { at: await this.office(who, c, now), told: 0 };
  }

  /** The owner's office calls; when, or null = shortly. */
  private async office(who: Who, c: AppCall, now: Date): Promise<string | null> {
    const had = await this.prisma.callbackRequest.findFirst({
      where: { organizationId: this.orgId, phone: c.phone, source: "app", status: "NEW", createdAt: { gte: new Date(now.getTime() - AGAIN_MS) } },
      orderBy: { number: "desc" },
    });
    const at = appCallAt(c.when, now, await this.attendance.settings(this.orgId), (await this.attendance.holidays(this.orgId)).map((h) => h.date));
    if (had) return (had.preferredAt ?? at)?.toISOString() ?? null;
    const { number } = await this.callbacks.create({ phone: c.phone, customerName: who.name?.trim() || null, preferredAt: at, preferredText: WHEN_HI[c.when], purpose: appCallPurpose(c), source: "app" });
    this.log.log(`call-back #${number} from the app`);
    return at?.toISOString() ?? null;
  }

  /** His stars for one who took his work; 0 = "never called". null = not his to give. */
  async stars(who: Who, takeRow: string, n: number, now = new Date()): Promise<Work | null> {
    const t = await this.prisma.appLeadTake.findUnique({ where: { id: takeRow } });
    const l = t && (await this.prisma.appLead.findFirst({ where: { id: t.leadId, organizationId: this.orgId, account: who.id } }));
    if (!t || !l) return null;
    await this.prisma.appLeadTake.update({ where: { id: t.id }, data: { stars: n, starsAt: now } });
    await this.recount(t.providerId, now);
    return this.work(who, now);
  }

  /** He wants no more calls: nobody else gets his number. */
  async close(who: Who, leadId: string, now = new Date()): Promise<Work> {
    await this.prisma.appLead.updateMany({ where: { id: leadId, organizationId: this.orgId, account: who.id, status: "OPEN" }, data: { status: "CLOSED" } });
    return this.work(who, now);
  }

  /** The account in the app is gone: so is what was kept of it here. */
  async forget(who: Who): Promise<void> {
    await this.prisma.appProvider.deleteMany({ where: { organizationId: this.orgId, account: who.id } });
    await this.prisma.appLead.updateMany({ where: { organizationId: this.orgId, account: who.id }, data: { phone: "", name: null, status: "CLOSED" } });
  }

  // ---------- the service provider ----------
  /** Joins, changes what he told, or stops (`on` false). "own" = the owner's own district; "phone" = no WhatsApp number. */
  async join(who: Who, j: Join, now = new Date()): Promise<Work | "own" | "phone"> {
    if (j.district === OWN_DISTRICT) return "own";
    if (!who.phone) return "phone";
    const had = await this.mine(who);
    const what = { phone: who.phone, name: j.name, firm: j.firm || null, role: j.role, licence: j.licence, district: j.district };
    if (!j.on) {
      if (had) await this.prisma.appProvider.update({ where: { id: had.id }, data: { paused: true } });
      return this.work(who, now);
    }
    const changed = !!had && (had.licence !== j.licence || had.district !== j.district);
    if (had && !changed) {
      await this.prisma.appProvider.update({ where: { id: had.id }, data: { ...what, paused: false } });
      return this.work(who, now);
    }
    let p: Provider | null = null;
    if (had) p = (await this.prisma.appProvider.update({ where: { id: had.id }, data: { ...what, paused: false, status: "WAIT", decidedAt: null } })) as Provider;
    for (let i = 0; i < 5 && !p; i++) {
      const last = await this.prisma.appProvider.findFirst({ where: { organizationId: this.orgId }, orderBy: { number: "desc" }, select: { number: true } });
      try {
        p = (await this.prisma.appProvider.create({ data: { organizationId: this.orgId, number: (last?.number ?? 0) + 1, account: who.id, ...what } })) as Provider;
      } catch (e) {
        if (!taken(e)) throw e;
        p = await this.mine(who); // pressed twice
      }
    }
    if (p) {
      this.log.log(`provider #${p.number} asks to join in ${p.district}${changed ? " (changed)" : ""}`);
      this.knocking = this.askOwner(p, changed);
    }
    return this.work(who, now);
  }

  /** He says "मैं करूँगा" in the app: the customer with his number, or null = the places are gone. */
  async take(who: Who, leadId: string, now = new Date()): Promise<{ work: Work; lead: Work["mine"][number] } | null> {
    const p = await this.mine(who);
    const l = p && (await this.seat(p, leadId, now));
    if (!l) return null;
    const work = await this.work(who, now);
    const lead = work.mine.find((m) => m.id === l.id);
    return lead ? { work, lead } : null;
  }

  /** One of the three places for him; null = none left, or not for him. */
  private async seat(p: Provider, leadId: string, now: Date): Promise<Lead | null> {
    const l = (await this.prisma.appLead.findFirst({ where: { id: leadId, organizationId: this.orgId } })) as Lead | null;
    if (!l || !l.phone) return null;
    for (let i = 0; i <= SEATS; i++) {
      const all = await this.prisma.appLeadTake.findMany({ where: { leadId: l.id }, select: { providerId: true, seat: true } });
      if (all.some((t) => t.providerId === p.id)) return l;
      if (all.length >= SEATS || !sees(p, l, now)) return null;
      const free = [1, 2, 3].find((n) => !all.some((t) => t.seat === n))!;
      try {
        await this.prisma.appLeadTake.create({ data: { leadId: l.id, providerId: p.id, seat: free, createdAt: now } });
        if (all.length + 1 >= SEATS) await this.prisma.appLead.updateMany({ where: { id: l.id, status: "OPEN" }, data: { status: "FULL" } });
        this.log.log(`provider #${p.number} took a customer in ${p.district} (${all.length + 1} of ${SEATS})`);
        return l;
      } catch (e) {
        if (!taken(e)) throw e; // two pressed at the same moment: look again
      }
    }
    return null;
  }

  // ---------- what the app shows ----------
  async work(who: Who, now = new Date()): Promise<Work> {
    const p = await this.mine(who);
    const since = new Date(now.getTime() - KEEP_MS);
    const out: Work = {
      state: p ? stateOf(p) : "none",
      off: p?.paused ?? false, district: p?.district ?? null, licence: p?.licence ?? null, stars: p ? average(p) : null, rated: p?.starCount ?? 0, fresh: [], mine: [], asked: [],
    };
    if (p) {
      const takes = await this.prisma.appLeadTake.findMany({ where: { providerId: p.id, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 100 });
      const his = new Map(((takes.length ? await this.prisma.appLead.findMany({ where: { id: { in: takes.map((t) => t.leadId) } } }) : []) as Lead[]).map((l) => [l.id, l]));
      for (const t of takes) {
        const l = his.get(t.leadId);
        if (l?.phone) out.mine.push({ id: l.id, name: l.name, phone: l.phone.slice(-10), what: l.what, place: l.place, wish: l.wish, day: l.wishDay, stars: t.stars === null ? null : Math.max(1, t.stars), at: t.createdAt.toISOString() });
      }
      if (works(p)) {
        const open = (await this.prisma.appLead.findMany({ where: { organizationId: this.orgId, district: p.district, status: "OPEN", createdAt: { gte: new Date(now.getTime() - OPEN_FOR_MS) } }, orderBy: { createdAt: "desc" }, take: 50 })) as Lead[];
        const fresh = open.filter((l) => sees(p, l, now) && !his.has(l.id));
        const seats = await this.takesOf(fresh);
        out.fresh = fresh.map((l) => ({ id: l.id, what: l.what, place: l.place, cost: l.cost, wish: l.wish, day: l.wishDay, taken: seats.filter((t) => t.leadId === l.id).length, at: l.createdAt.toISOString() }));
      }
    }
    const asked = (await this.prisma.appLead.findMany({ where: { organizationId: this.orgId, account: who.id, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 10 })) as Lead[];
    if (asked.length) {
      const seats = (await this.takesOf(asked)).sort((a, b) => a.seat - b.seat);
      const men = new Map(((seats.length ? await this.prisma.appProvider.findMany({ where: { id: { in: seats.map((t) => t.providerId) } } }) : []) as Provider[]).map((m) => [m.id, m]));
      out.asked = asked.map((l) => ({
        id: l.id, what: l.what, place: l.place, state: l.status.toLowerCase() as Work["asked"][number]["state"], told: l.told, at: l.createdAt.toISOString(),
        takers: seats.flatMap((t) => {
          const m = t.leadId === l.id ? men.get(t.providerId) : undefined;
          return m ? [{ id: t.id, name: m.name, firm: m.firm, phone: m.phone.slice(-10), stars: average(m), rated: m.starCount, mine: t.stars === null ? null : Math.max(1, t.stars), at: t.createdAt.toISOString() }] : [];
        }),
      }));
    }
    return out;
  }

  /** Everybody who has joined, by his account in the app: for the page "App Users" in the owner's ERP. */
  async everybody(): Promise<Joined[]> {
    const all = (await this.prisma.appProvider.findMany({ where: { organizationId: this.orgId }, orderBy: { number: "asc" }, take: 5000 })) as Provider[];
    return all.map((p) => ({ id: p.account, number: p.number, state: stateOf(p), off: p.paused, role: p.role, district: p.district, licence: p.licence, stars: average(p), rated: p.starCount }));
  }

  // ---------- WhatsApp ----------
  /** A pressed button: the owner's decision about a provider, or a provider's "मैं करूँगा". null = not one of these. */
  async button(from: string, id: string, now = new Date()): Promise<string[] | null> {
    const own = /^prov:(ok|no):([\w-]{1,64})$/.exec(id);
    if (own) {
      const p = ownerNumbers().includes(from) ? ((await this.prisma.appProvider.findFirst({ where: { id: own[2]!, organizationId: this.orgId } })) as Provider | null) : null;
      return p ? [await this.decide(p, own[1] === "ok", now)] : null;
    }
    const lead = /^lead:take:([\w-]{1,64})$/.exec(id);
    if (!lead) return null;
    const p = await this.byPhone(from);
    const l = p && (await this.seat(p, lead[1]!, now));
    return [l ? takenText(l, now) : LATE];
  }

  /** "मैं करूँगा" typed by a provider: the newest customer that he sees. null = not a provider, or something else. */
  async providerText(from: string, text: string, now = new Date()): Promise<string[] | null> {
    if (!saysTake(text)) return null;
    const p = await this.byPhone(from);
    if (!p) return null;
    const w = await this.work({ id: p.account, phone: p.phone, name: p.name }, now);
    const l = w.fresh[0] && (await this.seat(p, w.fresh[0].id, now));
    return [l ? takenText(l, now) : w.fresh.length ? LATE : NONE_OPEN];
  }

  /** The owner writes "वेंडर", "वेंडर 12 हाँ", "वेंडर 12 नहीं". null = something else. */
  async ownerText(text: string, now = new Date()): Promise<string[] | null> {
    const c = readOwner(text);
    if (!c) return null;
    if (c.kind === "list") {
      const all = (await this.prisma.appProvider.findMany({ where: { organizationId: this.orgId }, orderBy: { number: "asc" }, take: 500 })) as Provider[];
      const week = (await this.prisma.appLead.findMany({ where: { organizationId: this.orgId, createdAt: { gte: new Date(now.getTime() - 7 * 864e5) } }, take: 1000 })) as Lead[];
      const with1 = new Set((await this.takesOf(week)).map((t) => t.leadId));
      return [listText(all, { leads: week.length, taken: with1.size, office: week.filter((l) => l.status === "OFFICE").length })];
    }
    const p = (await this.prisma.appProvider.findFirst({ where: { organizationId: this.orgId, number: c.n } })) as Provider | null;
    if (!p) return [`सेवा प्रदाता #${c.n} नहीं मिला। सूची के लिए लिखें: वेंडर`];
    return [c.kind === "show" ? joinText(p, false) + byHand(p) : await this.decide(p, c.yes, now)];
  }

  private async decide(p: Provider, yes: boolean, now: Date): Promise<string> {
    const place = DISTRICT_HI[p.district];
    const low = rankOf(p) === "none";
    if (yes ? p.status === "OK" && !low : p.status === "NO") return yes ? `${p.name} पहले से जुड़े हुए हैं (${place})।` : `${p.name} पहले से बंद हैं (${place})।`;
    const was = p.status === "OK";
    // Let in again after bad stars: he begins anew, like a new one.
    await this.prisma.appProvider.update({ where: { id: p.id }, data: { status: yes ? "OK" : "NO", decidedAt: now, ...(yes && low ? { starSum: 0, starCount: 0, starsFrom: now, lowAt: null } : {}) } });
    this.log.log(`provider #${p.number}: ${yes ? "let in" : "not let in"}`);
    await this.outbox.deliverDirect(p.phone, yes ? YOU_ARE_IN(p) : YOU_ARE_OUT(p, was), { name: WA_TEMPLATES.staffNotice.name, language: WA_TEMPLATES.staffNotice.language, params: decisionParams(p, yes) }).catch(() => undefined);
    return yes ? `✅ ${p.name} जुड़ गए। अब ${place} के ग्राहक इन्हें भेजे जाएँगे।` : `ठीक है, ${p.name} को ${place} के ग्राहक नहीं भेजे जाएँगे।`;
  }

  /** A new provider: the owner says yes or no, by a button inside his 24 hours, else in words. */
  private async askOwner(p: Provider, changed: boolean): Promise<void> {
    for (const to of ownerNumbers()) {
      const said = await this.buttons(to, joinText(p, changed), [[`prov:ok:${p.id}`, "हाँ, मंज़ूर"], [`prov:no:${p.id}`, "नहीं"]]);
      if (!said) await this.outbox.deliverDirect(to, joinText(p, changed) + byHand(p), { name: WA_TEMPLATES.staffNotice.name, language: WA_TEMPLATES.staffNotice.language, params: joinParams(p) }).catch(() => undefined);
    }
  }

  private async knock(all: Provider[], l: Lead, now: Date): Promise<void> {
    let sent = 0;
    for (const p of all.slice(0, KNOCKS)) {
      if (await this.buttons(p.phone, leadText(l, now), [[takeId(l.id), TAKE]])) sent++;
      else {
        const r = await this.outbox
          .deliverDirect(p.phone, `${leadText(l, now)}\nजवाब में लिखें: ${TAKE}`, { name: WA_TEMPLATES.appLead.name, language: WA_TEMPLATES.appLead.language, params: leadParams(p, l), buttons: [takeId(l.id)] })
          .catch(() => null);
        if (r?.status === "SENT") sent++;
      }
    }
    this.log.log(`a customer in ${l.district}: ${sent} of ${Math.min(all.length, KNOCKS)} reached on WhatsApp`);
  }

  /** A message with buttons, only inside the 24 hours; false = it did not go. */
  private async buttons(to: string, body: string, all: [id: string, title: string][]): Promise<boolean> {
    if (!process.env.WA_ACCESS_TOKEN || !(await this.outbox.inWindow(to).catch(() => false))) return false;
    const r = await this.outbox.post(to, { type: "interactive", interactive: { type: "button", body: { text: body.slice(0, 1000) }, action: { buttons: all.map(([id, title]) => ({ type: "reply", reply: { id, title } })) } } });
    return r.ok;
  }

  // ---------- every minute ----------
  async tick(now = new Date()): Promise<void> {
    const org = { organizationId: this.orgId, status: "OPEN" };
    if (mayKnock(now)) {
      // Asked at night: told in the morning.
      for (const l of (await this.prisma.appLead.findMany({ where: { ...org, toldAt: null }, orderBy: { createdAt: "asc" }, take: 30 })) as Lead[]) {
        if (await this.claim(l, { toldAt: null }, { toldAt: now })) await this.knock(rounds(await this.providers(l.district), l.account).now, l, now);
      }
      // Half an hour later: those with fewer stars, while a place is free.
      for (const l of (await this.prisma.appLead.findMany({ where: { ...org, secondAt: null, toldAt: { not: null } }, orderBy: { createdAt: "asc" }, take: 30 })) as Lead[]) {
        if (secondDue(l, now) && (await this.claim(l, { secondAt: null }, { secondAt: now }))) await this.knock(rounds(await this.providers(l.district), l.account).later, l, now);
      }
    }
    // Nobody took it: the owner's office calls.
    for (const l of (await this.prisma.appLead.findMany({ where: { ...org, createdAt: { lte: new Date(now.getTime() - 2 * 3600_000) } }, orderBy: { createdAt: "asc" }, take: 30 })) as Lead[]) {
      if (now.getTime() - l.createdAt.getTime() > OPEN_FOR_MS) await this.claim(l, {}, { status: "CLOSED" });
      else if (officeDue(l, now) && !(await this.takesOf([l])).length && (await this.claim(l, {}, { status: "OFFICE" }))) {
        const note = `${DISTRICT_HI[l.district]} के ${l.told} सेवा प्रदाता में से किसी ने नहीं लिया`;
        const { number } = await this.callbacks.create({ phone: l.phone, customerName: l.name, preferredAt: null, preferredText: WHEN_HI[l.wish as AppCall["when"]] ?? null, purpose: appCallPurpose({ ...l, role: "self" }, note), source: "app" });
        this.log.log(`call-back #${number}: nobody in ${l.district} took a customer`);
      }
    }
    if (now.getTime() - this.cleaned > 3600_000) {
      this.cleaned = now.getTime();
      await this.prisma.appLead.updateMany({ where: { phone: { not: "" }, createdAt: { lt: new Date(now.getTime() - KEEP_MS) } }, data: { phone: "", name: null, status: "CLOSED" } });
    }
  }

  // ---------- small ----------
  /** Changes an open request only if nobody else has done so (two servers run for a moment while one replaces the other). */
  private async claim(l: Lead, still: Record<string, unknown>, data: Record<string, unknown>): Promise<boolean> {
    return (await this.prisma.appLead.updateMany({ where: { id: l.id, status: "OPEN", ...still }, data })).count > 0;
  }
  private async providers(district: string): Promise<Provider[]> {
    return (await this.prisma.appProvider.findMany({ where: { organizationId: this.orgId, district, status: "OK" }, take: 500 })) as Provider[];
  }
  /** His row. His number in the app is proved with an OTP: a changed one is taken over, and the number finds him after two accounts were joined. */
  private async mine(who: Who): Promise<Provider | null> {
    const p = (await this.prisma.appProvider.findFirst({ where: { organizationId: this.orgId, account: who.id } })) as Provider | null;
    if (!who.phone || p?.phone === who.phone) return p;
    const row = p ?? (await this.byPhone(who.phone));
    return row && ((await this.prisma.appProvider.update({ where: { id: row.id }, data: { account: who.id, phone: who.phone } })) as Provider);
  }
  private async byPhone(phone: string): Promise<Provider | null> {
    return (await this.prisma.appProvider.findFirst({ where: { organizationId: this.orgId, phone } })) as Provider | null;
  }
  private async takesOf(leads: Pick<Lead, "id">[]) {
    return leads.length ? this.prisma.appLeadTake.findMany({ where: { leadId: { in: leads.map((l) => l.id) } } }) : [];
  }

  private async recount(providerId: string, now: Date): Promise<void> {
    const p = (await this.prisma.appProvider.findUnique({ where: { id: providerId } })) as Provider | null;
    if (!p) return;
    const rows = (await this.prisma.appLeadTake.findMany({ where: { providerId, stars: { not: null }, ...(p.starsFrom ? { starsAt: { gte: p.starsFrom } } : {}) } })) as { stars: number | null }[];
    const next = { starSum: rows.reduce((a, r) => a + Math.max(1, r.stars ?? 1), 0), starCount: rows.length };
    const low = rankOf(next) === "none";
    await this.prisma.appProvider.update({ where: { id: p.id }, data: { ...next, lowAt: low ? (p.lowAt ?? now) : null } });
    if (!low || p.lowAt) return;
    this.log.log(`provider #${p.number}: stars too low`);
    const said = lowText({ ...p, ...next });
    this.knocking = Promise.all(ownerNumbers().map((to) => this.outbox.deliverDirect(to, said, { name: WA_TEMPLATES.staffNotice.name, language: WA_TEMPLATES.staffNotice.language, params: ["जी", `सेवा प्रदाता #${p.number}`, said.replace(/\s+/g, " ").replace(/^⚠️ /, "").slice(0, 300)] }).catch(() => undefined)));
  }
}
