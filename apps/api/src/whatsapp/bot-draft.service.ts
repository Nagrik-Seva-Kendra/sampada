import { randomUUID } from "node:crypto";
import { Injectable, Logger, Optional } from "@nestjs/common";
import { AI_DRAFT_MODEL, readStream } from "../ai-draft/claude.js";
import { type AiPropertyType, aiPropertyTypeOf, classifyPropertyType, leakCount, maskArchive } from "../ai-draft/archive-text.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { BOT_DRAFT_SYSTEM, type DraftAnswer, type DraftCommand, deedDocx, draftKind, ownerDraftText, parseDraftAnswer } from "./bot-draft.js";
import { fullPhone } from "./chat-words.js";
import { askedOwnerText, asksMoney, type PayCommand, type PayState, sendLines, stillWaitingText, waitsForMoney } from "./draft-pay.js";
import { DraftPayService } from "./draft-pay.service.js";
import { WaOutboxService } from "./wa-outbox.service.js";
import { readMedia, putMedia } from "./wa-media.js";
import { requestRef } from "./wa-requests.mapper.js";
import { WA_TEMPLATES } from "@sampada/shared";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MIME_BY_EXT: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
/** Files sent to the model, and their total size (the API's request limit is ~32 MB). */
const MAX_FILES = 8;
const MAX_BYTES = 20 * 1024 * 1024;
const DRAFT_ASK_CUSTOMER = 'कृपया पढ़कर बताएं — सब सही हो तो "सही" लिखें, कुछ बदलना हो तो लिखें क्या बदलना है।';

/** Request data the model may see: no file keys, no ID card files, Aadhaar to the last 4 digits. */
export function factsForModel(data: Record<string, unknown>): string {
  const skip = /^(docs|extraDocs|idFiles|draftReview|draftPay|botDraft|tapChoices|lastPrompt|geo)/;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data ?? {})) {
    if (skip.test(k) || v == null || v === "") continue;
    out[k] = v;
  }
  return JSON.stringify(out, (_k, v) => (typeof v === "string" ? v.replace(/\b(\d{4})\s?(\d{4})\s?(\d{4})\b/g, "XXXX XXXX $3") : v), 1).slice(0, 12000);
}

/**
 * The bot drafts the deed itself when a request is submitted (all deed
 * types): the customer's papers + the request data + the instruction, with
 * the office's own archive deeds as examples. The draft goes to the owner as
 * a Word file; only "ड्राफ्ट <ref> भेजो" sends it to the customer, who is asked
 * for the fee first when the owner has set one (draft-pay.service.ts).
 *
 * WhatsApp has no signed-in user, so the archive is read and written with the
 * audited unscoped client, the organization always named.
 * Logs carry request refs only -- never names, numbers or deed text.
 */
