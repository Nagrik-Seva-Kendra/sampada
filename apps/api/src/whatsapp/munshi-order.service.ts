import { randomBytes } from "node:crypto";
import { Injectable, Logger, Optional } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { BotDraftService } from "./bot-draft.service.js";
import { fullPhone } from "./chat-words.js";
import { waitsForMoney } from "./draft-pay.js";
import { DraftPayService } from "./draft-pay.service.js";
import { safeWords } from "./draft-talk.js";
import { againText, MUNSHI_DRAFT, type MunshiDraft, munshiKind, NO_SUCH_DRAFT, NOT_NOW, orderedText, OTHERS_DRAFT } from "./munshi-order.js";
import { WaOutboxService } from "./wa-outbox.service.js";
import { requestRef } from "./wa-requests.mapper.js";

/** The server of the calculator app (repo gdl-calc-backend). */
export const appServer = (env: NodeJS.ProcessEnv = process.env): string => (env.MUNSHI_API_URL || "https://api.mpe-registry.com").replace(/\/+$/, "");
const WAIT_MS = 20_000;

/**
 * Orders of munshi ji's drafts. The two servers share no secret: this one asks for a draft with a word that nobody
 * else knows, and the app's server brings the text to this server's own fixed address together with that word. So the
 * number of a draft alone gives nobody its text, and nothing that was not asked for a moment ago is taken in.
 * Logs carry request refs only.
 */
@Injectable()
export class MunshiOrderService {
  private readonly log = new Logger("MunshiOrder");
  private readonly orgId = process.env.WA_DEFAULT_ORG_ID ?? "";
  private readonly waits = new Map<string, { ref: string; came: (d: MunshiDraft) => void }>();
  private readonly busy = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: WaOutboxService,
    private readonly drafts: BotDraftService,
    @Optional() private readonly pay?: DraftPayService,
  ) {}

  /** What the app's server brought (munshi-order.controller.ts); false = nobody waits for it. */
  receive(body: unknown): boolean {
    const { nonce, draft } = (body ?? {}) as { nonce?: unknown; draft?: unknown };
    const wait = typeof nonce === "string" ? this.waits.get(nonce) : undefined;
    if (!wait) return false;
    const d = MUNSHI_DRAFT.safeParse(draft);
    if (!d.success || d.data.ref !== wait.ref) {
      this.log.warn(`a draft of the app does not fit (${d.success ? "number" : d.error.issues.map((i) => i.path.join(".")).join(", ")})`);
      return false;
    }
    this.waits.delete(nonce as string);
    wait.came(d.data);
    return true;
  }

  /** "none" = no such draft (any more); null = it did not come. */
  private async bring(ref: string): Promise<MunshiDraft | "none" | null> {
    const nonce = randomBytes(24).toString("base64url");
    let timer: NodeJS.Timeout | undefined;
    const coming = new Promise<MunshiDraft | null>((ok) => {
      timer = setTimeout(() => ok(null), WAIT_MS);
      this.waits.set(nonce, { ref, came: ok });
    });
    try {
      const res = await fetch(`${appServer()}/api/munshi/drafts/${ref}/send`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ nonce }), signal: AbortSignal.timeout(WAIT_MS) });
      if (res.status === 404) return "none";
      if (!res.ok) throw new Error(`http-${res.status}`);
      return await coming;
    } catch (e: any) {
      this.log.warn(`a draft of the app did not come (${e?.message ?? "error"})`);
      return null;
    } finally {
      clearTimeout(timer);
      this.waits.delete(nonce);
    }
  }

  /** A draft's number came from this customer: the replies for him. */
  async take(ctx: { phone: string; name: string }, munshiRef: string, now = new Date()): Promise<string[]> {
    if (this.busy.has(munshiRef)) return [];
    this.busy.add(munshiRef);
    try {
      return await this.order(ctx, munshiRef, now);
    } finally {
      this.busy.delete(munshiRef);
    }
  }

  private async order(ctx: { phone: string; name: string }, munshiRef: string, now: Date): Promise<string[]> {
    const had: any = await this.prisma.draftIntake.findFirst({ where: { ...(this.orgId ? { organizationId: this.orgId } : {}), data: { path: ["munshiRef"], equals: munshiRef } } });
    if (had) return had.phone === ctx.phone ? this.again(had, now) : [OTHERS_DRAFT];

    const d = await this.bring(munshiRef);
    if (d === "none") return [NO_SUCH_DRAFT];
    if (!d) {
      await this.outbox.alertOwners(`⚠️ ऐप में मुंशी जी का बनाया ड्राफ्ट बॉट तक नहीं पहुँचा (नंबर NSK-M-${munshiRef})। ग्राहक: ${fullPhone(ctx.phone)}`).catch(() => undefined);
      return [NOT_NOW];
    }
    const kind = munshiKind(d);
    const said = safeWords(d.said.trim());
    const row: any = await this.prisma.draftIntake.create({
      data: {
        organizationId: this.orgId,
        phone: ctx.phone,
        customerName: ctx.name,
        step: "FINAL",
        status: "SUBMITTED",
        workStatus: "NEW",
        needsStaff: true,
        staffNote: "ऐप के मुंशी जी का बनाया ड्राफ्ट",
        data: { deedType: "other", docKind: kind.id, requestedDeed: kind.hindi, otherDetail: said.slice(0, 4000) || null, draftLang: d.lang, munshiRef, submittedAt: now.getTime() },
      },
    });
    const ref = requestRef(row.id);
    await this.drafts.adopt(row, kind, d.lang, { deed: d.deed, fill: d.fill, notes: d.notes, cards: [] }, said);
    this.log.log(`request ${ref}: a draft of the app (${kind.id}, ${d.lang})`);
    return [orderedText(kind, d.lang, ref, (await this.pay?.priceNow()) ?? null)];
  }

  private async again(row: any, now: Date): Promise<string[]> {
    if (this.pay && waitsForMoney(row.data?.draftPay) && (await this.pay.once(row, now))) return [];
    return [againText(requestRef(row.id), row.data?.botDraft?.status)];
  }
}
