import { randomUUID } from "node:crypto";
import { Injectable, Logger, type OnModuleInit, Optional } from "@nestjs/common";
import { AI_DRAFT_MODEL, readStream } from "../ai-draft/claude.js";
import { type AiPropertyType, aiPropertyTypeOf, classifyPropertyType, leakCount, maskArchive } from "../ai-draft/archive-text.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { afterText, type DraftAnswer, type DraftCommand, deedDocx, draftKind, draftSystem, ownerDraftText, paperNotes, parseDraftAnswer, strayWords } from "./bot-draft.js";
import { documentById, type DraftKind, type DraftLang } from "./documents.js";
import { langInside } from "./draft-talk.js";
import { fullPhone } from "./chat-words.js";
import { askedOwnerText, asksMoney, type PayCommand, type PayState, sendLines, stillWaitingText, waitsForMoney } from "./draft-pay.js";
import { DraftPayService } from "./draft-pay.service.js";
import { WaOutboxService } from "./wa-outbox.service.js";
import { readMedia, putMedia } from "./wa-media.js";
import { requestRef } from "./wa-requests.mapper.js";
import { WA_TEMPLATES } from "@sampada/shared";

const indianDate = (d: Date): string => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10).split("-").reverse().join("-");
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MIME_BY_EXT: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
/** Files sent to the model, and their total size (the API's request limit is ~32 MB). */
const MAX_FILES = 16;
const MAX_BYTES = 20 * 1024 * 1024;
/** Pages sent one by one a moment after the request still belong to it: the drafting starts when nothing more comes. */
const waitMs = (): number => {
  const n = Number(process.env.WA_DRAFT_WAIT_MS ?? (process.env.NODE_ENV === "test" ? 0 : 40_000));
  return Number.isFinite(n) && n >= 0 ? n : 40_000;
};
/** The model was busy or not reached: tried again after these pauses, then the owner is told. */
const AGAIN_MS = process.env.NODE_ENV === "test" ? [1, 1] : [45_000, 180_000];
const RESUME_AFTER_MS = 3 * 60_000;
const RESUME_WITHIN_MS = 3 * 3600_000;
const DRAFT_ASK_CUSTOMER = 'कृपया पढ़कर बताएं — सब सही हो तो "सही" लिखें, कुछ बदलना हो तो लिखें क्या बदलना है।';

/** Not the kind under which the archive files it: a co-ownership deed lies there with the gift deeds, and the draft would speak of a gift. */
const nameOf = (kind: DraftKind): string => `${kind.hindi} (${kind.english})`;

/** The drafting as the health page tells it: how many since the start, how many without a text, and the last one's kind. */
const tally = { written: 0, failed: 0, last: "" };
const note = (ok: boolean, kind: DraftKind, lang: DraftLang): void => {
  tally[ok ? "written" : "failed"]++;
  tally.last = `${kind.id} ${lang}${ok ? "" : " failed"}, ${new Date().toISOString().slice(0, 16)}Z`;
};
export const draftState = (): string => (tally.last ? `${tally.written} written, ${tally.failed} failed, last: ${tally.last}` : "none yet");

const strayNote = (deed: string, lang: DraftLang): string[] => {
  const stray = strayWords(deed, lang);
  return stray.length ? [`${lang === "en" ? "अंग्रेज़ी ड्राफ्ट में हिंदी" : "हिंदी ड्राफ्ट में अंग्रेज़ी"} के शब्द रह गए: ${stray.join(", ")}`] : [];
};

