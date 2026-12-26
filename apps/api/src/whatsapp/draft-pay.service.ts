import { Injectable, Logger } from "@nestjs/common";
import { WA_TEMPLATES } from "@sampada/shared";
import { PrismaService } from "../prisma/prisma.service.js";
import { fullPhone } from "./chat-words.js";
import {
  asksHowToPay,
  asksMoney,
  askMoneyText,
  BAD_UPI,
  changedAlert,
  type DraftPay,
  isPayRef,
  NO_PAY,
  notSeenText,
  PAID_THANKS,
  payPage,
  type PayCommand,
  type PayState,
  previewText,
  qrPng,
  type Reached,
  readDraftPay,
  readsPaid,
  SAMPLE_REF,
  saidAlert,
  sampleCaption,
  settingsText,
  upiUrl,
  waitsForMoney,
  withFee,
} from "./draft-pay.js";
import { deleteMedia } from "./wa-media.js";
import { WaOutboxService } from "./wa-outbox.service.js";
import { requestRef } from "./wa-requests.mapper.js";

/** A second "I have paid" within this time does not ring the owner again. */
const SAID_AGAIN_MS = 10 * 60_000;
const SETTINGS_MS = 30_000;

/**
 * Asking a customer for the fee of his draft, and hearing that he has paid. The settings lie beside the office's
 * fee table (WaOfficeFeeConfig, own row), so saving that table on the site never touches them. What was asked lies on
 * the request (data.draftPay). Only the owner's word sends a draft: a screenshot or a number proves nothing by itself.
 * Logs carry request refs and states only.
 */
