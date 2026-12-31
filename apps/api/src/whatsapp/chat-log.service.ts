import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { maskChat, type WaChat, type WaChatKind, type WaChatLine, type WaChatList, type WaChatPerson, type WaChatSince, type WaChatTag, type WaSentState } from "@sampada/shared";
import { PrismaService } from "../prisma/prisma.service.js";
import { heardIn, istMidnight, mediaIn, readWho, saidIn, sinceOf, WHO_MAX, whoText } from "./chat-log.js";
import { alertNumbers } from "./wa-alerts.js";
import { requestRef } from "./wa-requests.mapper.js";

const TEXT_MAX = 4000;
const LAST_MAX = 200;
const PAGE = 50;
const LINES = 100;
const OFFICE_MS = 5 * 60_000;
/** WhatsApp's customer-service window: free words only within 24 hours of his last message. */
export const WINDOW_MS = 24 * 3600 * 1000;
const lineOf = (m: any): WaChatLine => ({
  id: m.id,
  out: m.out,
  by: m.by ?? null,
  state: (m.state as WaSentState | null) ?? null,
  kind: m.kind as WaChatKind,
  text: m.text,
  file: !m.out && !!m.mediaId,
  at: m.createdAt.toISOString(),
});
/** A time that is still to come, else null. */
const yet = (at: Date | null | undefined, now: Date): string | null => (at && at > now ? at.toISOString() : null);

/** The newest first wins: one row per number. */
function firstBy<T>(rows: T[], key: (r: T) => string): Map<string, T> {
  const out = new Map<string, T>();
  for (const r of rows) if (!out.has(key(r))) out.set(key(r), r);
  return out;
}

/**
 * Who wrote to the bot, and what was said, for the office's page "WhatsApp chats" and the owner's question on WhatsApp.
 * The words are kept WA_CHAT_DAYS days (default 30, 0 = none), with Aadhaar, PAN, codes, card and account numbers masked;
 * pictures, papers and voice notes are not kept here, only WhatsApp's id of them. The owner's and the staff's own numbers
 * are left out. What the office writes to a customer on that page is in chat-reply.service.ts.
 * Keeping a line never holds up or breaks an answer. Logs carry no numbers and no words.
 */