/** Request data the model may see: no file keys, no ID card files, Aadhaar to the last 4 digits. */
export function factsForModel(data: Record<string, unknown>): string {
  const skip = /^(docs|extraDocs|idFiles|draftReview|draftPay|botDraft|tapChoices|lastPrompt|geo|docKind|draftLang|requestedDeed|otherDetail|submittedAt|noDraft|munshiRef)/;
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
export class BotDraftService implements OnModuleInit {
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

  /** A restart of the server (a new version going live) cuts off what was being drafted: begun again a little later. */
  onModuleInit(): void {
    if (process.env.NODE_ENV === "test" || !this.enabled()) return;
    setTimeout(() => void this.resume().catch((e) => this.log.warn(`drafts not resumed (${e?.name ?? "error"})`)), RESUME_AFTER_MS).unref?.();
  }
  /** Requests of the last hours without a draft and without a word that there will be none. */
  async resume(now = new Date()): Promise<number> {
    const org = process.env.WA_DEFAULT_ORG_ID;
    const rows: any[] = await this.prisma.draftIntake.findMany({
      where: { status: "SUBMITTED", workStatus: "NEW", updatedAt: { gte: new Date(now.getTime() - RESUME_WITHIN_MS) }, ...(org ? { organizationId: org } : {}) },
      select: { id: true, data: true },
      take: 30,
    });
    const cut = rows.filter((r) => r.data?.deedType && !r.data.botDraft && !r.data.noDraft && !this.running.has(r.id) && !this.waiting.has(r.id));
    for (const r of cut) this.start(r.id);
    if (cut.length) this.log.log(`${cut.length} draft(s) begun again after a restart`);
    return cut.length;
  }

  private readonly waiting = new Map<string, NodeJS.Timeout>();
  /** After a request is in: drafts once no further page has come for a moment (WA_DRAFT_WAIT_MS). Called again, it waits anew. */
  soon(requestId: string): void {
    if (!this.enabled()) return;
    clearTimeout(this.waiting.get(requestId));
    const ms = waitMs();
    if (!ms) return this.start(requestId);
    this.waiting.set(
      requestId,
      setTimeout(() => {
        this.waiting.delete(requestId);
        this.start(requestId);
      }, ms),
    );
  }
  /** The drafting of this request has not begun yet: a page more can still go in. */
  stillWaits(requestId: string): boolean {
    return this.waiting.has(requestId);
  }

  /** Fire-and-forget: never throws into the conversation. */
  start(requestId: string, change?: string, lang?: DraftLang): void {
    if (!this.enabled() || this.running.has(requestId)) return;
    this.running.add(requestId);
    void this.tries(requestId, change, lang)
      .catch((e) => this.log.error(`bot draft ${requestRef(requestId)}: ${e?.message ?? "error"}`))
      .finally(() => this.running.delete(requestId));
  }

  private async tries(requestId: string, change?: string, lang?: DraftLang): Promise<void> {
    const ref = requestRef(requestId);
    for (let n = 0; ; n++) {
      try {
        await this.draft(requestId, change, lang);
        return;
      } catch (e: any) {
        this.log.error(`bot draft ${ref} failed: ${e?.message ?? "error"}`);
        if (n >= AGAIN_MS.length) break;
        await new Promise((r) => setTimeout(r, AGAIN_MS[n]));
      }
    }
    if (!change) await this.noDraft(requestId);
    await this.outbox.alertOwners(`⚠️ अनुरोध ${ref} का ड्राफ्ट अभी नहीं बन पाया, AI से जवाब नहीं आया। थोड़ी देर बाद लिखें: ${change ? `ड्राफ्ट ${ref} बदलो ${change.slice(0, 200)}` : `ड्राफ्ट ${ref} दोबारा`}`).catch(() => undefined);
  }

  async draft(requestId: string, change?: string, wanted?: DraftLang): Promise<boolean> {
    const row: any = await this.prisma.draftIntake.findFirst({ where: { id: requestId } });
    if (!row) return false;
    const ref = requestRef(row.id);
    const data: any = { ...(row.data ?? {}) };
    const kind = draftKind(data.deedType, data.requestedDeed, data.docKind, data.otherDetail);
    const lang: DraftLang = wanted ?? (data.draftLang === "en" || (!data.draftLang && langInside(`${data.requestedDeed ?? ""} ${data.otherDetail ?? ""}`) === "en") ? "en" : "hi");
    const prev: string | null = change ? await this.currentText(row) : null;

    // All his papers; on a change only the pages that came after the draft was written.
    const seen: string[] = prev ? (data.botDraft?.seen ?? this.keysOf(row, data)) : [];
    const files = await this.files(row, data, seen);
    const keys = files.map((f) => f.key);
    const { content, old } = prev
      ? { old: [], content: [...files.map((f) => f.block), { type: "text", text: `Here is the current draft of a ${nameOf(kind)}. The owner asks for this change: "${change}". Apply only that change (and anything it necessarily affects), keep everything else as it is, keep to the language of the instructions, and answer in the same format.${keys.length ? ` The customer has sent ${keys.length} more page(s) since then, attached above: take over what they say.` : ""}\n\n${paperNotes(kind)}\n\nCURRENT DRAFT:\n${prev}` }] }
      : await this.firstAsk(row.organizationId, kind, data, row.deed, files, change);

    const res = await this.call(content, lang, kind).catch((e) => {
      note(false, kind, lang);
      throw e;
    });
    const answer = parseDraftAnswer(res.text);
    note(!!answer, kind, lang);
    if (!answer) {
      this.log.warn(`bot draft ${ref}: no deed in the answer (stop=${res.stopReason})`);
      await this.noDraft(row.id);
      await this.outbox.alertOwners(`⚠️ अनुरोध ${ref} का ड्राफ्ट बॉट नहीं बना सका — स्टाफ बनाए।`).catch(() => undefined);
      return false;
    }
    if (!answer.deed) {
      await this.noDraft(row.id);
      await this.outbox.alertOwners([`⚠️ अनुरोध ${ref} (${kind.hindi}), ग्राहक ${fullPhone(row.phone)}: बॉट ने यह ड्राफ्ट नहीं बनाया।`, ...answer.notes.map((n) => `• ${n}`), "ग्राहक से बात कर लें।"].join("\n")).catch(() => undefined);
      this.log.log(`bot draft ${ref}: not written, reason to the owner (${kind.id})`);
      return true;
    }
    if (res.stopReason === "max_tokens") answer.notes.unshift("ड्राफ्ट बहुत लंबा होने से बीच में कट गया है, पूरा नहीं है।");
    answer.notes.push(...strayNote(answer.deed, lang));
    if (old.length && leakCount(answer.deed, old, [JSON.stringify([row.deed ?? {}, data])]) > 0) answer.notes.unshift("पुराने ड्राफ्ट का कोई नाम या नंबर इसमें आ गया हो सकता है, भेजने से पहले पूरा पढ़ लें।");
    await this.deliverToOwner(row, ref, kind, lang, answer, answer.cards.map((n) => keys[n - 1]).filter((k): k is string => !!k), [...seen, ...keys]);
    this.log.log(`bot draft ${ref}: ok (${kind.id}, ${lang}) in=${res.inputTokens} out=${res.outputTokens}${change ? " (changed)" : ""}`);
    return true;
  }

  /** What the model is asked for a new paper; `old` = names and numbers of the office's example: none of them may come out in it. */
  private async firstAsk(organizationId: string, kind: DraftKind, data: any, deed: any, files: { block: any }[], change?: string): Promise<{ content: any[]; old: string[] }> {
    const content: any[] = files.map((f) => f.block);
    const example = kind.example ? await this.example(organizationId, kind.archiveType, aiPropertyTypeOf(deed?.property?.propertyType)) : null;
    if (example) content.push({ type: "text", text: `ARCHIVE EXAMPLE (${kind.archiveType}, personal details masked):\n${example.text}` });
    const ask = [
      `Draft a ${nameOf(kind)} for this request.`,
      paperNotes(kind),
      data.requestedDeed ? `Customer asked for: "${String(data.requestedDeed).slice(0, 600)}"` : "",
      data.otherDetail ? `Customer's instruction (what the paper must do / what to correct): "${String(data.otherDetail).slice(0, 4000)}"` : "",
      change ? `The office's owner has seen an earlier draft and asks for this: "${change.slice(0, 1500)}". It comes before everything else.` : "",
      deed ? `Details already read from the customer's old registry: ${JSON.stringify(deed).slice(0, 4000)}` : "",
      `Request data (from the WhatsApp questions): ${factsForModel(data)}`,
      `Today is ${indianDate(new Date())}.`,
      files.length ? `The customer's papers are attached above: ${files.length} file(s), numbered from 1 in that order.` : "No papers were attached: leave every unknown fact as ________.",
    ];
    content.push({ type: "text", text: ask.filter(Boolean).join("\n\n") });
    return { content, old: example?.originals ?? [] };
  }

  /**
   * For the self-check (self-check.service.ts): a paper for invented people, asked for and read exactly as a
   * customer's. Nothing is stored, nobody is told. A text that has something of the office's example in it is held back.
   */
  async sample(kind: DraftKind, lang: DraftLang, says: string): Promise<{ answer: DraftAnswer | null; stray: string[]; leak: boolean; example: boolean; stop: string | null; inTokens: number; outTokens: number }> {
    const data = { deedType: "other", docKind: kind.id, requestedDeed: kind.hindi, otherDetail: says, draftLang: lang };
    const { content, old } = await this.firstAsk(process.env.WA_DEFAULT_ORG_ID ?? "", kind, data, null, []);
    const res = await this.call(content, lang, kind);
    const answer = parseDraftAnswer(res.text);
    const leak = !!answer?.deed && old.length > 0 && leakCount(answer.deed, old, [JSON.stringify(data)]) > 0;
    return { answer: answer && leak ? { ...answer, deed: "" } : answer, stray: answer ? strayWords(answer.deed, lang) : [], leak, example: old.length > 0, stop: res.stopReason ?? null, inTokens: res.inputTokens, outTokens: res.outputTokens };
  }

  /** A draft that munshi ji has written in the app (munshi-order.service.ts): to the owner, as if it had been written here. */
  async adopt(row: any, kind: DraftKind, lang: DraftLang, answer: DraftAnswer, said: string): Promise<void> {
    await this.deliverToOwner(row, requestRef(row.id), kind, lang, { ...answer, notes: [...answer.notes, ...strayNote(answer.deed, lang)] }, [], [], { said });
  }

  /** The owner knows that he gets none for this request: it is not tried again by itself. */
  private async noDraft(id: string): Promise<void> {
    const fresh: any = await this.prisma.draftIntake.findFirst({ where: { id } });
    if (fresh) await this.prisma.draftIntake.update({ where: { id }, data: { data: { ...(fresh.data ?? {}), noDraft: true } } });
  }

  /** Stores the deed (review pending), the Word file, and sends both to the owner. `app` = munshi ji wrote it in the app, from these words. */
  private async deliverToOwner(row: any, ref: string, kind: DraftKind, lang: DraftLang, a: DraftAnswer, cards: string[], seen: string[], app?: { said: string }): Promise<void> {
    const kindHindi = kind.hindi;
    const buf = await deedDocx(a.deed, lang);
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
            type: kind.archiveType,
            title: `${kindHindi} — अनुरोध ${ref} (${app ? "मुंशी जी, ऐप" : "बॉट ड्राफ्ट"})`,
            content: a.deed,
            status: "active",
            aiDraftStatus: "REVIEW_PENDING",
            createdById: owner.userId,
            createdByName: app ? "मुंशी जी (ऐप)" : "WhatsApp बॉट",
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
    data.draftLang = lang;
    // Aadhaar and PAN photos sent among the pages: deleted with the other ID photos some time after the work is closed.
    if (cards.length) data.idFiles = [...new Set([...(data.idFiles ?? []), ...cards])];
    data.botDraft = { key, deedId, kind: kindHindi, doc: kind.id, lang, seen, status: "AWAITING_OWNER", at: new Date().toISOString(), fill: a.fill, notes: a.notes };
    await this.prisma.draftIntake.update({
      where: { id: row.id },
      data: { data, ...(deedId && !fresh.deedTemplateId ? { deedTemplateId: deedId } : {}) },
    });
    const pay = (await this.pay?.settings(row.organizationId).catch(() => null)) ?? null;
    const text = ownerDraftText(ref, kindHindi, a, fullPhone(row.phone), sendLines(pay, ref, data.draftPay), lang, app);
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
    if (cmd.kind === "again") {
      if (!this.enabled()) return ["AI सेट नहीं है (ANTHROPIC_API_KEY)।"];
      this.start(row.id);
      return [`🔄 अनुरोध ${ref} का ड्राफ्ट शुरू से बना रहा हूँ, 2-3 मिनट में आएगा।`];
    }
    if (!bd?.key) return [`अनुरोध ${ref} का बॉट ड्राफ्ट नहीं बना है। बनवाना हो तो लिखें: ड्राफ्ट ${ref} दोबारा`];
    if (cmd.kind === "cancel") {
      await this.setStatus(row, "CANCELLED");
      return [`ठीक है, अनुरोध ${ref} का ड्राफ्ट ग्राहक को नहीं भेजा जाएगा।`];
    }
    if (cmd.kind === "change") {
      if (!this.enabled()) return ["AI सेट नहीं है (ANTHROPIC_API_KEY)।"];
      this.start(row.id, cmd.change, cmd.lang);
      return [`🔄 अनुरोध ${ref} का ड्राफ्ट ${cmd.lang ? `${cmd.lang === "en" ? "अंग्रेज़ी" : "हिंदी"} में लिख` : "बदल"} रहा हूँ — 2-3 मिनट में नया ड्राफ्ट आएगा।`];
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
      text: `अनुरोध नंबर ${ref} का ड्राफ्ट (${bd.kind}) — केवल जाँच हेतु।\n${DRAFT_ASK_CUSTOMER}${afterText(documentById(bd.doc))}`,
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

  private keysOf(row: any, data: any): string[] {
    return [...new Set([row.documentKey, ...Object.values(data.docs ?? {}), ...(data.extraDocs ?? [])].filter((k): k is string => typeof k === "string"))];
  }

  /** The customer's papers (registry, sanction letter, extra pages) as model blocks, without those in `not`; ID card photos are left out. */
  private async files(row: any, data: any, not: string[] = []): Promise<{ key: string; block: any }[]> {
    const out: { key: string; block: any }[] = [];
    let total = 0;
    for (const key of this.keysOf(row, data).filter((k) => !not.includes(k)).slice(0, MAX_FILES)) {
      const mime = MIME_BY_EXT[key.split(".").pop()?.toLowerCase() ?? ""];
      if (!mime) continue;
      const buf = await readMedia(key).catch(() => null);
      if (!buf || total + buf.length > MAX_BYTES) continue;
      total += buf.length;
      const source = { type: "base64", media_type: mime, data: buf.toString("base64") };
      out.push({ key, block: mime === "application/pdf" ? { type: "document", source } : { type: "image", source } });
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

  private async call(content: any[], lang: DraftLang, kind: DraftKind) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": process.env.ANTHROPIC_API_KEY as string, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: AI_DRAFT_MODEL(),
        max_tokens: 32000,
        stream: true,
        thinking: { type: "adaptive" },
        // A receipt or an application needs less thought than a deed or a reply to a notice: it costs less, too.
        output_config: { effort: kind.group === "deed" || kind.group === "reply" ? "high" : "medium" },
        system: draftSystem(lang),
        messages: [{ role: "user", content }],
      }),
    });
    if (!res.ok || !res.body) throw new Error(`http-${res.status}`);
    return readStream(res.body);
  }
}