@Injectable()
export class DraftPayService {
  private readonly log = new Logger("DraftPay");
  private kept: { at: number; org: string; pay: DraftPay } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: WaOutboxService,
  ) {}

  private org(): string {
    return process.env.WA_DEFAULT_ORG_ID ?? "";
  }

  async settings(org = this.org()): Promise<DraftPay> {
    if (!org) return NO_PAY;
    if (this.kept && this.kept.org === org && Date.now() - this.kept.at < SETTINGS_MS) return this.kept.pay;
    const row = await this.prisma.waOfficeFeeConfig.findUnique({ where: { organizationId: `${org}:draft-pay` } });
    const pay = row ? readDraftPay(row.config) : NO_PAY;
    this.kept = { at: Date.now(), org, pay };
    return pay;
  }

  /** For words beside something else: a setting that cannot be read never stops the conversation. */
  private async quietly(): Promise<DraftPay> {
    return this.settings().catch(() => NO_PAY);
  }

  /** Replies that offer a draft say what it costs. */
  async priced(replies: string[]): Promise<string[]> {
    const pay = await this.quietly();
    return asksMoney(pay) ? replies.map((r) => withFee(r, pay)) : replies;
  }

  /** The price now, or null while nothing is asked. */
  async priceNow(): Promise<DraftPay | null> {
    const pay = await this.quietly();
    return asksMoney(pay) ? pay : null;
  }

  /** The open page of one request: its own price, or that it is paid already. */
  async page(given: string): Promise<string> {
    const ref = isPayRef(given) ? given.toUpperCase() : "";
    const pay = await this.quietly();
    if (ref === SAMPLE_REF) return payPage(pay, ref, { status: "ASKED", price: pay.price });
    const org = this.org();
    const rows = ref ? await this.rows({ ...(org ? { organizationId: org } : {}), id: { endsWith: ref.toLowerCase() } }, 2).catch(() => []) : [];
    const row = rows.find((r) => requestRef(r.id) === ref);
    return payPage(pay, ref, row?.data?.draftPay ?? null);
  }

  // ---------------------------------------------------------------- the owner

  /** "UPI ...", "UPI नाम ...", "ड्राफ्ट फीस ...", "खाता: ...": saved, and shown to him as his customers will see it. */
  async set(cmd: PayCommand, phone: string, now = new Date()): Promise<string[]> {
    const org = this.org();
    if (cmd.kind === "badUpi") return [BAD_UPI];
    const before = await this.settings(org);
    const next: DraftPay = { ...before };
    // Another ID may belong to another account: its name has to be written again.
    if (cmd.kind === "upi") Object.assign(next, { upi: cmd.upi, on: true, payee: cmd.upi === before.upi ? before.payee : null });
    if (cmd.kind === "payee") next.payee = cmd.payee;
    if (cmd.kind === "price") Object.assign(next, { price: cmd.price, on: true });
    if (cmd.kind === "on" || cmd.kind === "off") next.on = cmd.kind === "on";
    if (cmd.kind === "bank") next.bank = cmd.bank;
    if (cmd.kind !== "show") {
      if (!org) return ["बॉट का ऑफिस सेट नहीं है (WA_DEFAULT_ORG_ID)।"];
      const pay = readDraftPay(next);
      await this.prisma.waOfficeFeeConfig.upsert({
        where: { organizationId: `${org}:draft-pay` },
        create: { organizationId: `${org}:draft-pay`, config: pay as any },
        update: { config: pay as any },
      });
      this.kept = null;
      this.log.log(`draft fee settings changed: ${cmd.kind}`);
      // Whoever else gets the office's alerts hears of it: this is where customers' money goes.
      for (const to of await this.outbox.ownerNumbers(org)) {
        if (to !== phone) await this.outbox.deliverDirect(to, changedAlert(pay), null).catch(() => undefined);
      }
      if (cmd.kind === "upi") await this.outbox.sendPicture(phone, qrPng(upiUrl(pay, SAMPLE_REF)), "image/png", "upi-qr.png", sampleCaption(pay)).catch(() => false);
    }
    return [settingsText(await this.settings(org), await this.sums(org, now))];
  }

  /** Who still has to pay, and what came in this month. */
  private async sums(org: string, now: Date): Promise<{ waiting: string[]; month: { n: number; rupees: number } }> {
    const ist = new Date(now.getTime() + 5.5 * 3600_000);
    const from = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 5.5 * 3600_000;
    const rows = await this.rows(org ? { organizationId: org } : {}, 300).catch(() => [] as any[]);
    const paid = rows.filter((r) => r.data?.draftPay?.status === "PAID" && Date.parse(r.data.draftPay.at ?? "") >= from);
    return {
      waiting: rows.filter((r) => waitsForMoney(r.data?.draftPay)).map((r) => requestRef(r.id)),
      month: { n: paid.length, rupees: paid.reduce((s, r) => s + (Number(r.data.draftPay.price) || 0), 0) },
    };
  }

  private async rows(where: Record<string, unknown>, take: number): Promise<any[]> {
    return this.prisma.draftIntake.findMany({ where: { status: "SUBMITTED", ...where } as any, orderBy: { updatedAt: "desc" }, take });
  }

  /** The request's payment state, on top of what the row holds now (a draft may have been changed meanwhile). */
  async mark(row: any, state: PayState): Promise<void> {
    const fresh: any = (await this.prisma.draftIntake.findFirst({ where: { id: row.id } })) ?? row;
    const data = { ...(fresh.data ?? {}), draftPay: state };
    row.data = data;
    await this.prisma.draftIntake.update({ where: { id: row.id }, data: { data } });
  }

  // ---------------------------------------------------------------- asking

  /** Asks the customer for the fee of his draft. */
  async ask(row: any, now = new Date()): Promise<{ reached: Reached; price: number }> {
    const pay = await this.settings(row.organizationId);
    const reached = await this.bring(row, pay, true);
    await this.mark(row, { status: "ASKED", price: pay.price, askedAt: now.toISOString(), sentAt: reached === "now" ? now.toISOString() : null });
    this.log.log(`request ${requestRef(row.id)}: asked for the draft fee, reached=${reached}`);
    return { reached, price: pay.price };
  }

  /** The first lines of his own draft; null when it is not in the archive. */
  private async beginning(row: any): Promise<string | null> {
    const id = row.data?.botDraft?.deedId;
    // No signed-in user on WhatsApp: the audited unscoped client, the organization named.
    const d = id ? await this.prisma.$unscoped.deedTemplate.findFirst({ where: { id, organizationId: row.organizationId }, select: { content: true } }).catch(() => null) : null;
    return d?.content ? previewText(d.content) : null;
  }

  /** The start of his draft (the first time), then the QR with all ways to pay. Outside his 24 hours only a notice can go. */
  private async bring(row: any, now: DraftPay, first: boolean): Promise<Reached> {
    const ref = requestRef(row.id);
    const kind = row.data?.botDraft?.kind ?? "ड्राफ्ट";
    // What was asked first stays the price of this draft.
    const pay = { ...now, price: row.data?.draftPay?.price ?? now.price };
    if (!(await this.outbox.inWindow(row.phone))) {
      const says = `आपका ड्राफ्ट तैयार है, शुल्क ₹${pay.price} है। पाने के लिए यहीं कोई भी संदेश भेजें`;
      const n = await this.outbox.send({ organizationId: row.organizationId, draftIntakeId: row.id, kind: "STATUS", to: row.phone, text: `अनुरोध नंबर ${ref}: ${says}`, template: { name: WA_TEMPLATES.status.name, language: WA_TEMPLATES.status.language, params: [ref, says] } });
      return n.status === "SENT" ? "later" : "no";
    }
    const start = first ? await this.beginning(row) : null;
    if (start) await this.outbox.deliverDirect(row.phone, start, null).catch(() => undefined);
    const n = await this.outbox.send({
      organizationId: row.organizationId,
      draftIntakeId: row.id,
      kind: "STATUS",
      to: row.phone,
      text: askMoneyText(pay, ref, kind),
      textAlone: askMoneyText(pay, ref, kind, false),
      picture: { buf: qrPng(upiUrl(pay, ref)), mime: "image/png", fileName: "upi-qr.png" },
    });
    return n.status === "SENT" ? "now" : "no";
  }

  /** This number's drafts that wait for money, the last asked first; the one named in his words before all others. */
  private async waiting(phone: string, text = ""): Promise<any[]> {
    const org = this.org();
    const rows = (await this.rows({ ...(org ? { organizationId: org } : {}), phone }, 20)).filter((r) => r.phone === phone && waitsForMoney(r.data?.draftPay));
    const named = rows.filter((r) => new RegExp(`(?<![A-Za-z0-9])${requestRef(r.id)}(?![A-Za-z0-9])`, "i").test(text));
    return named.length ? named : rows.sort((a, b) => Date.parse(b.data.draftPay.askedAt ?? "0") - Date.parse(a.data.draftPay.askedAt ?? "0"));
  }

  /** He wrote and his 24 hours are open again: what could not go earlier goes now. True when something was sent. */
  async flush(phone: string, now = new Date()): Promise<boolean> {
    if (!asksMoney(await this.quietly())) return false;
    const row = (await this.waiting(phone)).find((r) => r.data.draftPay.status === "ASKED" && !r.data.draftPay.sentAt);
    return !!row && this.again(row, true, now);
  }

  /** The ways to pay once more, because he asked about this draft; false = they could not go. */
  once(row: any, now = new Date()): Promise<boolean> {
    return this.again(row, false, now);
  }

  private async again(row: any, first: boolean, now: Date): Promise<boolean> {
    if ((await this.bring(row, await this.settings(row.organizationId), first)) !== "now") return false;
    await this.mark(row, { ...row.data.draftPay, sentAt: now.toISOString() });
    return true;
  }

  // ---------------------------------------------------------------- what the customer says

  /**
   * "पैसे भेज दिए", a UTR number, "QR फिर भेजो": only from somebody who is asked for money right now; null = not about
   * it. `busy`: another request is being filled in, so a bare "कर दिया" belongs to that one.
   */
  async customerText(phone: string, text: string, busy: boolean, now = new Date()): Promise<string[] | null> {
    const paid = readsPaid(text, now, !busy);
    if (!paid && !asksHowToPay(text)) return null;
    const row = (await this.waiting(phone, text))[0];
    if (!row) return null;
    if (!paid) return (await this.again(row, false, now)) ? [] : null;
    await this.said(row, paid.utr, null, now);
    return [PAID_THANKS];
  }

  /** A photo or PDF from somebody who is asked for money: most likely the payment's screenshot. The owner looks at it. */
  async customerFile(phone: string, file: { buf: Buffer; mime: string; key: string }, caption: string, now = new Date()): Promise<string[] | null> {
    const row = (await this.waiting(phone, caption))[0];
    if (!row) return null;
    await this.said(row, readsPaid(caption, now)?.utr ?? null, file, now);
    return [PAID_THANKS];
  }

  private async said(row: any, utr: string | null, file: { buf: Buffer; mime: string; key: string } | null, now: Date): Promise<void> {
    const ref = requestRef(row.id);
    const s: PayState = row.data.draftPay;
    const again = s.status === "SAID" && !file && (!utr || utr === s.utr) && now.getTime() - Date.parse(s.saidAt ?? "0") < SAID_AGAIN_MS;
    await this.mark(row, { ...s, status: "SAID", saidAt: now.toISOString(), utr: utr ?? s.utr ?? null });
    this.log.log(`request ${ref}: customer says paid (${file ? "picture" : utr ? "number" : "words"})`);
    if (again) return;
    const text = saidAlert(ref, s.price, fullPhone(row.phone), utr ?? s.utr ?? null, !!file);
    const doc = file ? { key: file.key, fileName: `payment-${ref}.${file.mime === "application/pdf" ? "pdf" : "jpg"}`, mime: file.mime } : null;
    let kept = false; // what could not be shown to him now stays with the message, for "फिर भेजें" on the site
    for (const to of await this.outbox.ownerNumbers(row.organizationId)) {
      // A photo he sees at once; as a file only when it could not go that way.
      if (file && file.mime.startsWith("image/") && (await this.outbox.sendPicture(to, file.buf, file.mime, doc!.fileName, text).catch(() => false))) continue;
      kept = kept || !!doc;
      await this.outbox
        .send({ organizationId: row.organizationId, draftIntakeId: row.id, kind: "ALERT", to, text, ...(doc ? { document: doc } : {}) })
        .catch(() => this.log.warn(`request ${ref}: the owner was not told of a payment`));
    }
    if (file && !kept) await deleteMedia(file.key).catch(() => this.log.warn("payment picture not deleted"));
  }

  /** The owner did not see the money: the customer is asked for its number. */
  async notSeen(row: any): Promise<boolean> {
    const s: PayState = row.data.draftPay;
    const n = await this.outbox.send({ organizationId: row.organizationId, draftIntakeId: row.id, kind: "STATUS", to: row.phone, text: notSeenText(requestRef(row.id), s.price), template: { name: WA_TEMPLATES.status.name, language: WA_TEMPLATES.status.language, params: [requestRef(row.id), `₹${s.price} का भुगतान अभी नहीं दिखा, कृपया UTR नंबर या स्क्रीनशॉट भेजें`] } });
    await this.mark(row, { ...s, status: "ASKED", sentAt: s.sentAt ?? new Date().toISOString() });
    return n.status === "SENT";
  }
}