@Injectable()
export class ChatLogService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("ChatLog");
  private readonly orgId = process.env.WA_DEFAULT_ORG_ID ?? "";
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === "test" || !this.orgId) return;
    const run = () => void this.purge().catch((e) => this.log.error(`old chats not deleted: ${e?.name ?? "error"}`));
    this.timer = setInterval(run, 6 * 3600_000);
    this.timer.unref?.();
    run();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  days(): number {
    const n = Number(process.env.WA_CHAT_DAYS ?? 30);
    return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 365) : 30;
  }

  // ---------- keeping ----------
  /** The time of a line; two of the same moment stay in their order. */
  private latest = 0;
  private stamp(): Date {
    this.latest = Math.max(Date.now(), this.latest + 1);
    return new Date(this.latest);
  }

  /** A message has come in: his name, his last words and the line itself. */
  async heard(msg: any, phone: string, name: string, now = this.stamp()): Promise<void> {
    await this.keep(phone, async () => {
      const w = heardIn(msg);
      const text = this.days() ? maskChat(w.text).slice(0, TEXT_MAX) : "";
      const his = { ...(name.trim() ? { name: name.trim().slice(0, 80) } : {}), lastText: this.days() ? text.slice(0, LAST_MAX) : null, lastKind: w.kind };
      await this.prisma.waContact.upsert({
        where: { phone },
        create: { phone, lastInboundAt: now, inboundCount: 1, ...his },
        update: { lastInboundAt: now, inboundCount: { increment: 1 }, ...his },
      });
      if (this.days()) await this.prisma.waChatMessage.create({ data: { id: String(msg.id), phone, out: false, kind: w.kind, text, mediaId: mediaIn(msg), createdAt: now } });
    });
  }

  /** What a voice note said, once it is heard. */
  async spoken(id: string, phone: string, words: string): Promise<void> {
    if (!this.days()) return;
    await this.keep(phone, async () => {
      const text = maskChat(words).slice(0, TEXT_MAX);
      const r = await this.prisma.waChatMessage.updateMany({ where: { id }, data: { text } });
      if (r.count) await this.prisma.waContact.updateMany({ where: { phone, lastKind: "audio", lastText: "" }, data: { lastText: text.slice(0, LAST_MAX) } });
    });
  }

  /** A message of ours has gone out. */
  async said(phone: string, message: unknown, wamid: string | null, now = this.stamp()): Promise<void> {
    const w = this.days() ? saidIn(message) : null;
    if (!w || !wamid) return;
    await this.keep(phone, () => this.prisma.waChatMessage.create({ data: { id: wamid, phone, out: true, kind: w.kind, text: maskChat(w.text).slice(0, TEXT_MAX), createdAt: now } }));
  }

  /** Somebody of the office has written to him on the page; the line as it is shown there. */
  async wrote(phone: string, words: string, wamid: string, by: string, now = this.stamp()): Promise<WaChatLine> {
    const line = { id: wamid, phone, out: true, by, state: "sent", kind: "text", text: maskChat(words).slice(0, TEXT_MAX), createdAt: now };
    if (this.days()) await this.keep(phone, () => this.prisma.waChatMessage.create({ data: line }));
    return lineOf(line);
  }

  private async keep(phone: string, fn: () => Promise<unknown>): Promise<void> {
    try {
      if (!this.orgId || !phone || (await this.officePhones()).has(phone)) return;
      await fn();
    } catch (e: any) {
      this.log.warn(`a line of a chat was not kept: ${e?.code ?? e?.name ?? "error"}`);
    }
  }

  /** The owner's numbers and those of the people on the Team page. */
  private office: { at: number; phones: Set<string> } | null = null;
  async officePhones(now = Date.now()): Promise<Set<string>> {
    if (this.office && now - this.office.at < OFFICE_MS) return this.office.phones;
    const team = await this.prisma.membership.findMany({ where: { organizationId: this.orgId, status: "ACTIVE" }, select: { user: { select: { mobile: true } } } });
    const phones = new Set([
      ...alertNumbers(process.env.WA_OWNER_NUMBERS || process.env.WA_ALERT_NUMBERS),
      ...alertNumbers(team.map((m: { user: { mobile: string | null } | null }) => m.user?.mobile ?? "").join(",")),
    ]);
    this.office = { at: now, phones };
    return phones;
  }

  /** Words older than WA_CHAT_DAYS go, from the list too; who wrote and when stays. */
  async purge(now = new Date()): Promise<number> {
    const old = new Date(now.getTime() - this.days() * 864e5);
    const { count } = await this.prisma.waChatMessage.deleteMany({ where: { createdAt: { lt: old } } });
    await this.prisma.waContact.updateMany({ where: { lastInboundAt: { lt: old }, lastText: { not: null } }, data: { lastText: null, lastKind: null } });
    if (count) this.log.log(`${count} old lines of chats deleted`);
    return count;
  }

  // ---------- showing ----------
  /** The page and the owner's question belong to the one organization whose number the bot answers on. */
  isBotsOffice(organizationId: string): boolean {
    return !!this.orgId && organizationId === this.orgId;
  }

  async people(o: { since: WaChatSince; q?: string; before?: Date | null }, now = new Date()): Promise<WaChatList> {
    const hidden = [...(await this.officePhones())];
    const customers = { notIn: hidden };
    const wrote = (since: WaChatSince) => {
      const from = sinceOf(since, now);
      return this.prisma.waContact.count({ where: { phone: customers, ...(from ? { lastInboundAt: { gte: from } } : {}) } });
    };
    const from = sinceOf(o.since, now);
    const rows = await this.prisma.waContact.findMany({
      where: {
        AND: [{ phone: customers }, ...(from ? [{ lastInboundAt: { gte: from } }] : []), ...(o.before ? [{ lastInboundAt: { lt: o.before } }] : []), ...(await this.matching(o.q))],
      },
      orderBy: { lastInboundAt: "desc" },
      take: PAGE + 1,
    });
    const [today, week, all] = await Promise.all([wrote("today"), wrote("week"), wrote("all")]);
    return { data: await this.persons(rows.slice(0, PAGE)), counts: { today, week, all }, more: rows.length > PAGE, days: this.days() };
  }

  /** By a name (WhatsApp's or the party's) or a part of the number. */
  private async matching(q: string | undefined): Promise<object[]> {
    const words = (q ?? "").trim().slice(0, 60);
    if (!words) return [];
    const digits = words.replace(/\D/g, "");
    if (digits.length >= 3) return [{ phone: { contains: digits.length > 10 ? digits.slice(-10) : digits } }];
    const named = { contains: words, mode: "insensitive" as const };
    const asked = await this.prisma.draftIntake.findMany({ where: { organizationId: this.orgId, customerName: named }, select: { phone: true }, take: 500 });
    return [{ OR: [{ name: named }, { phone: { in: asked.map((r: { phone: string }) => r.phone) } }] }];
  }

  private async persons(rows: any[]): Promise<WaChatPerson[]> {
    if (!rows.length) return [];
    const now = new Date();
    const phone = { in: rows.map((r) => r.phone as string) };
    const [asked, calls, providers] = await Promise.all([
      this.prisma.draftIntake.findMany({ where: { organizationId: this.orgId, phone, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" }, select: { id: true, phone: true, customerName: true, status: true }, take: 1000 }),
      this.prisma.callbackRequest.findMany({ where: { organizationId: this.orgId, phone, status: "NEW" }, select: { phone: true, customerName: true }, take: 1000 }),
      this.prisma.appProvider.findMany({ where: { organizationId: this.orgId, phone, status: { not: "NO" } }, select: { phone: true, name: true }, take: 1000 }),
    ]);
    const of = { asked: firstBy(asked as any[], (r) => r.phone), named: firstBy((asked as any[]).filter((r) => r.customerName), (r) => r.phone), calls: firstBy(calls as any[], (r) => r.phone), providers: firstBy(providers as any[], (r) => r.phone) };
    return rows.map((r) => {
      const request = of.asked.get(r.phone);
      const sent = request?.status === "SUBMITTED" ? request : null;
      const tags: WaChatTag[] = [...(of.providers.has(r.phone) ? (["provider"] as const) : []), ...(of.calls.has(r.phone) ? (["call"] as const) : []), ...(r.officeUntil > now ? (["office"] as const) : []), ...(r.blockedAt ? (["blocked"] as const) : [])];
      return {
        phone: r.phone,
        name: of.named.get(r.phone)?.customerName || of.providers.get(r.phone)?.name || r.name || of.calls.get(r.phone)?.customerName || null,
        lastAt: r.lastInboundAt.toISOString(),
        lastText: r.lastText ?? null,
        lastKind: (r.lastKind as WaChatKind | null) ?? null,
        unread: r.lastKind != null && (!r.seenAt || r.seenAt < r.lastInboundAt),
        messages: r.inboundCount ?? 0,
        requestId: sent?.id ?? null,
        requestRef: sent ? requestRef(sent.id) : null,
        tags,
      };
    });
  }

  /** A customer who has written to the bot. null = he never did, or is of the office. */
  async customer(phone: string): Promise<any | null> {
    return (await this.officePhones()).has(phone) ? null : this.prisma.waContact.findUnique({ where: { phone } });
  }

  /** How he stands in the list; his chat stays "new". */
  async person(phone: string): Promise<WaChatPerson | null> {
    const row = await this.customer(phone);
    return row && (await this.persons([row]))[0]!;
  }

  /** One chat, the latest lines (or those before `before`), oldest first. null = he never wrote, or is of the office. */
  async chat(phone: string, before: Date | null, now = new Date()): Promise<WaChat | null> {
    const row = await this.customer(phone);
    if (!row) return null;
    const rows = await this.prisma.waChatMessage.findMany({ where: { phone, ...(before ? { createdAt: { lt: before } } : {}) }, orderBy: { createdAt: "desc" }, take: LINES + 1 });
    const person = (await this.persons([row]))[0]!;
    if (!before) await this.prisma.waContact.updateMany({ where: { phone }, data: { seenAt: now } });
    return {
      person,
      data: rows.slice(0, LINES).reverse().map(lineOf),
      more: rows.length > LINES,
      days: this.days(),
      writeTill: yet(new Date(row.lastInboundAt.getTime() + WINDOW_MS), now),
      quietTill: yet(row.officeUntil, now),
    };
  }

  /** The owner writes "आज किसने मैसेज किया". null = something else. */
  async ownerText(text: string, now = new Date()): Promise<string[] | null> {
    const when = this.orgId ? readWho(text) : null;
    if (!when) return null;
    const from = when === "week" ? istMidnight(now, 6) : istMidnight(now, when === "yesterday" ? 1 : 0);
    const link = `${(process.env.WA_APP_URL || "https://app.nsk.mpe-registry.com").replace(/\/+$/, "")}/chats`;
    const phone = { notIn: [...(await this.officePhones())] };
    if (when === "yesterday") {
      // Who wrote yesterday and again today is found by his lines, not by when he wrote last.
      const lines = await this.prisma.waChatMessage.findMany({ where: { phone, out: false, createdAt: { gte: from, lt: istMidnight(now) } }, orderBy: { createdAt: "desc" }, take: 2000 });
      const last = firstBy(lines as any[], (m) => m.phone);
      const known = await this.prisma.waContact.findMany({ where: { phone: { in: [...last.keys()] } } });
      const people = (await this.persons(known)).map((p) => ({ ...p, lastAt: last.get(p.phone).createdAt.toISOString(), lastText: last.get(p.phone).text, lastKind: last.get(p.phone).kind as WaChatKind }));
      people.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
      return [whoText(when, people, people.length, link, now)];
    }
    const where = { phone, lastInboundAt: { gte: from } };
    const [rows, total] = await Promise.all([this.prisma.waContact.findMany({ where, orderBy: { lastInboundAt: "desc" }, take: WHO_MAX }), this.prisma.waContact.count({ where })]);
    return [whoText(when, await this.persons(rows), total, link, now)];
  }
}
