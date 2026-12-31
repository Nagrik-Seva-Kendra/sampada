import { SpeechService } from "../tasks/speech.service.js";
import { deleteMedia } from "./wa-media.js";
import { MENU_NUDGE } from "./chat-words.js";
import { Injectable, Logger, Optional } from "@nestjs/common";
import { mkdir, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { PrismaService } from "../prisma/prisma.service.js";
import { r2Configured, r2Put } from "../guideline/r2.js";
import { DraftIntakeService, type IncomingFile } from "./draft-intake.service.js";
import { Debouncer, type DebouncedBatch } from "./debouncer.js";
import { asksDraftPrice, feeLine, readsPaid } from "./draft-pay.js";
import { DraftPayService } from "./draft-pay.service.js";
import { DraftReviewService } from "./draft-review.service.js";
import { readAppMessage } from "./app-link.js";
import { munshiRefIn } from "./munshi-order.js";
import { AppWorkService } from "./app-work.service.js";
import { ChatLogService } from "./chat-log.service.js";
import { ChatReplyService } from "./chat-reply.service.js";
import { MunshiOrderService } from "./munshi-order.service.js";
import { FrontDoorService, GO_ON, LOOKING } from "./front-door.service.js";
import { pinText } from "./geo-tag.js";
import { looksLikeQuestion } from "./customer-faq.js";
import { costAsked, docCostAsked } from "./cost-docs.js";
import { ordersNext } from "./document-words.js";
import { asksInTalk } from "./draft-talk.js";
import { isGreeting } from "./wa-smart.js";
import { forCalculator } from "./rule-or-ask.js";
import { OWNER_DRAFT_HELP, OwnerAssistantService } from "./owner-assistant.service.js";
import { StaffModeService } from "./staff-mode.service.js";
import { ColonyService } from "../colony/colony.service.js";
import { WaOutboxService } from "./wa-outbox.service.js";
import { choicesOf, interactivePayload, tappedText } from "./wa-choices.js";
import { answerAllFor, asksWho, lawAsk, type Tongue } from "./law-answer.js";
import { TongueService } from "./tongue.service.js";
import {
  checkSignature,
  fromOurAccount,
  graphBase as graph,
  graphErrorSummary,
  isUniqueViolation,
  maskPhone,
  metaErrorOf,
  recordOutbound,
  type SignatureResult,
} from "./webhook-diagnostics.js";

/** A voice note that could not be understood: never "please type" -- many customers cannot. */
/** "सब भेज दिया", "डीड बना दो", "हो गया": the sender is done sending pages. */
const FINISH_WORDS = /(डीड|डिड|deed|did)\s*(बना|bana|banao|बनाओ|बनादो)|बना\s*दो|bana\s*do|banado|सब\s*भेज|sab\s*bhej|भेज\s*दिया|bhej\s*diya|bhej\s*diye|^(हो\s*गया|ho\s*gaya|done|बस|bas)[\s!.।]*$/i;

export const VOICE_NOT_HEARD = "🎙️ आपकी आवाज़ साफ़ समझ नहीं आई। कृपया दोबारा धीरे बोलकर भेजें, या 4 लिखें — हमारा स्टाफ आपसे बात करेगा। कार्यालय फ़ोन: 78984 75648";

/** Words of somebody who corrects a draft. */
const CORRECTS = /गलत|ग़लत|सुधार|बदल|ठीक\s*कर|नाम|जोड़|हटा|लिख|(?<![a-z])(?:galat|galt|wrong|sudhar[a-z]*|badal[a-z]*|(?:theek|thik)\s*kar[a-z]*|naam|name|spelling|jod[a-z]*|hata[a-z]*|likh[a-z]*|correct[a-z]*|change)(?![a-z])/i;

@Injectable()
export class WhatsappService {
  private readonly log = new Logger(WhatsappService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly intake: DraftIntakeService,
    private readonly outbox: WaOutboxService,
    private readonly drafts: DraftReviewService,
    private readonly front: FrontDoorService,
    private readonly owner: OwnerAssistantService,
    private readonly staffMode: StaffModeService,
    @Optional() private readonly colony?: ColonyService,
    @Optional() private readonly speech?: SpeechService,
    @Optional() private readonly tongues?: TongueService,
    @Optional() private readonly pay?: DraftPayService,
    @Optional() private readonly orders?: MunshiOrderService,
    @Optional() private readonly work?: AppWorkService,
    @Optional() private readonly chats?: ChatLogService,
    @Optional() private readonly replies?: ChatReplyService,
  ) {
    // An answer that has to be looked up takes some seconds: he is told at once.
    this.front.looking = async (phone) => this.send(phone, [LOOKING], this.tongueFor(phone));
  }

  /** Texts from one number within WA_DEBOUNCE_MS (default 10 s) are handled together. */
  private debounceMs(): number {
    const n = Number(process.env.WA_DEBOUNCE_MS ?? 10_000);
    return Number.isFinite(n) ? n : 10_000;
  }
  private readonly debouncer = new Debouncer(() => this.debounceMs());

  private async handleTextsSafely(from: string, batch: DebouncedBatch): Promise<void> {
    try {
      await this.handleTexts(from, batch);
    } catch (e: any) {
      this.log.error(`text batch from ${maskPhone(from)} failed: ${e?.message}`);
      await this.sendText(from, "क्षमा करें, तकनीकी समस्या आई। हमारा स्टाफ आपसे संपर्क करेगा।");
    }
  }

  // ---------- security ----------
  verifySignature(rawBody: Buffer | undefined, header: string | undefined): SignatureResult {
    return checkSignature(process.env.WA_APP_SECRET, rawBody, header);
  }

  // ---------- incoming ----------
  /** Per-number queue (this process): the next message of a number starts after the previous one is answered. */
  private readonly lanes = new Map<string, Promise<void>>();
  private inLane(key: string, fn: () => Promise<void>): Promise<void> {
    const run = (this.lanes.get(key) ?? Promise.resolve()).then(fn);
    const tail = run.catch(() => undefined);
    this.lanes.set(key, tail);
    void tail.then(() => {
      if (this.lanes.get(key) === tail) this.lanes.delete(key);
    });
    return run;
  }

  async handlePayload(body: any): Promise<void> {
    if (body?.object !== "whatsapp_business_account") return;
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        const contact = value?.contacts?.[0];
        for (const st of value?.statuses ?? []) await this.onStatus(st);
        for (const msg of value?.messages ?? []) {
          // One number's messages run one after another, each to its own reply: Meta sends every
          // message as its own webhook, and without this a quick "रद्द" + "Hello" both read the
          // old "ठीक?" state and the replies come out shifted by one.
          await this.inLane(String(msg.from ?? ""), async () => {
            if (!(await this.firstTime(msg.id))) return; // Meta retries → ignore duplicates
            await this.chats?.heard(msg, String(msg.from ?? ""), contact?.profile?.name ?? "");
            try {
              await this.handleMessage(msg, msg.from, contact?.profile?.name ?? "");
            } catch (e: any) {
              this.log.error(`message ${msg.id} failed: ${e?.message}`);
              await this.sendText(msg.from, "क्षमा करें, तकनीकी समस्या आई। हमारा स्टाफ आपसे संपर्क करेगा।");
            }
          });
        }
      }
    }
  }

  /**
   * Records the WhatsApp message id; false only if it was already processed
   * (unique violation). Any other DB error is logged and the message is still
   * handled -- a customer getting a rare duplicate reply beats silently
   * dropping every message while the table is missing or the DB is down.
   */
  async firstTime(waMessageId: string): Promise<boolean> {
    try {
      await this.prisma.waInboundMessage.create({ data: { waMessageId } });
      return true;
    } catch (e: any) {
      if (isUniqueViolation(e)) {
        this.log.log(`message ${waMessageId} already processed, skipping duplicate delivery`);
        return false;
      }
      this.log.error(`idempotency check failed for ${waMessageId} (${e?.code ?? e?.name ?? "error"}); processing anyway`);
      return true;
    }
  }

  private async handleMessage(msg: any, from: string, name: string): Promise<void> {
    // Somebody of the office is writing to him from the page "WhatsApp chats": the bot does not (whileOfficeWrites).
    const quiet = await this.officeWrites(from);
    if (!quiet) await this.markRead(msg.id, msg.type === "text" || msg.type === "audio" || msg.type === "interactive");
    // A tapped option is the number the customer would have typed: every flow reads it as text.
    const tapped = msg.type === "interactive" ? tappedText(msg.interactive) : null;
    if (tapped) msg = { ...msg, type: "text", text: { body: tapped } };
    // Opens the 24h window in which the office may send free-form text (status updates ...).
    await this.outbox.touchContact(from).catch((e) => this.log.warn(`window update failed: ${e?.code ?? e?.name ?? "error"}`));
    // Customers of the calculator app: the owner lets a service provider in, a provider says "मैं करूँगा" (app-work.service.ts).
    const work = this.work ? await this.appWork(msg, from) : null;
    if (work) {
      await this.send(from, work);
      this.log.log(`message ${msg.id} from ${maskPhone(from)} type=${msg.type} route=app-work`);
      return;
    }
    // The owner's numbers: a to-do assistant, unless testing the customer flow ("ग्राहक मोड").
    if (this.owner.isOwner(from)) {
      const body = msg.type === "text" ? String(msg.text?.body ?? "") : "";
      // Leave decisions: the मंज़ूर / नामंज़ूर buttons or "मंज़ूर 5".
      const buttonId = msg.type === "interactive" ? String(msg.interactive?.button_reply?.id ?? "") : "";
      const decision = buttonId ? await this.staffMode.ownerButton(from, buttonId) : body ? await this.staffMode.ownerText(from, body) : null;
      if (decision) {
        await this.send(from, decision);
        this.log.log(`message ${msg.id} from owner route=leave-decision`);
        return;
      }
      const who = body ? await this.chats?.ownerText(body) : null;
      if (who) {
        await this.send(from, who);
        this.log.log(`message ${msg.id} from owner route=who-wrote`);
        return;
      }
      let testing = await this.owner.inCustomerTest(from);
      // The app's WhatsApp button pressed on the owner's own phone: he is trying it as a customer.
      if (!testing && (readAppMessage(body) || munshiRefIn(body))) {
        await this.send(from, await this.owner.handle(from, { type: "text", text: "ग्राहक मोड" }));
        testing = true;
      }
      const companyMode = !!this.colony?.inOwnerCompanyMode(from);
      if ((testing || companyMode) && /^(ओनर|owner|मालिक|malik)\s*(मोड|mode)$/i.test(body.trim())) {
        this.colony?.endOwnerCompanyMode(from);
        await this.send(from, await this.owner.endCustomerTest(from));
        return;
      }
      // "कंपनी मोड" -- only when the owner says it (never by itself): the owner sends a colony sale paper the
      // way the company would. Papers make deeds only from here and from the projects' company numbers.
      if (this.colony && /^(कंपनी|कम्पनी|company|kampani|kmpni)\s*(मोड|mode|मॉड)$/i.test(body.trim())) {
        await this.send(from, this.colony.startOwnerCompanyMode(from));
        this.log.log(`message ${msg.id} from owner route=company-mode-on`);
        return;
      }
      if (companyMode && this.colony) {
        if (msg.type === "document" || msg.type === "image") {
          await this.queuePaper(from, msg);
          return;
        }
        if (msg.type === "text") {
          // In कंपनी मोड a text is never a task: "डीड बना दो" reads / finishes the paper, else the company help.
          const replies = (await this.companyText(from, body)) ?? ['🏢 कंपनी मोड चालू है। बिक्री का कागज़ (फ़ोटो / PDF) भेजें, या "ओनर मोड" लिखें।'];
          await this.send(from, replies);
          this.log.log(`message ${msg.id} from owner route=company replies=${replies.length}`);
          return;
        }
      }
      // A PDF / photo from the owner belongs to a task, never to the customer draft flow.
      if (!testing && (msg.type === "document" || msg.type === "image")) {
        const media = msg[msg.type]; // { id, mime_type, filename?, caption? }
        const file = await this.downloadMedia(media.id, media.filename);
        const replies = await this.owner.handleFile(from, { ...file, fileName: media.filename ?? null }, String(media.caption ?? ""));
        await this.send(from, replies);
        this.log.log(`message ${msg.id} from owner type=${msg.type} route=owner-file replies=${replies.length}`);
        return;
      }
      if (!testing && (msg.type === "text" || msg.type === "audio")) {
        const audio = msg.type === "audio" ? await this.downloadMedia(msg.audio.id) : undefined;
        // What he asks himself gets the answer his customers get, never a new task.
        let asked = false;
        const ask = async (q: string) => {
          const said = await this.ownerAsks(from, q);
          if (said) asked = true;
          return said;
        };
        const replies = await this.owner.handle(from, { type: msg.type, text: body, audio }, new Date(), answerAllFor(from) ? { ask, lastTalk: () => this.ownersLast(from), counting: await this.ownerCounts(from) } : undefined);
        await this.send(from, replies, asked ? this.tongueFor(from) : "hi");
        this.log.log(`message ${msg.id} from owner type=${msg.type} route=${asked ? "owner-asks" : "owner"} replies=${replies.length}`);
        return;
      }
    }
    // Staff numbers (Team page mobile) never reach the customer flow: attendance, leave, "हो गया".
    const staffReply = await this.staffMode.handle(from, {
      type: msg.type,
      text: msg.type === "text" ? String(msg.text?.body ?? "") : undefined,
      location: msg.type === "location" ? msg.location : undefined,
    });
    if (staffReply) {
      await this.send(from, staffReply);
      this.log.log(`message ${msg.id} from staff ${maskPhone(from)} type=${msg.type} route=staff replies=${staffReply.length}`);
      return;
    }
    // A colony company's sale paper (photo / PDF): read it, enter the sale, make the deed.
    if ((msg.type === "document" || msg.type === "image") && this.colony && (await this.colony.isCompanyNumber(from))) {
      await this.queuePaper(from, msg);
      return;
    }
    // A colony project's company people (company mode): plot status, counts, sale drafts.
    if (msg.type === "text" && this.colony) {
      const company = await this.companyText(from, String(msg.text?.body ?? ""));
      if (company) {
        await this.send(from, company);
        this.log.log(`message ${msg.id} from ${maskPhone(from)} route=company replies=${company.length}`);
        return;
      }
    }
    if (quiet) {
      await this.whileOfficeWrites(msg, from, name);
      return;
    }
    if (!(await this.front.allowInbound(from))) {
      this.log.log(`message ${msg.id} from ${maskPhone(from)} type=${msg.type} route=blocked`);
      return;
    }
    const ctx = { phone: from, name };

    // Call buttons (menu 5): "मैं अभी कॉल करूँगा" / "मुझे कॉल बैक करें".
    if (msg.type === "interactive") {
      const id = String(msg.interactive?.button_reply?.id ?? "");
      const replies = id ? await this.front.callButton(from, id) : null;
      if (replies) {
        await this.send(from, replies);
        this.log.log(`message ${msg.id} from ${maskPhone(from)} type=interactive route=call replies=${replies.length}`);
        return;
      }
    }

    // Where the property of a geo tag is, sent as a pin: as words with its link (geo-tag.ts).
    const pin = msg.type === "location" && (await this.front.openMode(from).catch(() => null)) === "geotag" ? pinText(msg.location) : null;
    if (pin) {
      const done = this.debouncer.push(from, pin, name, (b) => this.handleTextsSafely(from, b));
      if (this.debounceMs() <= 0) await done;
      else done.catch(() => undefined);
      this.log.log(`message ${msg.id} from ${maskPhone(from)} type=location route=geotag`);
      return;
    }

    switch (msg.type) {
      case "text": {
        // Several quick texts → one batch, one answer. Not awaited (except with no window),
        // so the next message of the same webhook delivery joins this batch.
        const done = this.debouncer.push(from, msg.text?.body ?? "", name, (b) => this.handleTextsSafely(from, b));
        if (this.debounceMs() <= 0) await done;
        else done.catch(() => undefined);
        return;
      }
      case "document":
      case "image": {
        await this.debouncer.flushNow(from); // texts sent just before the file come first
        const media = msg[msg.type]; // { id, mime_type, filename?, caption? }
        const file = await this.downloadMedia(media.id, media.filename);
        const busy = await this.intake.hasActive(from);
        const viaCost = busy ? null : await this.front.handleDocument(from, file);
        // Asked for his draft's fee, or for the geo tag's, and nothing else open: the picture is most likely the payment's screenshot.
        const says = String(media.caption ?? "");
        const viaPay =
          viaCost || (busy && !readsPaid(says, new Date())) ? null : ((await this.front.geoPhoto(from, file, says)) ?? (await this.pay?.customerFile(from, file, says)) ?? null);
        let replies = viaCost ? viaCost.replies : (viaPay ?? (await this.intake.handleDocument(ctx, file, says)));
        if (!viaCost && !viaPay) await this.linkTask(from);
        if (this.pay) replies = await this.pay.priced(replies);
        await this.send(from, replies, this.tongueFor(from));
        await this.afterReply(from);
        this.log.log(`message ${msg.id} from ${maskPhone(from)} type=${msg.type} route=${viaCost ? "cost" : viaPay ? "draft-pay" : "flow"} replies=${replies.length}`);
        return;
      }
      case "audio": {
        // A customer who cannot type speaks: the voice note becomes text and goes the same way as typed text.
        const heard = await this.customerVoice(msg.audio?.id).catch(() => null);
        if (heard) {
          await this.chats?.spoken(msg.id, from, heard);
          const done = this.debouncer.push(from, heard, name, (b) => this.handleTextsSafely(from, b));
          if (this.debounceMs() <= 0) await done;
          else done.catch(() => undefined);
          this.log.log(`message ${msg.id} from ${maskPhone(from)} type=audio route=voice-as-text`);
          return;
        }
        await this.send(from, await this.front.withoutRepeats(from, [VOICE_NOT_HEARD]));
        this.log.log(`message ${msg.id} from ${maskPhone(from)} type=audio route=voice-not-heard`);
        return;
      }
      default: {
        // "unsupported": WhatsApp did not pass the message on (e.g. an HD / view-once photo).
        const ask = msg.type === "unsupported" ? "यह संदेश खुल नहीं पाया। फ़ोटो सामान्य (HD नहीं) भेजें, या PDF भेजें।" : "कृपया टेक्स्ट संदेश, फ़ोटो या PDF भेजें।";
        const replies = await this.front.withoutRepeats(from, [ask]);
        await this.send(from, replies);
        this.log.log(`message ${msg.id} from ${maskPhone(from)} type=${msg.type} route=unsupported replies=${replies.length}${replies.length ? "" : " silent=repeat-suppressed"}`);
      }
    }
  }

  /** The office talks with this customer itself just now (chat-reply.service.ts). */
  private async officeWrites(from: string): Promise<boolean> {
    return !!(await this.replies?.quietTill(from).catch(() => null));
  }

  /**
   * The bot says nothing, the owner is told that he has written. What the customer was asked for is not lost: the picture of
   * a payment is taken note of, and papers go into the request that is open, without an answer.
   */
  private async whileOfficeWrites(msg: any, from: string, name: string): Promise<void> {
    void this.replies?.wroteBack(from).catch((e) => this.log.warn(`owner not told: ${e?.code ?? e?.name ?? "error"}`));
    let kept = "";
    if (msg.type === "document" || msg.type === "image") {
      const media = msg[msg.type]; // { id, mime_type, filename?, caption? }
      const says = String(media.caption ?? "");
      const busy = await this.intake.hasActive(from);
      const file = await this.downloadMedia(media.id, media.filename);
      const paid = busy && !readsPaid(says, new Date()) ? null : ((await this.front.geoPhoto(from, file, says)) ?? (await this.pay?.customerFile(from, file, says)) ?? null);
      if (paid) await this.send(from, paid, this.tongueFor(from));
      else if (busy) {
        await this.intake.handleDocument({ phone: from, name }, file, says);
        await this.linkTask(from);
      } else await deleteMedia(file.key).catch(() => this.log.warn("picture not deleted"));
      kept = paid ? " kept=payment" : busy ? " kept=request" : "";
    }
    this.log.log(`message ${msg.id} from ${maskPhone(from)} type=${msg.type} route=office-writes${kept}`);
  }

  /** A button of app-work (also under a template: type "button"), a provider's or the owner's words about it. null = not that. */
  private async appWork(msg: any, from: string): Promise<string[] | null> {
    const id = msg.type === "interactive" ? msg.interactive?.button_reply?.id : msg.type === "button" ? msg.button?.payload : null;
    if (id) return this.work!.button(from, String(id));
    const text = msg.type === "text" ? String(msg.text?.body ?? "") : "";
    if (!text || text.length > 60) return null;
    return (this.owner.isOwner(from) ? await this.work!.ownerText(text) : null) ?? (await this.work!.providerText(from, text));
  }

  // ---------- the owner's own questions ----------
  /** One of the calculator's questions is open with the owner: his next words may be its answer. */
  private async ownerCounts(from: string): Promise<boolean> {
    return ["guide", "cost", "loan", "done"].includes((await this.front.openMode(from).catch(() => null)) ?? "");
  }

  /** What the owner asked last, however it was answered; text null = the calculator's, whose sums are not taught. */
  private readonly ownerAsked = new Map<string, { text: string | null; at: number }>();
  /** The question that his "सही जवाब: ..." belongs to: the last one, within two hours. */
  private ownersLast(from: string): { asked: string } | null {
    const own = this.ownerAsked.get(from);
    const talk = this.front.lastTalk(from);
    if (!own || (talk && talk.at > own.at)) return talk;
    return own.text && Date.now() - own.at < 2 * 60 * 60 * 1000 ? { asked: own.text } : null;
  }

  /** The owner asks: the calculator for a cost or a rate, else the same assistant as for a customer. null = not a question for them. */
  private async ownerAsks(from: string, text: string): Promise<string[] | null> {
    this.tongues?.hear(from, text);
    const said = this.tongues ? await this.tongues.read(this.tongues.of(from), text) : text;
    const mode = await this.front.openMode(from).catch(() => null);
    const open = mode === "guide" || mode === "cost" || mode === "loan";
    const cost = !lawAsk(said) && forCalculator(said);
    // "1" / "हाँ" under an estimate starts a customer's draft; the owner's papers go to his tasks.
    if (mode === "done" && /^\s*(?:1|हाँ|हां|haan|han|yes)\s*[.।!]*\s*$/i.test(said)) return [OWNER_DRAFT_HELP];
    if (cost || mode === "done" || (open && !asksWho(said) && !lawAsk(said) && !looksLikeQuestion(said))) {
      const r = await this.front.calculate(from, said, cost);
      if (r) {
        this.ownerAsked.set(from, { text: null, at: Date.now() });
        return r.replies;
      }
    }
    this.ownerAsked.set(from, { text: said.slice(0, 500), at: Date.now() });
    const a = await this.front.answerAll(from, said, new Date(), { owner: true, aside: open });
    if (!a) return null;
    return open && (a.route === "law" || a.route === "learned" || a.route === "who") ? [...a.replies, GO_ON] : a.replies;
  }

  // ---------- colony sale papers ----------
  /** Pages of a sale paper sent one after another (details, payment, map) are read together. */
  private readonly papers = new Map<string, { files: IncomingFile[]; caption: string; timer?: NodeJS.Timeout }>();
  private paperWaitMs(): number {
    const n = Number(process.env.WA_PAPER_WAIT_MS ?? 15_000);
    return Number.isFinite(n) && n >= 0 ? n : 15_000;
  }

  /**
   * A company number's (or the owner's in कंपनी मोड) text: "सब भेज दिया" / "डीड बना दो" reads the
   * waiting photos now, or finishes the last paper's sale; another text sent with photos is read with
   * them ("Surya 95, कुल 40 लाख"), one sent after them completes their sale; anything else is company
   * mode (plot, status).
   */
  private async companyText(from: string, body: string): Promise<string[] | null> {
    if (!this.colony) return null;
    const waiting = this.papers.get(from);
    if (FINISH_WORDS.test(body.trim())) {
      if (waiting?.files.length) {
        clearTimeout(waiting.timer);
        await this.readPaper(from);
        return [];
      }
      const r = await this.colony.companyFinish(from);
      if (r) return this.companySaid(r);
    } else if (waiting?.files.length) {
      waiting.caption = `${waiting.caption}\n${body}`.trim().slice(0, 2000);
      this.readPaperSoon(from, waiting);
      return [];
    }
    const note = await this.colony.companyNote(from, body);
    return note ? this.companySaid(note) : this.colony.handleCompany(from, body);
  }

  /** The replies of a company sale; the owner hears of a deed made. */
  private async companySaid(r: { replies: string[]; ownerAlert: string | null }): Promise<string[]> {
    if (r.ownerAlert) await this.outbox.alertOwners(r.ownerAlert).catch(() => undefined);
    return r.replies;
  }

  /** Reads the waiting photos once nothing more has come for a moment. */
  private readPaperSoon(from: string, cur: { timer?: NodeJS.Timeout }): void {
    clearTimeout(cur.timer);
    cur.timer = setTimeout(() => void this.readPaper(from).catch((e) => this.log.error(`company paper reply failed: ${e?.name ?? "error"}`)), this.paperWaitMs());
    cur.timer.unref?.();
  }

  private async queuePaper(from: string, msg: any): Promise<void> {
    const media = msg[msg.type]; // { id, mime_type, filename?, caption? }
    const file = await this.downloadMedia(media.id, media.filename);
    const wait = this.paperWaitMs();
    const cur = this.papers.get(from) ?? { files: [], caption: "" };
    cur.files.push(file);
    if (media.caption) cur.caption = `${cur.caption}\n${String(media.caption)}`.trim().slice(0, 2000);
    this.papers.set(from, cur);
    this.log.log(`message ${msg.id} from ${maskPhone(from)} type=${msg.type} route=company-paper page=${cur.files.length}`);
    if (wait <= 0) return this.readPaper(from);
    if (cur.files.length === 1) await this.send(from, ["📄 कागज़ मिला — पढ़ रहा हूँ। बाकी फ़ोटो (आधार का पीछे वाला भाग, भुगतान) अभी भेज दें और प्लाट नंबर लिख दें।"]);
    this.readPaperSoon(from, cur);
  }

  private async readPaper(from: string): Promise<void> {
    const cur = this.papers.get(from);
    this.papers.delete(from);
    if (!cur?.files.length || !this.colony) return;
    try {
      const r = await this.colony.handleCompanyFile(from, cur.files.map((f) => ({ buf: f.buf, mime: f.mime })), cur.caption);
      if (r) {
        await this.send(from, await this.companySaid(r));
        this.log.log(`company paper from ${maskPhone(from)} pages=${cur.files.length} replies=${r.replies.length}`);
      }
    } catch (e: any) {
      // Never silent: the sender would think the sale is in.
      this.log.error(`company paper failed: ${e?.name ?? "error"}`);
      await this.send(from, ["⚠️ फ़ोटो पढ़ी तो गई पर बिक्री दर्ज नहीं हो सकी। थोड़ी देर बाद दोबारा भेजें, या ऑफिस वेब पर भरें।"]);
    } finally {
      // The paper carries Aadhaar / PAN: what was needed is in the sale (encrypted); the files are not kept.
      for (const f of cur.files) await deleteMedia(f.key).catch(() => this.log.warn("company paper not deleted"));
    }
  }

  /** One debounced batch of texts from a number: draft review → draft flow → front door (menu ...). */
  async handleTexts(from: string, batch: DebouncedBatch): Promise<void> {
    if (await this.officeWrites(from)) return this.log.log(`text batch from ${maskPhone(from)} messages=${batch.texts.length} route=office-writes`);
    let text = batch.texts.map((t) => t.trim()).filter(Boolean).join("\n");
    const ctx = { phone: from, name: batch.name };
    const every = answerAllFor(from);
    // The number of a draft that munshi ji has written in the app: an order, whatever else is open with him.
    const ordered = this.orders ? munshiRefIn(text) : null;
    if (ordered && !(await this.front.isBlocked(from))) {
      if (every) this.tongues?.hear(from, text);
      const replies = await this.orders!.take(ctx, ordered);
      await this.send(from, replies, this.tongueFor(from));
      await this.linkTask(from);
      await this.afterReply(from);
      this.log.log(`text batch from ${maskPhone(from)} messages=${batch.texts.length} route=munshi-order replies=${replies.length}`);
      return;
    }
    // A pin on the map (pinText) is in nobody's language.
    if (every && this.tongues && !text.startsWith("📍")) text = await this.tongues.read(this.tongues.hear(from, text), text);
    let route: string;
    let replies: string[];
    let silent = "no-reply"; // why nothing was sent, for the log
    let money: { route: string; replies: string[] } | null = null;
    if (await this.front.isBlocked(from)) {
      // Blocked while these texts were waiting (spam burst): stay silent.
      route = "blocked";
      replies = [];
    } else if (await this.front.checkAbuse(from, text)) {
      route = "abuse";
      replies = [];
    } else if ((money = await this.draftMoney(from, text))) {
      route = money.route;
      replies = money.replies;
    } else {
      // A question in the middle of a draft request or its checking is a question, not the answer that was asked.
      const aside = every && /[?？]|क्या|कितन|कैसे|(?<![a-z])(?:kya|kitn[a-z]*|kaise|kese|what|how|can|is|do)(?![a-z])/i.test(text) ? lawAsk(text) : null;
      const asks = aside === "strong" || (aside === "soft" && /[?？]/.test(text)) || (every && (asksWho(text) || (/[?？]/.test(text) && !/\d/.test(text) && looksLikeQuestion(text) && !costAsked(text))));
      // While a draft is being checked, words of a correction ("naam galat hai, theek kar doge?") are the correction.
      // While a paper is being talked over, "is notice me dhara 27 likhi hai" is a detail of it; only a plain question is one.
      const active = await this.intake.hasActive(from);
      const paper = active ? ((await this.intake.talkOf?.(from)) ?? null) : null;
      const waits = asks && (active ? !paper || asksInTalk(text) : ((aside === "strong" || !CORRECTS.test(text)) && (await this.drafts.awaiting?.(from))));
      const answered = waits ? await this.front.answerAll(from, text, new Date(), { aside: true }) : null;
      // A finished draft waits for his "सही" or his corrections. What belongs to a newer talk is neither, nor is a hello,
      // the cost of a deed or the order for another paper.
      const waiting = answered ? null : ((await this.drafts.waiting?.(from)) ?? null);
      const elsewhere = !!waiting && (isGreeting(text) || !!docCostAsked(text) || ordersNext(text, waiting.doc) || Math.max(await this.intake.touchedAt(from), await this.front.talkAt(from)) > waiting.at);
      const review = answered || elsewhere ? null : await this.drafts.handleReply(from, text);
      if (answered) {
        route = answered.route;
        replies = answered.route === "law" || answered.route === "learned" || answered.route === "who" ? [...answered.replies, GO_ON] : answered.replies;
      } else if (review) {
        route = "draft-review";
        replies = review;
      } else if (active) {
        await this.front.clearGibberish(from);
        route = "flow";
        // "kharcha kitna lagega?" while a paper is being talked over is no detail of it.
        replies = paper && costAsked(text) && asksInTalk(text) ? [await this.front.costInTalk(from, paper, text), GO_ON] : ((await this.front.appWhileBusy(from, text)) ?? (await this.intake.handleText(ctx, text)) ?? []);
      } else {
        const r = await this.front.handle(from, text, () => this.intake.handleText(ctx, text), new Date(), async (talk, note) => {
          const said = await this.intake.submitTalk(ctx, talk, note);
          await this.linkTask(from);
          return said;
        });
        route = r.route;
        // Generic answers are never repeated within 10 minutes; answers to the customer's own question always go.
        replies = r.force ? r.replies : await this.front.withoutRepeats(from, r.replies);
        if (r.replies.length && !replies.length) {
          silent = "repeat-suppressed";
          // The menu again within 10 minutes: one short nudge instead of silence.
          if (r.route === "menu" || r.route === "greeting" || r.route === "gibberish") replies = await this.front.withoutRepeats(from, [MENU_NUDGE]);
        }
      }
    }
    if (this.pay) replies = await this.pay.priced(replies);
    // The office has written while the answer was being looked up: his is enough.
    if (replies.length && (await this.officeWrites(from))) {
      replies = [];
      silent = "office-writes";
    }
    await this.send(from, replies, this.tongueFor(from));
    if (route !== "abuse" && route !== "blocked") await this.afterReply(from);
    this.log.log(`text batch from ${maskPhone(from)} messages=${batch.texts.length} route=${route} replies=${replies.length}${replies.length ? "" : ` silent=${silent}`}`);
  }

  /**
   * The fee of a draft: "पैसे भेज दिए" or "QR फिर भेजो" from somebody who is asked for it, and what a draft costs from
   * anybody. null = not about that, or no fee is set.
   */
  private async draftMoney(from: string, text: string): Promise<{ route: string; replies: string[] } | null> {
    if (!this.pay) return null;
    const busy = await this.intake.hasActive(from);
    const said = await this.pay.customerText(from, text, busy);
    if (said) return { route: "draft-pay", replies: said };
    const price = asksDraftPrice(text) ? await this.pay.priceNow() : null;
    const open = busy || (await this.front.openMode(from).catch(() => null)) === "draft";
    return price && { route: "draft-price", replies: open ? [feeLine(price), GO_ON] : [`${feeLine(price)}\nड्राफ्ट बनवाना हो तो "1" लिखें।`] };
  }

  /** Papers from a party the owner asked for (task outreach): link the request to that task. */
  private async linkTask(from: string): Promise<void> {
    const req = await this.prisma.draftIntake
      .findFirst({ where: { phone: from, ...(process.env.WA_DEFAULT_ORG_ID ? { organizationId: process.env.WA_DEFAULT_ORG_ID } : {}) }, orderBy: { createdAt: "desc" }, select: { id: true } })
      .catch(() => null);
    if (req) await this.owner.linkRequest(from, req.id).catch(() => undefined);
  }

  /** The language this customer writes, while every question is answered (WA_ANSWER_ALL); else Hindi as always. */
  private tongueFor(phone: string): Tongue {
    return this.tongues && answerAllFor(phone) ? this.tongues.of(phone) : "hi";
  }

  private async send(to: string, replies: string[], tongue: Tongue = "hi"): Promise<void> {
    const tap = this.tapChoices();
    for (const r of replies.filter(Boolean)) {
      let choice = tap ? choicesOf(r) : null;
      let text = r;
      if (tongue !== "hi" && this.tongues) {
        // The buttons are read from the Hindi text; then the text, the body and each label are said in his language.
        const said = await this.tongues.say(tongue, [r, ...(choice ? [choice.body, ...choice.choices.map((c) => c.label)] : [])]);
        text = said[0]!;
        if (choice) choice = text === r ? choice : { ...choice, text, body: said[1]!, choices: choice.choices.map((c, i) => ({ ...c, label: said[i + 2]! })) };
      }
      const payload = choice ? interactivePayload(choice, tongue) : null;
      const wamid = payload ? await this.post(to, payload, "choices").catch(() => null) : null;
      if (wamid) {
        this.rememberChoice(wamid, to, text);
        continue;
      }
      await this.sendText(to, text);
    }
  }

  /**
   * Menus sent as buttons, by wamid, for 15 minutes: Meta can accept one (200) and fail it later
   * (a "failed" status) -- then the same text goes, so the customer is never left without a reply.
   */
  private readonly sentChoices = new Map<string, { to: string; text: string; at: number }>();
  private rememberChoice(wamid: string, to: string, text: string): void {
    const now = Date.now();
    for (const [k, v] of this.sentChoices) if (now - v.at > 15 * 60_000) this.sentChoices.delete(k);
    if (this.sentChoices.size < 2000) this.sentChoices.set(wamid, { to, text, at: now });
  }

  /** A delivery status from Meta: a failed menu → its text; other failures are logged (codes only). */
  async onStatus(st: any): Promise<void> {
    await this.replies?.status(st).catch((e) => this.log.warn(`state of a message not kept: ${e?.code ?? e?.name ?? "error"}`));
    if (st?.status !== "failed") return;
    const err = st.errors?.[0] ?? {};
    const sent = this.sentChoices.get(String(st.id ?? ""));
    this.log.error(`delivery failed${sent ? " (buttons)" : ""}: code=${err.code ?? "-"} title="${err.title ?? "-"}"`);
    if (!sent) return;
    this.sentChoices.delete(String(st.id));
    await this.sendText(sent.to, sent.text).catch(() => undefined);
  }

  /** "नंबर लिखें" menus as buttons / a list (WA_TAP_CHOICES=off: plain text, as before). */
  private tapChoices(): boolean {
    return !/^(off|0|false|no)$/i.test(process.env.WA_TAP_CHOICES ?? "");
  }

  /** The window is open now: a draft PDF that could not go out earlier is sent after this reply. */
  private async afterReply(from: string): Promise<void> {
    await this.drafts.flushPending(from).catch((e) => this.log.warn(`pending draft not sent: ${e?.code ?? e?.name ?? "error"}`));
    await this.pay?.flush(from).catch((e) => this.log.warn(`draft fee not asked: ${e?.code ?? e?.name ?? "error"}`));
  }

  /**
   * A customer's voice note as text (Google Speech, hi-IN), or null. The
   * recording is deleted right after; neither audio nor text is logged.
   */
  private async customerVoice(mediaId: string | undefined): Promise<string | null> {
    if (!mediaId || !this.speech) return null;
    const file = await this.downloadMedia(mediaId);
    try {
      const r = await this.speech.transcribe(file.buf, file.mime);
      return r.ok && r.text.trim() ? r.text.trim() : null;
    } finally {
      await deleteMedia(file.key).catch(() => this.log.warn("voice note not deleted"));
    }
  }

  // ---------- media ----------
  async downloadMedia(mediaId: string, fileName?: string): Promise<IncomingFile> {
    const auth = { Authorization: `Bearer ${process.env.WA_ACCESS_TOKEN}` };
    const metaRes = await fetch(`${graph()}/${mediaId}`, { headers: auth });
    if (!metaRes.ok) throw new Error(`media meta failed: ${metaRes.status}`);
    const meta = (await metaRes.json()) as { url: string; mime_type: string };
    const fileRes = await fetch(meta.url, { headers: auth });
    if (!fileRes.ok) throw new Error(`media download failed: ${fileRes.status}`);
    const buf = Buffer.from(await fileRes.arrayBuffer());

    const ext = fileName ? extname(fileName) : "." + (meta.mime_type.split("/")[1] || "bin");
    const key = `whatsapp/${process.env.WA_DEFAULT_ORG_ID ?? "org"}/${mediaId}${ext}`;
    if (r2Configured()) {
      await r2Put(key, buf, meta.mime_type);
    } else {
      // Fallback only: container disk is wiped on redeploy — configure R2 in production.
      const dir = process.env.WA_MEDIA_DIR || "./uploads";
      await mkdir(join(dir, "whatsapp"), { recursive: true });
      await writeFile(join(dir, key.replace(/^whatsapp\/[^/]+\//, "whatsapp/")), buf);
    }
    return { key, buf, mime: meta.mime_type };
  }

  // ---------- outgoing ----------
  async sendText(to: string, body: string): Promise<void> {
    await this.post(to, { type: "text", text: { body } }, "reply");
  }

  /** One message to the Cloud API; its wamid, or null when Meta refused it (the caller may fall back to plain text). */
  private async post(to: string, payload: Record<string, unknown>, what: "reply" | "choices"): Promise<string | null> {
    const res = await fetch(`${graph()}/${process.env.WA_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WA_ACCESS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...fromOurAccount(), to, ...payload }),
    });
    const json: any = await res.json().catch(() => null);
    if (!res.ok) {
      const err = metaErrorOf(json, res.status);
      // A refused menu falls back to the same text; only the text counts as a failed reply.
      if (what === "reply") recordOutbound("reply", false, err);
      this.log.error(`send ${what === "choices" ? "(buttons) " : ""}failed to ${maskPhone(to)}: http=${res.status} code=${err.code ?? "-"} subcode=${err.subcode ?? "-"} msg="${err.message ?? "-"}"`);
      return null;
    }
    recordOutbound("reply", true, null);
    const wamid = String(json?.messages?.[0]?.id ?? "-");
    void this.chats?.said(to, payload, json?.messages?.[0]?.id ?? null);
    this.log.log(`sent ${what === "choices" ? "choices" : "reply"} to ${maskPhone(to)} wamid=${wamid}`);
    return wamid;
  }

  /** Blue ticks, and "typing…" until the answer goes (WhatsApp takes it away after 25 seconds). */
  private async markRead(messageId: string, typing: boolean): Promise<void> {
    const post = (more: Record<string, unknown>) =>
      fetch(`${graph()}/${process.env.WA_PHONE_NUMBER_ID}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.WA_ACCESS_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId, ...more }),
      }).catch(() => null);
    const res = await post(typing ? { typing_indicator: { type: "text" } } : {});
    if (typing && res && !res.ok) await post({}); // the ticks at least
  }
}
