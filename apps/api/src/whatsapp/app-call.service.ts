import { Injectable, Logger } from "@nestjs/common";
import { AttendanceService } from "../attendance/attendance.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { APP_CALL, APP_CALL_WORD, type AppCall, appCallAt, appCallPurpose, WHEN_HI } from "./app-call.js";
import { CallbackService } from "./callback.service.js";
import { appServer } from "./munshi-order.service.js";

const WAIT_MS = 10_000;
/** The same person pressing again within this time has asked once. */
const AGAIN_MS = 10 * 60_000;
/** More than this in ten minutes, from everybody together, is no customer. */
const AT_MOST = 40;

/**
 * Somebody in the calculator app asks to be called. The two servers share no secret: the app's server tells this one only
 * a word, and this one fetches the request with it from that server's own fixed address, where it is given out once. So
 * a call gets into the office's list only for a person who is signed in to the app. The list, its alert to the owner on
 * WhatsApp and who works on it: CallbackService. Logs carry numbers of call-backs only.
 */
@Injectable()
export class AppCallService {
  private readonly log = new Logger("AppCall");
  private readonly orgId = process.env.WA_DEFAULT_ORG_ID ?? "";
  private lately: number[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly attendance: AttendanceService,
    private readonly callbacks: CallbackService,
  ) {}

  /** null = refused; otherwise when the office calls (`at` null: shortly, it is open). */
  async take(body: unknown, now = new Date()): Promise<{ at: string | null } | null> {
    const word = APP_CALL_WORD.safeParse(body);
    this.lately = this.lately.filter((t) => now.getTime() - t < AGAIN_MS);
    if (!word.success || this.lately.length >= AT_MOST) return null;
    this.lately.push(now.getTime());
    const c = await this.fetch(word.data.word);
    if (!c) return null;

    const had = await this.prisma.callbackRequest.findFirst({
      where: { organizationId: this.orgId, phone: c.phone, source: "app", status: "NEW", createdAt: { gte: new Date(now.getTime() - AGAIN_MS) } },
      orderBy: { number: "desc" },
    });
    const at = appCallAt(c.when, now, await this.attendance.settings(this.orgId), (await this.attendance.holidays(this.orgId)).map((h) => h.date));
    if (had) return { at: (had.preferredAt ?? at)?.toISOString() ?? null };
    const { number } = await this.callbacks.create({ phone: c.phone, customerName: c.name?.trim() || null, preferredAt: at, preferredText: WHEN_HI[c.when], purpose: appCallPurpose(c), source: "app" });
    this.log.log(`call-back #${number} from the app`);
    return { at: at?.toISOString() ?? null };
  }

  private async fetch(word: string): Promise<AppCall | null> {
    try {
      const res = await fetch(`${appServer()}/api/app/calls/${word}`, { signal: AbortSignal.timeout(WAIT_MS) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`http-${res.status}`);
      const c = APP_CALL.safeParse(await res.json());
      if (!c.success) throw new Error(c.error.issues.map((i) => i.path.join(".")).join(", "));
      return c.data;
    } catch (e: any) {
      this.log.warn(`a call of the app did not come (${e?.message ?? "error"})`);
      return null;
    }
  }
}