@Injectable()
export class BotDraftService {
  private readonly log = new Logger("BotDraft");
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: WaOutboxService,
    @Optional() private readonly pay?: DraftPayService,
  ) {}

  private get archive() {
    return this.prisma.$unscoped.deedTemplate;
  }

  enabled(): boolean {
    return !!process.env.ANTHROPIC_API_KEY && process.env.BOT_DRAFT !== "off";
  }

  /** Fire-and-forget after submit: never throws into the conversation. */
  start(requestId: string, change?: string): void {
    if (!this.enabled() || this.running.has(requestId)) return;
    this.running.add(requestId);
    void this.draft(requestId, change)
      .catch((e) => this.log.error(`bot draft ${requestRef(requestId)} failed: ${e?.message ?? "error"}`))
      .finally(() => this.running.delete(requestId));
  }

  async draft(requestId: string, change?: string): Promise<boolean> {
    const row: any = await this.prisma.draftIntake.findFirst({ where: { id: requestId } });
    if (!row) return false;
    const ref = requestRef(row.id);
    const data: any = { ...(row.data ?? {}) };
    const kind = draftKind(data.deedType, [data.requestedDeed, data.otherDetail].filter(Boolean).join(" "));
    const prev: string | null = change ? await this.currentText(row) : null;

    const content: any[] = [];
    const old: string[] = []; // names and numbers of the examples: none of them may come out in the new deed
    if (!prev) {
      for (const f of await this.files(row, data)) content.push(f);
      const example = await this.example(row.organizationId, kind.archiveType, aiPropertyTypeOf(row.deed?.property?.propertyType));
      if (example) {
        content.push({ type: "text", text: `ARCHIVE EXAMPLE (${kind.archiveType}, personal details masked):\n${example.text}` });
        old.push(...example.originals);
      }
    }
    const ask = prev
      ? `Here is the current draft of a ${kind.hindi}. The owner asks for this change: "${change}". Apply only that change (and anything it necessarily affects), keep everything else as it is, and answer in the same three-block format.\n\nCURRENT DRAFT:\n${prev}`
      : [
          `Draft a ${kind.hindi} (${kind.archiveType}) for this request.`,
          data.requestedDeed ? `Customer asked for: "${String(data.requestedDeed).slice(0, 300)}"` : "",
          data.otherDetail ? `Customer's instruction (what the deed must do / what to correct): "${String(data.otherDetail).slice(0, 1500)}"` : "",
          change ? `The office's owner has seen an earlier draft and asks for this: "${change.slice(0, 1500)}". It comes before everything else.` : "",
          row.deed ? `Details already read from the customer's old registry: ${JSON.stringify(row.deed).slice(0, 4000)}` : "",
          `Request data (from the WhatsApp questions): ${factsForModel(data)}`,
          content.length ? "The customer's papers are attached above." : "No papers were attached: leave every unknown fact as ________.",
        ]
          .filter(Boolean)
          .join("\n\n");
    content.push({ type: "text", text: ask });

    const res = await this.call(content);
    const answer = parseDraftAnswer(res.text);
    if (!answer) {
      this.log.warn(`bot draft ${ref}: no deed in the answer (stop=${res.stopReason})`);
      await this.outbox.alertOwners(`⚠️ अनुरोध ${ref} का ड्राफ्ट बॉट नहीं बना सका — स्टाफ बनाए।`).catch(() => undefined);
      return false;
    }
    if (old.length && leakCount(answer.deed, old, [JSON.stringify([row.deed ?? {}, data])]) > 0) answer.notes.unshift("पुराने ड्राफ्ट का कोई नाम या नंबर इसमें आ गया हो सकता है, भेजने से पहले पूरा पढ़ लें।");
    await this.deliverToOwner(row, ref, kind.hindi, kind.archiveType, answer);
    this.log.log(`bot draft ${ref}: ok (${kind.archiveType}) in=${res.inputTokens} out=${res.outputTokens}${change ? " (changed)" : ""}`);
    return true;
  }

  /** Stores the deed (review pending), the Word file, and sends both to the owner. */
  private async deliverToOwner(row: any, ref: string, kindHindi: string, archiveType: string, a: DraftAnswer): Promise<void> {
    const buf = await deedDocx(a.deed);
    const key = `whatsapp/${row.organizationId}/drafts/${row.id}-bot-${Date.now()}.docx`;
    await putMedia(key, buf, DOCX_MIME);
    const owner = await this.prisma.membership.findFirst({ where: { organizationId: row.organizationId, role: "OWNER" }, select: { userId: true } }).catch(() => null);
    let deedId: string | null = null;
    if (owner?.userId) {
      deedId = randomUUID();
      await this.archive
        .create({
          data: {
            id: deedId,
            organizationId: row.organizationId,
            type: archiveType,
            title: `${kindHindi} — अनुरोध ${ref} (बॉट ड्राफ्ट)`,
            content: a.deed,
            status: "active",
            aiDraftStatus: "REVIEW_PENDING",
            createdById: owner.userId,
            createdByName: "WhatsApp बॉट",
            createdByRole: "OWNER",
            createdAt: new Date(),
          } as any,
        })
        .catch((e: any) => {
          deedId = null;
          this.log.warn(`bot draft ${ref}: deed not saved (${e?.message ?? "error"})`);
        });
    }
    // Drafting takes minutes: the request as it stands now (he may have paid, or changed something, meanwhile).
    const fresh: any = (await this.prisma.draftIntake.findFirst({ where: { id: row.id } })) ?? row;
    const data: any = { ...(fresh.data ?? {}) };
    data.botDraft = { key, deedId, kind: kindHindi, status: "AWAITING_OWNER", at: new Date().toISOString(), fill: a.fill, notes: a.notes };
    await this.prisma.draftIntake.update({ where: { id: row.id }, data: { data, ...(deedId && !fresh.deedTemplateId ? { deedTemplateId: deedId } : {}) } });
    const pay = (await this.pay?.settings(row.organizationId).catch(() => null)) ?? null;
    const text = ownerDraftText(ref, kindHindi, a, fullPhone(row.phone), sendLines(pay, ref, data.draftPay));
    for (const to of await this.outbox.ownerNumbers(row.organizationId)) {
      await this.outbox
        .send({ organizationId: row.organizationId, draftIntakeId: row.id, kind: "ALERT", to, text, document: { key, fileName: `draft-${ref}.docx`, mime: DOCX_MIME } })
        .catch(() => undefined);
    }
  }

  /** The owner's "ड्राफ्ट ..." command; replies for the owner. */
  async command(cmd: DraftCommand, now = new Date()): Promise<string[]> {
    const org = process.env.WA_DEFAULT_ORG_ID;
    const waiting: any[] = await this.prisma.draftIntake.findMany({ where: { status: "SUBMITTED", ...(org ? { organizationId: org } : {}) }, orderBy: { createdAt: "desc" }, take: 50 });
    const open = waiting.filter((r) => r.data?.botDraft?.status === "AWAITING_OWNER");
    const row = cmd.ref ? waiting.find((r) => requestRef(r.id) === cmd.ref) : open.length === 1 ? open[0] : null;
    if (!row) {
      if (!cmd.ref && open.length > 1) return [`${open.length} ड्राफ्ट इंतज़ार में हैं — अनुरोध नंबर भी लिखें, जैसे: ड्राफ्ट ${requestRef(open[0].id)} भेजो\n${open.map((r) => `• ${requestRef(r.id)} — ${r.data.botDraft.kind}`).join("\n")}`];
      return [cmd.ref ? `अनुरोध ${cmd.ref} का बॉट ड्राफ्ट नहीं मिला।` : "कोई बॉट ड्राफ्ट इंतज़ार में नहीं है।"];
    }
    const ref = requestRef(row.id);
    const bd = row.data?.botDraft;
    if (!bd?.key) return [`अनुरोध ${ref} का बॉट ड्राफ्ट नहीं बना है।`];
    if (cmd.kind === "cancel") {
      await this.setStatus(row, "CANCELLED");
      return [`ठीक है, अनुरोध ${ref} का ड्राफ्ट ग्राहक को नहीं भेजा जाएगा।`];
    }
    if (cmd.kind === "change") {
      if (!this.enabled()) return ["AI सेट नहीं है (ANTHROPIC_API_KEY)।"];
      this.start(row.id, cmd.change);
      return [`🔄 अनुरोध ${ref} का ड्राफ्ट बदल रहा हूँ — 2-3 मिनट में नया ड्राफ्ट आएगा।`];
    }
    if (bd.status === "SENT") return [`अनुरोध ${ref} का ड्राफ्ट पहले ही ग्राहक को भेजा जा चुका है।`];
    const money: PayState | undefined = row.data?.draftPay;
    if (this.pay && !cmd.free && money?.status !== "PAID" && money?.status !== "FREE") {
      if (money && waitsForMoney(money)) return [stillWaitingText(ref, money)];
      if (asksMoney(await this.pay.settings(row.organizationId))) {
        const { reached, price } = await this.pay.ask(row, now);
        await this.prisma.draftIntake.update({ where: { id: row.id }, data: { workStatus: "DRAFT_READY" } });
        return [askedOwnerText(ref, price, reached, fullPhone(row.phone))];
      }
    }
    if (this.pay && cmd.free && money?.status !== "PAID") await this.pay.mark(row, { ...(money ?? { price: 0 }), status: "FREE", at: now.toISOString() });
    return this.release(row, now);
  }

  /** The Word file to the customer. */
  private async release(row: any, now: Date): Promise<string[]> {
    const ref = requestRef(row.id);
    const bd = row.data.botDraft;
    const n = await this.outbox.send({
      organizationId: row.organizationId,
      draftIntakeId: row.id,
      kind: "DRAFT",
      to: row.phone,
      text: `अनुरोध नंबर ${ref} का ड्राफ्ट (${bd.kind}) — केवल जाँच हेतु।\n${DRAFT_ASK_CUSTOMER}`,
      template: { name: WA_TEMPLATES.draft.name, language: WA_TEMPLATES.draft.language, params: [ref] },
      document: { key: bd.key, fileName: `draft-${ref}.docx`, mime: DOCX_MIME },
    });
    const data: any = { ...(row.data ?? {}) };
    data.botDraft = { ...bd, status: "SENT", sentAt: now.toISOString() };
    data.draftReview = { notificationId: n.id, key: bd.key, sentAt: n.status === "SENT" ? now.toISOString() : null, awaiting: n.status === "SENT" };
    await this.prisma.draftIntake.update({ where: { id: row.id }, data: { data, workStatus: "DRAFT_READY" } });
    this.log.log(`bot draft ${ref} sent to customer: ${n.status}`);
    return n.status === "SENT"
      ? [`✅ अनुरोध ${ref} का ड्राफ्ट ग्राहक को भेज दिया।`]
      : [`⏳ ग्राहक का 24 घंटे का WhatsApp समय निकल गया है — सूचना भेज दी, ग्राहक के लिखते ही ड्राफ्ट चला जाएगा। फ़ोन: ${fullPhone(row.phone)}`];
  }

  /**
   * The owner about money: "पैसा मिला AB12CD" sends the draft, "पैसा नहीं मिला AB12CD" asks the customer for the
   * payment's number, the rest are the settings. null = his words were not about a draft's fee after all.
   */
  async payCommand(cmd: PayCommand, phone: string, now = new Date()): Promise<string[] | null> {
    if (!this.pay) return null;
    if (cmd.kind !== "paid" && cmd.kind !== "unpaid") return this.pay.set(cmd, phone, now);
    const org = process.env.WA_DEFAULT_ORG_ID;
    const rows: any[] = await this.prisma.draftIntake.findMany({ where: { status: "SUBMITTED", ...(org ? { organizationId: org } : {}) }, orderBy: { createdAt: "desc" }, take: 300 });
    const waiting = rows.filter((r) => waitsForMoney(r.data?.draftPay));
    const row = cmd.ref ? rows.find((r) => requestRef(r.id) === cmd.ref) : waiting.length === 1 ? waiting[0] : null;
    if (!row) {
      // "paisa mil gaya bhaiya": six letters, but no request's number.
      if (cmd.ref && /\d/.test(cmd.ref)) return [`अनुरोध ${cmd.ref} नहीं मिला।`];
      if (!waiting.length) return null;
      const word = cmd.kind === "paid" ? "पैसा मिला" : "पैसा नहीं मिला";
      return [`किस अनुरोध का? नंबर भी लिखें, जैसे: ${word} ${requestRef(waiting[0].id)}\n${waiting.slice(0, 15).map((r) => `• ${requestRef(r.id)} — ${r.data.botDraft?.kind ?? "ड्राफ्ट"}, ${fullPhone(r.phone)}`).join("\n")}`];
    }
    const ref = requestRef(row.id);
    const money: PayState | undefined = row.data?.draftPay;
    if (cmd.kind === "unpaid") {
      if (!money || !waitsForMoney(money)) return [`अनुरोध ${ref} का पैसा माँगा नहीं गया है।`];
      return [(await this.pay.notSeen(row)) ? `ठीक है। अनुरोध ${ref} के ग्राहक से UTR नंबर या स्क्रीनशॉट माँग लिया।` : `अनुरोध ${ref} के ग्राहक तक संदेश नहीं पहुँचा। फ़ोन: ${fullPhone(row.phone)}`];
    }
    if (money?.status === "PAID") return [`अनुरोध ${ref} का पैसा पहले ही दर्ज है।`];
    const price = money?.price ?? (await this.pay.settings(row.organizationId)).price;
    await this.pay.mark(row, { ...(money ?? {}), price, status: "PAID", at: now.toISOString() });
    this.log.log(`request ${ref}: the owner has seen the draft fee`);
    const noted = `✅ अनुरोध ${ref}: ₹${price} मिलना दर्ज कर लिया।`;
    if (row.data?.botDraft?.status !== "AWAITING_OWNER") return [row.data?.botDraft?.status === "SENT" ? `${noted} ड्राफ्ट पहले ही जा चुका है।` : `${noted} ड्राफ्ट बनते ही "ड्राफ्ट ${ref} भेजो" लिखें।`];
    return [noted, ...(await this.release(row, now))];
  }

  private async setStatus(row: any, status: string): Promise<void> {
    const data: any = { ...(row.data ?? {}) };
    data.botDraft = { ...(data.botDraft ?? {}), status };
    if (status === "CANCELLED" && waitsForMoney(data.draftPay)) delete data.draftPay; // his link asks for nothing any more
    await this.prisma.draftIntake.update({ where: { id: row.id }, data: { data } });
  }

  private async currentText(row: any): Promise<string | null> {
    const id = row.data?.botDraft?.deedId ?? row.deedTemplateId;
    if (!id) return null;
    const d = await this.archive.findFirst({ where: { id, organizationId: row.organizationId }, select: { content: true } }).catch(() => null);
    return d?.content ?? null;
  }

  /** The customer's papers (registry, sanction letter, extra pages) as model blocks; ID card photos are left out. */
  private async files(row: any, data: any): Promise<any[]> {
    const keys = [row.documentKey, ...Object.values(data.docs ?? {}), ...(data.extraDocs ?? [])].filter((k): k is string => typeof k === "string");
    const out: any[] = [];
    let total = 0;
    for (const key of [...new Set(keys)].slice(0, MAX_FILES)) {
      const mime = MIME_BY_EXT[key.split(".").pop()?.toLowerCase() ?? ""];
      if (!mime) continue;
      const buf = await readMedia(key).catch(() => null);
      if (!buf || total + buf.length > MAX_BYTES) continue;
      total += buf.length;
      const source = { type: "base64", media_type: mime, data: buf.toString("base64") };
      out.push(mime === "application/pdf" ? { type: "document", source } : { type: "image", source });
    }
    return out;
  }

  /**
   * One of the office's own deeds of this type, the newest for the same kind of property (plot, house, field, flat),
   * masked. One is enough for its form and wording, and a second would double what a draft costs.
   */
  private async example(organizationId: string, type: string, wanted: AiPropertyType | null): Promise<{ text: string; originals: string[] } | null> {
    const rows: { title: string | null; content: string }[] = await this.archive
      .findMany({ where: { organizationId, type, status: "active", aiDraftStatus: null, starterSourceId: null }, orderBy: { createdAt: "desc" }, take: 40, select: { title: true, content: true } })
      .catch((e: any) => {
        this.log.warn(`no archive example (${e?.name ?? "error"})`);
        return [];
      });
    const whole = rows.filter((r) => r.content.length > 1200);
    const pick = (wanted && whole.find((r) => classifyPropertyType(r.content, r.title ?? "") === wanted)) || whole[0];
    if (!pick) return null;
    const m = maskArchive(pick.content.slice(0, 12000));
    return { text: m.text, originals: m.originals };
  }

  private async call(content: any[]) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": process.env.ANTHROPIC_API_KEY as string, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: AI_DRAFT_MODEL(),
        max_tokens: 16000,
        stream: true,
        thinking: { type: "adaptive" },
        output_config: { effort: "high" },
        system: BOT_DRAFT_SYSTEM,
        messages: [{ role: "user", content }],
      }),
    });
    if (!res.ok || !res.body) throw new Error(`http-${res.status}`);
    return readStream(res.body);
  }
}
