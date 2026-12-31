import { createHash } from "node:crypto";
import { Injectable, Logger, Optional } from "@nestjs/common";
import { DEFAULT_OFFICE_FEES, tellsOfficeFees, WA_STATUS_PHRASE, WaOfficeFees } from "@sampada/shared";
import { AttendanceService } from "../attendance/attendance.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { parseDue, hasTaskInstruction } from "../tasks/task-rules.js";
import { inOfficeHours, nextOpening, officeCallNumber, saysAsap, showNumber, whenHi } from "./call-rules.js";
import { CallbackService } from "./callback.service.js";
import { FollowUpService } from "./followup.service.js";
import { ArchiveCopyService } from "./archive-copy.service.js";
import { SatisfactionService } from "./satisfaction.service.js";
import { CustomerQuestionsService } from "./customer-questions.service.js";
import { LEAD_ENDS, leadKindOf } from "./lead-nudge.js";
import { DeedExtractorService } from "./deed-extractor.service.js";
import type { IncomingFile } from "./draft-intake.service.js";
import { GuidelineLookupService } from "./guideline-lookup.service.js";
import { aiChatFor } from "./ai-chat.js";
import { type AiToolbox, AiChatService } from "./ai-chat.service.js";
import { AnswerAllService } from "./answer-all.service.js";
import { answerAllFor, asksWho, lawAsk, type Tongue, tongueOf, whoIAm } from "./law-answer.js";
import { asksOffice, forAssistant } from "./rule-or-ask.js";
import { TongueService } from "./tongue.service.js";
import { asksHowToPay, type DraftPay, qrPng, readsPaid, upiUrl } from "./draft-pay.js";
import { DraftPayService } from "./draft-pay.service.js";
import {
  GEO,
  GEO_PAID_THANKS,
  GEO_PIN_THANKS,
  GEO_PLACE_ASK,
  GEO_WHEN_ASK,
  geoPaidAlert,
  geoPayWays,
  geoPinAlert,
  geoPlaceIn,
  geoTagAt,
  geoTagConfig,
  geoTagDone,
  geoTagFee,
  geoTagNotHere,
  geoTagStart,
  isPin,
  wantsGeoTag,
} from "./geo-tag.js";
import { ASK_AWAY, asksToAsk, faqAnswer, GUIDE_MEANING_TEXT, isGuideMeaning, looksLikeQuestion, QUESTION_FORWARDED } from "./customer-faq.js";
import { CLOSED_TEXT, fullPhone, isClose, isOfficeInfo, isThanks, officeInfoText, THANKS_TEXT } from "./chat-words.js";
import { type AppMessage, readAppMessage } from "./app-link.js";
import { COST_DOC_HI, type CostDoc, costDocOf, costAsked, docCostAsked, DONE_MS, fixedDocText, isGuideDeed, LOAN_ASK, LOAN_PLACE_ASK, loanAmountAsk, loanText, readCostDoc, readLoanAmount, readLoanDeed, readLoanPlace, SHARE_OF_OTHER, shareOfOther, wantsThisOne, withoutDoc, withoutShare } from "./cost-docs.js";
import type { LoanDeed } from "./guideline/deed-duty.js";
import { GUIDE_ASK_NAME, type GuideDeed, type GuideState, type GuideTurn, guideAgain, guideFacts, guideNext, guideReply, kinFacts, kinHi, leaseFacts, leaseHi, mergeFacts, placeNamed, propertyHi, rowLabel } from "./guideline-chat.js";
import { districtByKey } from "./guideline/districts.js";
import { inr, normDigits } from "./intake-rules.js";
import { quickSum } from "./quick-sums.js";
import { requestLink } from "./wa-alerts.js";
import { deleteMedia } from "./wa-media.js";
import { WaOutboxService } from "./wa-outbox.service.js";
import { type PayState, waitingLine, waitsForMoney } from "./draft-pay.js";
import { APP_PAPERS, DRAFT_HOWTO, LOAN_PAPERS } from "./papers.js";
import {
  advocateFees,
  asksGuideline,
  COST_AMOUNT_UNCLEAR,
  COST_KIND_ASK,
  flatFeeText,
  isAbusive,
  isGibberish,
  isGreeting,
  MENU_TEXT,
  menuText,
  parseMoney,
  parseMenuChoice,
  redactForModel,
  registryCostText,
} from "./wa-smart.js";
import { isAutomatedMessage } from "./customer-questions.js";
import { ALL_DRAFTS, asksAllDrafts, namedKind, ordersAnother, refusedDraft, wantsDeedMade } from "./document-words.js";
import type { DraftKind, DraftLang } from "./documents.js";
import { askNext, asksInTalk, type DraftNext, type DraftTalk, draftWelcome, langInside, readLang, safeWords, saysDone, saysNoPapers, TALK_MS, talkKind, tellsStory, TOLD_ALREADY, WHEN_READY, withDetail } from "./draft-talk.js";
import { maskPhone } from "./webhook-diagnostics.js";

export const SPAM_PER_MINUTE = 20;
export const NO_REPEAT_MS = 10 * 60 * 1000;
export const GIBBERISH_MUTE_MS = 30 * 60 * 1000;
export const GIBBERISH_NOTICE = "लगता है संदेश गलती से गया। मदद के लिए मेनू का नंबर (1, 2, 3 या 4) लिखें।";
export { DRAFT_HOWTO };
/** "registry karwani hai", "बेचना है": wants a deed made (not asking about one). */
const WANTS_ONE = /करवान|करवानी|करानी|कराना|बनवान|बनवानी|करनी है|करना है|चाहिए|बेचना|बेचनी|खरीदना|खरीदनी|karwan|karan[ai]|banwan|karni hai|karna hai|chahiye|chahie|bechn|kharidn|want|need|make/i;
/** After an answer given in the middle of other questions. */
export const GO_ON = "👉 ऊपर पूछी गई बात का जवाब भी लिख दें, काम वहीं से आगे बढ़ेगा।";
export const NOT_SURE = "🙏 इसका पक्का जवाब ऑफिस देख कर यहीं भेजेगा।";
/** The same for the owner himself: there is nobody to send it to. */
export const NOT_FOUND = "🙏 इसका पक्का जवाब मुझे सरकारी वेबसाइट पर नहीं मिला, इसलिए अंदाज़े से नहीं बता रहा।";
/** Sent at once when the answer has to be looked up. */
export const LOOKING = "🔎 एक मिनट, सरकारी वेबसाइट पर देख कर बताता हूँ।";
/** "ye jawab galat hai" after the assistant's answer. */
const SAYS_WRONG = /^(?:nahi+n?|नहीं|no|arre|अरे|bhai|sir)?[\s,!.]*(?:(?:ye|yeh|yah|यह|ये|aapka|apka|आपका|tumhara|this|that|your)\s+)?(?:(?:jawa?b|answer|जवाब|उत्तर|reply)\s+)?(?:to\s+|तो\s+|is\s+)?(?:galat|galt|ग़लत|गलत|wrong|incorrect|not\s+(?:right|correct)|sahi\s+nahi+n?|सही\s+नहीं)(?:\s+(?:hai|h|है|bataya|बताया|jawa?b|जवाब|answer|btaya|ho|bata\s+rahe\s+ho))*[\s!.?।🙏]*$/iu;
export const WRONG_NOTED = "🙏 माफ़ कीजिए। ऑफिस इसे देख कर सही जवाब यहीं भेजेगा। अभी बात करनी हो तो: 78984 75648";
const QUESTION_NOTED = "🙏 आपका सवाल हमारे स्टाफ को भेज दिया है — जल्द ही यहीं जवाब मिलेगा।";
export const STAFF_REPLY = "ठीक है, हमारा स्टाफ जल्द आपसे संपर्क करेगा। कार्यालय फ़ोन: 78984 75648";

/** Customer-facing phrase for every work status (menu 3). */
const STATUS_PHRASE: Record<string, string> = {
  NEW: "दर्ज हो गया है, स्टाफ जल्द काम शुरू करेगा",
  CUSTOMER_APPROVED: "आपकी पुष्टि मिल गई है, आगे की प्रक्रिया जारी है",
  CORRECTION_REQUESTED: "आपका सुधार दर्ज है, स्टाफ सुधार कर रहा है",
  ...WA_STATUS_PHRASE,
};

export type FrontRoute =
  | "automated"
  | "menu"
  | `faq-${string}`
  | "ask-away"
  | "draft-question"
  | "question-forwarded"
  | "learned"
  | "greeting"
  | "draft-howto"
  | "cost"
  | "status"
  | "staff"
  | "gibberish"
  | "gibberish-muted"
  | "deed-words"
  | "call"
  | "callback"
  | "geotag"
  | "followup"
  | "copy"
  | "satisfaction"
  | "closed"
  | "thanks"
  | "office-info"
  | "mutation"
  | "ai-chat"
  | "who"
  | "wrong-noted"
  | "law";
/** Routes that are an answer in words: the bot's open question goes on after them. */
const ANSWERED = new Set<string>(["law", "learned", "who", "office-info"]);
export interface FrontReply {
  replies: string[];
  route: FrontRoute;
  /** An answer to the customer's own question: never dropped by the no-repeat filter. */
  force?: boolean;
}

/** The mortgage of an answered cost; `urban` = the property is inside a nagar nigam / nagar palika (asked only with possession). */
interface LoanSum {
  deed: LoanDeed;
  amount: number;
  urban?: boolean | null;
}
type State =
  | { mode: "cost"; step: "KIND" | "AMOUNT"; guideline?: { value: number; sdPct: number } | null; amount?: number | null; guideTried?: boolean; missed?: GuideState | null }
  | GuideState
  /** A mortgage's cost: which one, then the amount. */
  | { mode: "loan"; deed: LoanDeed | null; amount: number | null; urban?: boolean | null }
  /** A cost was answered: one thing changed ("कॉर्नर है", "30 लाख") works it out again, "1" starts its draft. */
  | { mode: "done"; at: number; doc: CostDoc; note: string; guide?: GuideState | null; loan?: LoanSum | null }
  | { mode: "call"; step: "CHOICE" }
  /** The property's geo tag, done by the office (geo-tag.ts): where it is, then the day; then its money is awaited for a day. */
  | { mode: "geotag"; step: "PLACE"; at: number }
  | { mode: "geotag"; step: "WHEN"; at: number; place: string }
  | GeoMoney
  | { mode: "callback"; step: "WHEN" }
  | { mode: "callback"; step: "PURPOSE"; at: string | null; atText: string | null }
  | DraftState
  | null;
interface GeoMoney {
  mode: "geotag";
  step: "PAY";
  at: number;
  place: string;
  /** The request's number in the office's list. */
  number: number;
}
/** "draft bana doge sansodhan ka": the papers, his own words and the language are awaited (draft-talk.ts). */
interface DraftState extends DraftTalk {
  mode: "draft";
  step: "PAPERS" | "DETAIL" | "LANG" | "MORE";
  /** When he last wrote in this talk (absent before 26-12-2026). */
  at?: number;
  /** A registry or a mortgage: the intake's own questions, and messages meanwhile are answered as usual. */
  usual?: boolean;
  /** The estimate the customer saw, for the staff's note. */
  note?: string | null;
}
const TALK_STEP: Record<Exclude<DraftNext["step"], "go">, DraftState["step"]> = { papers: "PAPERS", detail: "DETAIL", lang: "LANG", more: "MORE" };
/** Puts a finished talk in as a request (draft-intake.service.ts) and gives the customer's reply. */
export type SubmitTalk = (talk: DraftTalk, note?: string | null) => Promise<string[]>;

/** A registry-cost question (as opposed to "what is the guideline rate"). */
const COST_WORDS = /खर्च|kharch|kharcha|cost|फीस|fees?\b|शुल्क|shulk|स्टाम्प|स्टांप|stamp|duty|ड्यूटी|कितना लगेगा|kitna lagega/i;

/** The rate of a place ("रेट", "भाव", "सरकारी कीमत") -- not a fee's rate, which COST_WORDS tells. */
const RATE_ASKED = /(?<![\u0900-\u097f])(?:रेट|भाव(?!न))|(?<![a-z])rates?(?![a-z])|(?<![a-z])bha[av]{1,2}(?![a-z])|सरकारी\s*(?:दर|कीमत|मूल्य)|sarkari\s*(?:dar|keemat|kimat|price)|circle\s*rate|सर्किल\s*रेट|collector\s*rate|कलेक्टर\s*(?:रेट|दर)/i;

/** "बेटे के नाम मकान करना है कितना खर्च": a gift, a release or a sale -- asked, not taken for a registry. */
const FAMILY_NAMED = /के\s*नाम|ke\s*na+m|बेट|(?<![a-z])bet[aei]|पत्नी|patni|wife|पापा|papa|पिता|pita|मम्मी|mummy|माँ|मां|(?<![a-z])maa|भाई|(?<![a-z])bhai\s*(?:ko|ke|ne)|बहन|bah[ae]n|beh[ae]n/i;

export const CALL_CHOICE_TEXT = "1. मैं अभी ऑफिस को कॉल करूँगा\n2. ऑफिस मुझे कॉल करे (कॉल बैक)";
export const CALLBACK_WHEN_ASK = 'आपको कब कॉल करें? जैसे "आज 4 बजे", "कल सुबह" — या "अभी" लिखें।';
export const CALLBACK_PURPOSE_ASK = "किस काम के लिए बात करनी है? छोटे में लिखें (जैसे: रजिस्ट्री की तारीख, बंधक, नामांतरण)।";
/** The answer without its explanations, dated, for the staff's note on the request. */
const noteOf = (from: string, reply: string, now: Date) =>
  `${from} (${new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10).split("-").reverse().join("-")}):\n${reply.split("\n\n")[0]!.replace(/[*📋]/gu, "").trim()}`.slice(0, 1200);
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

const MUTATION = /नामांतरण|नामान्तरण|namantaran|mutation|दाखिल\s*खारिज|dakhil\s*kharij|नाम\s*(कब\s*)?चढ़|naam\s*(kab\s*)?chadh/i;
const DONT_KNOW_WORDS = /पता\s*(नहीं|नही)|नहीं\s*पता|pata\s*(nahi|nhi|nahin|na)\b|nahi\s*pata|मालूम\s*नहीं|malum\s*nahi/i;

/**
 * The bot's front door for numbers with no draft conversation going on: the
 * menu (1 ड्राफ्ट, 2 खर्च/गाइडलाइन, 3 मेरा काम, 4 स्टाफ), gibberish and
 * spam/abuse handling, and "never the same reply twice in 10 minutes".
 * State lives on WaContact; message rates are counted in memory (one API
 * instance). Logs carry masked numbers and routes only -- never text.
 */
@Injectable()
export class FrontDoorService {
  private readonly log = new Logger("WhatsappFrontDoor");
  private readonly orgId = process.env.WA_DEFAULT_ORG_ID ?? "";
  private readonly recent = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: WaOutboxService,
    private readonly extractor: DeedExtractorService,
    private readonly guideline: GuidelineLookupService,
    private readonly callbacks: CallbackService,
    private readonly followups: FollowUpService,
    private readonly attendance: AttendanceService,
    @Optional() private readonly copies?: ArchiveCopyService,
    @Optional() private readonly satisfaction?: SatisfactionService,
    @Optional() private readonly questions?: CustomerQuestionsService,
    @Optional() private readonly ai?: AiChatService,
    @Optional() private readonly all?: AnswerAllService,
    @Optional() private readonly tongues?: TongueService,
    @Optional() private readonly pay?: DraftPayService,
  ) {}

  /** The last question this number asked the assistant, with its answer (the owner corrects it with "सही जवाब: ..."). */
  lastTalk(phone: string, now = new Date()): { asked: string; answered: string; at: number } | null {
    return this.all?.lastTalk(phone, now.getTime()) ?? null;
  }

  /** The bot's own row of questions that is open with this number (guide, cost, loan ...); null = none. */
  async openMode(phone: string): Promise<string | null> {
    return ((await this.prisma.waContact.findUnique({ where: { phone } }))?.state as State)?.mode ?? null;
  }

  /** When this number last wrote in an open talk about a draft (ms); 0 = none is open. */
  async talkAt(phone: string): Promise<number> {
    const state = (await this.prisma.waContact.findUnique({ where: { phone } }))?.state as State;
    return state?.mode === "draft" && !state.usual ? (state.at ?? 0) : 0;
  }

  /**
   * The calculator for the owner on his own number: the customer's way, without a reminder tomorrow. `fresh` = he asks
   * for a cost; else his words only change the last estimate ("कॉर्नर है") or answer an open question. null = neither.
   */
  async calculate(phone: string, text: string, fresh: boolean, now = new Date()): Promise<FrontReply | null> {
    const state = (await this.prisma.waContact.findUnique({ where: { phone } }))?.state as State;
    if (state?.mode === "done") {
      const again = await this.afterAnswer(phone, state, text, now);
      if (again || !fresh) return again;
    }
    const r = await this.route(phone, text, async () => null, now);
    return r.replies.length && !["menu", "greeting", "gibberish", "question-forwarded"].includes(r.route) ? r : null;
  }

  /** Tells the customer that his answer is being looked up; set by the webhook service, which sends the messages. */
  looking: ((phone: string) => Promise<void>) | null = null;

  private callNumber(): string | null {
    return officeCallNumber();
  }

  // ---------- spam / abuse ----------
  /** Every incoming message: false = stay silent (blocked, or this one made it spam). */
  async allowInbound(phone: string, now = Date.now()): Promise<boolean> {
    const c = await this.prisma.waContact.findUnique({ where: { phone } });
    if (c?.blockedAt) return false;
    const times = (this.recent.get(phone) ?? []).filter((t) => now - t < 60_000);
    times.push(now);
    this.recent.set(phone, times);
    if (times.length >= SPAM_PER_MINUTE) {
      await this.block(phone, "spam");
      return false;
    }
    return true;
  }

  async isBlocked(phone: string): Promise<boolean> {
    return !!(await this.prisma.waContact.findUnique({ where: { phone } }))?.blockedAt;
  }

  /** Abusive words → block + owner alert; true when blocked. */
  async checkAbuse(phone: string, text: string): Promise<boolean> {
    if (!isAbusive(text)) return false;
    await this.block(phone, "abuse");
    return true;
  }

  async block(phone: string, reason: "spam" | "abuse"): Promise<void> {
    await this.prisma.waContact.upsert({
      where: { phone },
      create: { phone, lastInboundAt: new Date(), organizationId: this.orgId || null, blockedAt: new Date(), blockReason: reason },
      update: { blockedAt: new Date(), blockReason: reason, organizationId: this.orgId || null },
    });
    this.recent.delete(phone);
    this.log.warn(`${maskPhone(phone)} blocked (${reason})`);
    await this.outbox
      .alertOwners(
        `⚠️ WhatsApp नंबर ${fullPhone(phone)} को बॉट ने ${reason === "spam" ? "बहुत ज़्यादा संदेशों (स्पैम)" : "अपशब्दों"} के कारण रोक दिया है। ` +
          `ज़रूरत हो तो खोलें: ${requestLink("").replace(/\/$/, "")}`,
      )
      .catch(() => undefined);
  }

  // ---------- replies ----------
  /** Drops replies already sent to this number in the last 10 minutes, and remembers the rest. */
  async withoutRepeats(phone: string, replies: string[], now = Date.now()): Promise<string[]> {
    const c = await this.prisma.waContact.findUnique({ where: { phone } });
    const kept = ((c?.recentReplies as { h: string; at: number }[] | null) ?? []).filter((r) => now - r.at < NO_REPEAT_MS);
    const out: string[] = [];
    for (const r of replies) {
      const h = hash(r);
      if (kept.some((k) => k.h === h)) continue;
      kept.push({ h, at: now });
      out.push(r);
    }
    await this.prisma.waContact
      .update({ where: { phone }, data: { recentReplies: kept.slice(-30) } })
      .catch(() => undefined);
    return out;
  }

  /** A real (non-gibberish) message ends a gibberish streak / mute. */
  async clearGibberish(phone: string): Promise<void> {
    await this.prisma.waContact.updateMany({ where: { phone, OR: [{ gibberishStreak: { gt: 0 } }, { mutedUntil: { not: null } }] }, data: { gibberishStreak: 0, mutedUntil: null } });
  }

  /**
   * A text (already debounced) from a number with no draft conversation.
   * `deedWords` is the old intake reply for messages like "बंधक बनाना है".
   */
  async handle(phone: string, text: string, deedWords: () => Promise<string[] | null>, now = new Date(), submit?: SubmitTalk): Promise<FrontReply> {
    // An app's OTP / login code sent to this number: no reply, no question, no lead.
    if (!readAppMessage(text) && isAutomatedMessage(text)) {
      this.log.log(`automated message from ${maskPhone(phone)} ignored`);
      return { replies: [], route: "automated" };
    }
    const r = await this.route(phone, text, deedWords, now, submit);
    await this.markLead(phone, r.route, now).catch(() => this.log.warn("lead not marked"));
    return r;
  }

  /** Interest (cost, how to start, a will) → one reminder tomorrow if no papers come (lead-nudge.ts); "बंद" / staff ends it. */
  private async markLead(phone: string, route: string, now: Date): Promise<void> {
    const kind = leadKindOf(route);
    if (kind) await this.setContact(phone, { leadKind: kind, leadAt: now });
    else if (LEAD_ENDS.has(route)) await this.prisma.waContact.updateMany({ where: { phone, leadAt: { not: null } }, data: { leadAt: null, leadKind: null } });
  }

  private async route(phone: string, text: string, deedWords: () => Promise<string[] | null>, now: Date, submit?: SubmitTalk): Promise<FrontReply> {
    const c = await this.prisma.waContact.findUnique({ where: { phone } });
    let state = (c?.state as State) ?? null;
    // From the calculator app's button: the place, size and name are in its code -- nothing is asked again.
    const app = readAppMessage(text);
    if (app) return this.fromApp(phone, app, now);
    // The geo tag, "geo tag karwana hai": where and when are asked; a question in the middle is answered and the talk goes on.
    if (state?.mode === "geotag") {
      const r = await this.geoTagTurn(phone, state, text, now);
      if (r) return r;
      if (r === null) state = null;
    }
    if (wantsGeoTag(text) && (!state || state.mode === "done")) return this.geoTag(phone, null, text, now);
    // "दान पत्र पर इनकम टैक्स कितना लगेगा" is not the deed's cost, and a question in the middle of others is a
    // question: answered from the law book, and what was asked before stays open.
    const every = answerAllFor(phone);
    const law = every ? lawAsk(text) : null;
    if (every && SAYS_WRONG.test(text.trim())) {
      const last = this.all?.lastTalk(phone, now.getTime());
      if (last) {
        await this.forwardQuestion(phone, `ग्राहक ने इस जवाब को गलत कहा। सवाल: ${last.asked} | जवाब: ${last.answered}`, now);
        return { replies: [WRONG_NOTED], route: "wrong-noted", force: true };
      }
    }
    // The papers, details or language of a draft are awaited: his words belong to it for a day.
    if (state?.mode === "draft" && !state.usual) {
      const since = state.at ?? (c?.leadAt instanceof Date ? c.leadAt.getTime() : now.getTime());
      const r = now.getTime() - since > TALK_MS ? null : await this.draftTurn(phone, state, text, now, submit);
      if (r) return r;
      state = null;
    }
    const goesOn = !!state && state.mode !== "done";
    // "legal notice bhejna hai" has a word of the law in it, but is an order for a paper.
    const orders = law === "strong" && !looksLikeQuestion(text) && !!wantsDeedMade(text);
    if ((law === "strong" && !orders) || (law === "soft" && state) || (every && (asksWho(text) || (goesOn && this.isAside(state, text))))) {
      const a = await this.answerAll(phone, text, now, { aside: goesOn && !law });
      if (a) return goesOn && ANSWERED.has(a.route) ? { ...a, replies: [...a.replies, GO_ON] } : a;
    }
    if (state?.mode === "done") {
      const again = await this.afterAnswer(phone, state, text, now);
      if (again) return again;
      state = null;
    }
    // The papers of a registry / mortgage are awaited: meanwhile every message is answered as usual.
    const papersFor = state?.mode === "draft" && state.usual ? state.requested : null;
    if (papersFor) state = null;
    // The place was not found and only an amount is awaited: anything that is not an amount
    // ("Hy", "thanks", "2", a question) is a new message, not a wrong amount.
    if (state?.mode === "cost" && state.step === "AMOUNT" && state.guideTried) {
      // Its other spelling, ward or district: the same property goes on from there, nothing asked twice.
      const again = state.missed ? this.placeAgain(state.missed, text) : null;
      if (again) return this.guideTurn(phone, guideNext(again, await this.fees()), again.amount, again.deed ?? null);
      if (state.missed?.deed || (!this.amountLike(text) && !this.wantsGuideline(text))) {
        await this.setContact(phone, { state: null });
        state = null;
      }
    }

    // "rjstri ka kharch" has few vowels but is a known word: never treated as keyboard mash.
    if (isGibberish(text) && parseMenuChoice(text, !!this.callNumber()) === null) {
      if (c?.mutedUntil && c.mutedUntil > now) return { replies: [], route: "gibberish-muted" };
      const streak = (c?.gibberishStreak ?? 0) + 1;
      const mute = streak >= 3;
      await this.setContact(phone, { gibberishStreak: mute ? 0 : streak, mutedUntil: mute ? new Date(now.getTime() + GIBBERISH_MUTE_MS) : null });
      return { replies: [mute ? GIBBERISH_NOTICE : menuText(!!this.callNumber(), every)], route: "gibberish" };
    }
    await this.clearGibberish(phone);

    const callOn = !!this.callNumber();
    const choice = parseMenuChoice(text, callOn);
    // Rating / feedback after DONE, "सुधार: ...", "चेकलिस्ट".
    const sat = this.satisfaction ? await this.satisfaction.handle(phone, text, now) : null;
    if (sat) return { replies: sat, route: "satisfaction" };
    // "पुरानी रजिस्ट्री की कॉपी" (code, then the deed to send).
    const copy = this.copies ? await this.copies.handle(phone, text, now) : null;
    if (copy) return { replies: copy, route: "copy" };
    // "बंद" / "हाँ करवाना है" after a follow-up reminder.
    const fu = await this.followups.reply(phone, text, now);
    if (fu) {
      await this.setContact(phone, { state: null });
      return { replies: fu, route: "followup" };
    }
    // "cancel" / "रद्द करो" / "बंद": closes whatever question is open -- never the whole menu again.
    if (isClose(text)) {
      if (c?.state) await this.setContact(phone, { state: null });
      return { replies: [CLOSED_TEXT], route: "closed", force: true };
    }
    // "sunday ko khula rehta hai kya", "aapka office kahan hai": the program knows this office's days, hours and address.
    if (every && !state && asksOffice(text)) {
      // What the office taught the bot comes first.
      const taught = await this.questions?.learnedAnswer(text).catch(() => null);
      if (taught) return { replies: [taught], route: "learned", force: true };
      const s = await this.attendance.settings(this.orgId).catch(() => null);
      if (s) return { replies: [officeInfoText(s, "78984 75648")], route: "office-info", force: true };
    }
    // "kaun kaun se draft bante hain"; "talaq ka draft banana hai": what is made here, and what an advocate has to write.
    if (!state) {
      if (asksAllDrafts(text)) return { replies: [ALL_DRAFTS], route: "draft-howto", force: true };
      const no = refusedDraft(text);
      if (no) return { replies: [no], route: "faq-not-ours", force: true };
    }
    // "naksha pass karane ki fees", "vasiyat badal sakte hai kya": a rule's word in it, but another question.
    if (every && !state && forAssistant(text, choice)) {
      const a = await this.answerAll(phone, text, now);
      if (a) return a;
    }
    // "draft bana doge kya sansodhan ka", "service provider ka notice aaya hai": yes, and what is needed for it.
    // In the middle of a cost's questions too, when it is a short, clear order.
    const wanted = !state ? wantsDeedMade(text) : state.mode === "guide" || state.mode === "loan" ? ordersAnother(text, { id: "" }) : null;
    if (wanted && !wanted.usual) return this.startTalk(phone, wanted, text, now);
    // "1 एकड़ में कितने वर्गफुट", "20 लाख, 9%, 20 साल की किस्त": the app's small tools; an open question stays open.
    const small = quickSum(text);
    if (small && !(state?.mode === "guide" && guideFacts(text).area)) return { replies: [small], route: "faq-sum", force: true };
    // "दान पत्र का खर्च कितना लगेगा", "EM par stamp duty kitni hai": that document's own cost, worked out.
    const costOf = !state || state.mode === "cost" || state.mode === "guide" ? docCostAsked(text) : null;
    if (costOf) return this.startDoc(phone, costOf, text, parseMoney(text), state?.mode === "guide" ? state : null);
    // "सुदामापुरी का रेट क्या है", "murar ka sarkari rate": every rate of that place.
    if (!state && RATE_ASKED.test(text) && !COST_WORDS.test(text) && !guideFacts(text).area) {
      const at = placeNamed(text);
      if (at) {
        const g: GuideState = { mode: "guide", step: "NAME", amount: null, ...at, type: guideFacts(text).type, rates: true };
        return this.guideTurn(phone, guideNext(g, await this.fees()), null);
      }
      // "rate list", "सर्किल रेट बताओ": of which place?
      if (choice === null) {
        const ask = isGuideMeaning(text) ? `${GUIDE_MEANING_TEXT}\n\n${GUIDE_ASK_NAME}` : GUIDE_ASK_NAME;
        return this.guideTurn(phone, { state: { mode: "guide", step: "NAME", amount: null, district: guideFacts(text).district, rates: true }, replies: [ask] }, null);
      }
    }
    // Every other question (WA_ANSWER_ALL); a greeting or "thanks" keeps its own short reply.
    // So do the menu's own words ("ड्राफ्ट", "मेरा काम"), a deed's cost (the calculator's) and "नामांतरण करवाना है" (the staff's).
    const ownReply = isGreeting(text) || isThanks(text) || choice === 3 || (choice === 2 && !law) || (choice !== null && text.trim().split(/\s+/).length <= 3) || (MUTATION.test(text) && !looksLikeQuestion(text));
    if (!state && every && !ownReply) {
      const a = await this.answerAll(phone, text, now);
      if (a) return a;
    }
    // The assistant that talks like a person (WA_AI_CHAT): anything with no question open,
    // except a bare menu number. If it has no answer, the usual flow below answers.
    if (!state && this.ai && aiChatFor(phone) && !/^\s*\d{1,2}\s*[.)।]?\s*$/.test(normDigits(text))) {
      const a = await this.ai.reply(phone, text, this.toolbox(phone, now));
      if (a?.replies.length) return { replies: a.replies, route: a.route as FrontRoute, force: true };
    }
    // "ok" / "thanks" / "👍" with nothing open: a short thanks.
    if (!state && isThanks(text)) return { replies: [THANKS_TEXT], route: "thanks" };
    // "ऑफिस कब खुलता है" / "address bhejo".
    // "पता नहीं" answering a question is "don't know", not "address".
    if (isOfficeInfo(text) && !(state && DONT_KNOW_WORDS.test(text))) {
      const s = await this.attendance.settings(this.orgId).catch(() => null);
      if (s) return { replies: [officeInfoText(s, "78984 75648")], route: "office-info", force: true };
    }
    // "नामांतरण करवाना है": not a draft the bot makes -- staff calls back.
    if (!state && MUTATION.test(text)) {
      await this.outbox.alertOwners(`📞 WhatsApp नंबर ${fullPhone(phone)} नामांतरण के लिए बात करना चाहते हैं।`).catch(() => undefined);
      return { replies: ["नामांतरण के लिए हमारा स्टाफ जल्द आपसे संपर्क करेगा। नामांतरण में लगभग 30-40 दिन लगते हैं। चाहें तो रजिस्ट्री की PDF या फ़ोटो यहीं भेज दें। कार्यालय फ़ोन: 78984 75648"], route: "mutation" };
    }
    // "गवाह कितने लगेंगे", "वसीयत बनवानी है", "geo tag kya hai": answered here; an open
    // question (cost / guideline) stays open. Amounts and bare numbers go on to the flows.
    const answersKind = state?.mode === "cost" && state.step === "KIND" && readCostDoc(text) !== null;
    if (!answersKind && !/^\s*\d{1,2}\s*[.)।]?\s*$/.test(normDigits(text)) && parseMoney(text) === null) {
      const faq = faqAnswer(text);
      // With amounts filled in, the calculator's answer has the fee for that document.
      if (faq && !(faq.topic === "office-fee" && tellsOfficeFees(await this.fees()))) {
        if (faq.alert) await this.outbox.alertOwners(`📞 WhatsApp नंबर ${fullPhone(phone)} ${faq.alert}।`).catch(() => undefined);
        // Its cost asked too ("मुख्तारनामे का खर्च", "papa mere naam karna chahte hai kitna lagega").
        const cost = faq.topic !== "other-doc" || !costAsked(text) ? null : costDocOf(text) === "other" ? flatFeeText("other", await this.fees()).split("\n").slice(1, 3).join("\n") : 'पूरा खर्च जानना हो तो लिखें: "दान पत्र का खर्च"।';
        return { replies: [cost ? `${faq.text}\n\n${cost}` : faq.text], route: `faq-${faq.topic}`, force: true };
      }
      if (!state && asksToAsk(text)) return { replies: [ASK_AWAY], route: "ask-away", force: true };
    }
    if (state?.mode === "call" || state?.mode === "callback") {
      // A bare menu number other than the call answers, or words of another option, leave the call questions.
      const leaves =
        choice !== null &&
        choice !== 5 &&
        ((state.mode === "call" && choice >= 3) || (state.mode === "callback" && state.step === "WHEN"));
      if (!leaves) return this.call(phone, state, text, now);
    }
    if (state?.mode === "guide") {
      // Guideline questions: every bare number answers them ("4" = दुकान); a greeting or
      // words of another menu option leave.
      const bareNo = /^\s*\d{1,2}\s*[.)।]?\s*$/.test(normDigits(text));
      const leaves = !bareNo && (isGreeting(text) || (choice !== null && choice !== 2));
      if (!leaves) return this.guide(phone, state, text);
      await this.setContact(phone, { state: null });
    }
    if (state?.mode === "loan") {
      // Its questions take a bare number, an amount or the mortgage's name; a greeting or another option leaves.
      const answers = /^\s*\d{1,3}(?:\.\d+)?\s*[.)।]?\s*$/.test(normDigits(text)) || parseMoney(text) !== null || readLoanDeed(text) !== null;
      if (answers || !(isGreeting(text) || (choice !== null && choice !== 2))) return this.loan(phone, state, text, now);
      await this.setContact(phone, { state: null });
    }
    if (state?.mode === "cost") {
      // Inside the cost questions a bare number answers them ("1" = रजिस्ट्री), and so does
      // any amount ("33,47,000 ... guideline bata do") or words of option 2 itself -- we are
      // already in it. Words of another option ("स्टाफ से बात"), "4" or a greeting leave.
      const bareDigit = /^\s*[1-4]\s*$/.test(normDigits(text));
      const hasAmount = !bareDigit && parseMoney(text) !== null;
      const greeting = isGreeting(text);
      const kindAnswer = state.step === "KIND" && readCostDoc(text) !== null;
      const switches = !hasAmount && !kindAnswer && (greeting || (choice !== null && choice !== 2 && !bareDigit) || (bareDigit && choice === 4));
      if (!switches) return this.cost(phone, state, text);
      if (greeting) await this.setContact(phone, { state: null });
    }

    // "registry 40 lakh ki hai murar ward 26 1000 sqft plot": an amount with a registry is a cost question.
    if ((choice === 1 || choice === null) && !state && !/बंधक|bandhak|mortgage|loan|लोन/i.test(text)) {
      const m = parseMoney(text);
      if (m && /रजिस्ट्री|registry|ragistry|rjstri|plot|प्लॉट|makan|मकान|ward|वार्ड|kharch|खर्च/i.test(text)) return this.costEstimate(phone, { mode: "cost", step: "AMOUNT" }, m, text, await this.fees());
    }
    switch (choice) {
      case 1:
        // Already asked for (from the app, or after its cost): the same papers again, its figures kept.
        if (papersFor && (/^\s*1\s*[.)।]?\s*$/.test(normDigits(text)) || wantsThisOne(text))) return { replies: [papersFor === COST_DOC_HI.loan ? LOAN_PAPERS : DRAFT_HOWTO], route: "draft-howto", force: true };
        await this.setContact(phone, { state: this.usualIn(text, now) });
        // "kya NRI ki registry ho sakti hai": a question about a registry, not "make one" -- the office answers it too.
        if (looksLikeQuestion(text) && text.trim().split(/\s+/).length >= 4 && !WANTS_ONE.test(text)) {
          const learned = await this.questions?.learnedAnswer(text).catch(() => null);
          if (learned) return { replies: [learned], route: "learned", force: true };
          await this.forwardQuestion(phone, text, now);
          return { replies: [QUESTION_NOTED, DRAFT_HOWTO], route: "draft-question", force: true };
        }
        return { replies: [DRAFT_HOWTO], route: "draft-howto" };
      case 2: {
        // "33 लाख की रजिस्ट्री का खर्च / गाइडलाइन": the amount is already here.
        const amount = /^\s*2\s*[.)।]?\s*$/.test(normDigits(text)) ? null : parseMoney(text);
        if (amount) return this.costEstimate(phone, { mode: "cost", step: "AMOUNT" }, amount, text, await this.fees());
        if (this.wantsGuideline(text)) {
          const g = await this.guideStart(phone, null, text, costAsked(text));
          // "थाटीपुर का सर्किल रेट क्या है" asks the rate of a place, not what the word means.
          if (isGuideMeaning(text) && !placeNamed(text) && g.replies.length) g.replies[0] = `${GUIDE_MEANING_TEXT}\n\n${g.replies[0]}`;
          return g;
        }
        // "रजिस्ट्री का खर्च": which document is already said.
        if (costDocOf(text) === "registry") return this.guideStart(phone, null, text, true);
        // "मुरार में 800 फुट का मकान, खर्च?": a property and its place, no document named -- its registry.
        if (!costDocOf(text) && !FAMILY_NAMED.test(text) && guideFacts(text).type && placeNamed(text)) return this.guideStart(phone, null, text, true);
        await this.setContact(phone, { state: { mode: "cost", step: "KIND" } });
        return { replies: [COST_KIND_ASK], route: "cost" };
      }
      case 3:
        await this.setContact(phone, { state: null });
        return { replies: [await this.myRequests(phone)], route: "status" };
      case 5:
        if (callOn) return this.callMenu(phone);
        break;
      case 4:
        await this.setContact(phone, { state: null });
        await this.outbox.alertOwners(`📞 WhatsApp नंबर ${fullPhone(phone)} स्टाफ से बात करना चाहते हैं।`).catch(() => undefined);
        return { replies: [STAFF_REPLY], route: "staff" };
    }

    // "5 लाख का" with nothing open: the registry estimate on it.
    const money = /लाख|lakh|lac|हज़ार|हजार|hazar|hajar|करोड़|करोड|crore|₹|\brs\b|rupay|रुपय/i.test(text) ? parseMoney(text) : null;
    if (money) return this.costEstimate(phone, { mode: "cost", step: "AMOUNT" }, money, text, await this.fees());

    const ref = text.trim().match(/^#?([a-z0-9]{6})$/i)?.[1];
    if (ref) {
      const one = await this.myRequests(phone, ref);
      if (one) return { replies: [one], route: "status" };
    }
    if (!isGreeting(text)) {
      const r = await deedWords();
      if (r) return { replies: r, route: "deed-words" };
    }
    // A question the bot has no answer for: the office answers it -- never just the menu again.
    if (!state && !isGreeting(text) && looksLikeQuestion(text)) {
      const learned = await this.questions?.learnedAnswer(text).catch(() => null);
      if (learned) return { replies: [learned], route: "learned", force: true };
      await this.forwardQuestion(phone, text, now);
      return { replies: [QUESTION_FORWARDED], route: "question-forwarded", force: true };
    }
    return { replies: [menuText(callOn, every)], route: isGreeting(text) ? "greeting" : "menu" };
  }

  // ---------- a draft's talk ----------
  /** "registry ka draft English me chahiye": the usual questions, but the language is kept. */
  private usualIn(text: string, now: Date): DraftState | null {
    const lang = langInside(text);
    return lang ? { mode: "draft", step: "PAPERS", requested: COST_DOC_HI[wantsDeedMade(text)?.usual === "mortgage" ? "loan" : "registry"], detail: null, usual: true, lang, at: now.getTime() } : null;
  }

  /** Yes, this paper is made here: what to send, and his first words kept. `brief` = its point of law has just been said. */
  private async startTalk(phone: string, kind: DraftKind, text: string, now: Date, { lang, brief }: { lang?: DraftLang | null; brief?: boolean } = {}): Promise<FrontReply> {
    const said = langInside(text) ?? lang ?? null;
    const state: DraftState = { mode: "draft", step: "PAPERS", requested: safeWords(text.trim()).slice(0, 200), doc: kind.id, detail: tellsStory(text) ? withDetail(null, text) : null, lang: said, at: now.getTime() };
    if (!kind.papers) state.step = "DETAIL";
    await this.setContact(phone, { state });
    return { replies: [`${draftWelcome(kind, said, brief)}${state.detail ? `\n${TOLD_ALREADY}` : ""}`], route: "draft-howto", force: true };
  }

  /** One message while the papers, details or language of a draft are awaited; null = he left it: the message goes the usual way. */
  private async draftTurn(phone: string, state: DraftState, text: string, now: Date, submit?: SubmitTalk): Promise<FrontReply | null> {
    const kind = talkKind(state);
    const howto = (replies: string[]): FrontReply => ({ replies, route: "draft-howto", force: true });
    const lang = readLang(text, state.step === "LANG");
    const done = saysDone(text) || isThanks(text);
    // "बस" ends the talk only where nothing was said yet; later it means "that is all".
    if (isClose(text) && !(done && state.step !== "PAPERS")) {
      await this.setContact(phone, { state: null });
      return { replies: [CLOSED_TEXT], route: "closed", force: true };
    }
    const bare = !lang && /^\s*\d\s*[.)।]?\s*$/.test(normDigits(text));
    if (isGreeting(text) || bare) {
      // What he has told already is not thrown away for a "hello" or a mistyped number; "मेनू" leaves it.
      if ((state.detail || state.noPapers || state.step === "LANG") && !/मेनू|menu|start|शुरू/i.test(text)) return howto(askNext(state).reply);
      await this.setContact(phone, { state: null });
      return null;
    }
    if (isThanks(text) && state.detail == null) return howto([WHEN_READY]);
    if (asksAllDrafts(text)) return howto([ALL_DRAFTS]);
    const no = text.trim().split(/\s+/).length <= 14 ? refusedDraft(text) : null;
    if (no) return howto([no]);
    const other = lang ? null : ordersAnother(text, kind);
    if (other?.usual) {
      await this.setContact(phone, { state: null });
      return null;
    }
    if (other) return this.startTalk(phone, other, text, now, { lang: state.lang });
    // The same order once more: what to send, once more.
    if (!lang && kind.id !== "amendment" && text.trim().split(/\s+/).length <= 4 && !/\d/.test(text) && wantsDeedMade(text)?.id === kind.id) return howto([draftWelcome(kind, state.lang)]);
    if (!lang && !done && asksInTalk(text)) {
      const a = await this.askedInTalk(phone, kind, text, now);
      if (a) return a;
    }
    const next: DraftState = { ...state, doc: kind.id === "other" ? (state.doc ?? null) : kind.id, at: now.getTime() };
    let noted = false;
    let finished = done;
    if (lang) {
      next.lang = lang;
      finished = true;
    } else if (state.step === "PAPERS" && kind.papers && saysNoPapers(text)) next.noPapers = true;
    else if (state.step === "MORE" && saysNoPapers(text)) finished = true;
    else if (!done && !(state.step === "DETAIL" && (saysNoPapers(text) || DONT_KNOW_WORDS.test(text)) && text.trim().split(/\s+/).length <= 4)) {
      next.detail = withDetail(state.detail, text);
      next.lang = state.lang ?? langInside(text);
      noted = true;
    }
    const ask = askNext(next, { done: finished, noted });
    if (ask.step === "go" && submit) {
      await this.setContact(phone, { state: null });
      return howto(await submit(next, state.note));
    }
    await this.setContact(phone, { state: { ...next, step: ask.step === "go" ? "MORE" : TALK_STEP[ask.step] } });
    return howto(ask.step === "go" ? askNext(next).reply : ask.reply);
  }

  /** "kharcha kitna lagega?", "kitne din lagenge?" while a draft is being talked over: answered, and the talk stays open. null = no answer: his words are a detail. */
  private async askedInTalk(phone: string, kind: DraftKind, text: string, now: Date): Promise<FrontReply | null> {
    // "daan patra ka kharch kitna": the document named, so the whole estimate; its last line leads back to the draft.
    const costOf = docCostAsked(text);
    if (costOf) return this.startDoc(phone, costOf, text, parseMoney(text), null);
    if (asksOffice(text)) {
      const s = await this.attendance.settings(this.orgId).catch(() => null);
      if (s) return { replies: [officeInfoText(s, "78984 75648"), GO_ON], route: "office-info", force: true };
    }
    if (costAsked(text)) return { replies: [await this.costInTalk(phone, kind, text, now), GO_ON], route: "draft-howto", force: true };
    if (!looksLikeQuestion(text)) return null;
    const a = await this.answerAll(phone, `${text} (${kind.hindi})`, now, { aside: true });
    if (a) return ANSWERED.has(a.route) ? { ...a, replies: [...a.replies, GO_ON] } : a;
    if (!/[?？]/.test(text)) return null;
    // A plain question without an answer here: the office's, never a line of the paper.
    await this.forwardQuestion(phone, `${text} (${kind.hindi})`, now);
    return { replies: [QUESTION_NOTED, GO_ON], route: "question-forwarded", force: true };
  }

  /** What this paper costs, in words, without leaving its talk. */
  async costInTalk(phone: string, kind: DraftKind, text: string, now = new Date()): Promise<string> {
    if (kind.id === "will" || kind.id === "reconveyance" || kind.id === "coownership") return fixedDocText(kind.id, await this.fees()).split("\n\n")[0]!;
    const a = await this.answerAll(phone, `${text} (${kind.hindi})`, now, { aside: true });
    if (a?.route === "law" && a.replies.length) return a.replies.join("\n");
    const doc = costDocOf(kind.hindi);
    return kind.group !== "deed"
      ? "इस कागज़ पर सरकारी खर्च हो तो ऑफिस बताएगा।"
      : doc && doc !== "other"
        ? `सरकारी खर्च संपत्ति की जगह और आकार से निकलता है। पूरा हिसाब अभी चाहिए तो लिखें: "${COST_DOC_HI[doc]} का खर्च"।`
        : "सरकारी खर्च ऑफिस कागज़ देख कर यहीं बताएगा।";
  }

  /**
   * The customer's question answered from the law book, in his language. null = not switched on for this number,
   * or the assistant was not reached: the usual flow answers. The owner asking on his own number (`owner`) gets
   * the same answer, but nothing is sent to the office for him. `aside` = other questions of the bot are open: an
   * answer in words, or none; no new row of questions is started.
   */
  async answerAll(phone: string, text: string, now = new Date(), { owner = false, aside = false }: { owner?: boolean; aside?: boolean } = {}): Promise<FrontReply | null> {
    if (!this.all || !answerAllFor(phone)) return null;
    // Nothing known of his language and typed in English letters ("sampada helpline number"): answered in them.
    const kept: Tongue = this.tongues?.of(phone) ?? "hi";
    const tongue: Tongue = kept === "hi" && /[a-z]{2}/i.test(text) && !/[\u0900-\u097f]/.test(text) ? (tongueOf(text) ?? "hinglish") : kept;
    if (asksWho(text)) return { replies: [whoIAm(tongue, owner)], route: "who", force: true };
    const learned = await this.questions?.learnedAnswer(text).catch(() => null);
    if (learned) return { replies: [learned], route: "learned", force: true };
    // His own office's address and hours: what his customers are told (they get it before they come here).
    if (owner && asksOffice(text) && !hasTaskInstruction(text, now)) return { replies: [await this.toolbox(phone, now).officeInfo()], route: "office-info", force: true };
    const a = await this.all.answer(phone, text, tongue, now.getTime(), { owner, onLook: async () => this.looking?.(phone) });
    if (!a) return null;
    const said = a.text ? [a.text] : [];
    if (aside && (a.act === "cost" || a.act === "draft" || a.act === "status")) return said.length ? { replies: said, route: "law", force: true } : null;
    const box = this.toolbox(phone, now);
    // The office still hears of those it can help (somebody abroad, a child's property, a loan to be cleared ...).
    const lead = owner || a.act === "ask" || a.act === "staff" ? null : faqAnswer(text)?.alert;
    if (lead) await this.outbox.alertOwners(`📞 WhatsApp नंबर ${fullPhone(phone)} ${lead}।`).catch(() => undefined);
    if (a.act === "none") return said.length ? { replies: said, route: "law", force: true } : null;
    // The owner's own staff, files and money, a draft or a customer's status: his assistant's part, not the book's.
    if (owner && a.act !== "ask" && a.act !== "cost" && a.act !== "office") return said.length ? { replies: said, route: "law", force: true } : null;
    if (a.act === "ask") {
      if (!owner) await this.forwardQuestion(phone, text, now);
      const none = owner ? NOT_FOUND : NOT_SURE;
      return { replies: !said.length ? [none] : a.missed ? [...said, none] : said, route: "law", force: true };
    }
    if (a.act === "cost" || a.act === "draft" || a.act === "staff") {
      const h = a.act === "cost" ? await box.startGuideline(text) : a.act === "draft" ? await this.draftAsked(phone, text, now, said.length > 0) : await box.talkToStaff("बात करना चाहते हैं");
      return { replies: [...said, ...h.replies], route: h.route as FrontRoute, force: true };
    }
    return { replies: [...said, a.act === "status" ? await box.myRequests() : await box.officeInfo()], route: a.act === "status" ? "status" : "office-info", force: true };
  }

  /** The assistant says "make its draft": the paper named in the question, else what every draft needs. */
  private async draftAsked(phone: string, text: string, now: Date, brief: boolean): Promise<FrontReply> {
    const kind = namedKind(text) ?? wantsDeedMade(text);
    if (kind && !kind.usual) return this.startTalk(phone, kind, tellsStory(text) ? kind.hindi : text, now, { brief });
    return { replies: [kind?.usual === "mortgage" ? LOAN_PAPERS : DRAFT_HOWTO], route: "draft-howto" };
  }

  /** The front door's own answers, as the assistant's tools (ai-chat.ts). */
  private toolbox(phone: string, now: Date): AiToolbox {
    return {
      costEstimate: async (amount) => registryCostText({ amount, guideline: null }, await this.fees()),
      faq: async (question) => {
        const f = faqAnswer(question);
        if (f?.alert) await this.outbox.alertOwners(`📞 WhatsApp नंबर ${fullPhone(phone)} ${f.alert}।`).catch(() => undefined);
        return f?.text ?? (await this.questions?.learnedAnswer(question).catch(() => null)) ?? null;
      },
      forwardQuestion: (question) => this.forwardQuestion(phone, question, now),
      startGuideline: async (said) => {
        // "50 लाख की रजिस्ट्री का खर्च": the amount said is kept as the consideration.
        const amount = parseMoney(said);
        const doc = costDocOf(said);
        if (doc && doc !== "registry") {
          const d = await this.startDoc(phone, doc, said, amount);
          return { replies: d.replies, route: d.route };
        }
        const g = await this.guideStart(phone, amount, said, amount != null || COST_WORDS.test(said));
        return { replies: g.replies, route: g.route };
      },
      startDraft: async (said) => (said ? this.draftAsked(phone, said, now, false) : { replies: [DRAFT_HOWTO], route: "draft-howto" }),
      myRequests: () => this.myRequests(phone),
      officeInfo: async () => {
        const s = await this.attendance.settings(this.orgId).catch(() => null);
        return s ? officeInfoText(s, "78984 75648") : "कार्यालय फ़ोन: 78984 75648";
      },
      talkToStaff: async (reason) => {
        await this.outbox.alertOwners(`📞 WhatsApp नंबर ${fullPhone(phone)} — ${reason}।`).catch(() => undefined);
        return { replies: [STAFF_REPLY], route: "staff" };
      },
    };
  }

  /** To the owner: numbered and kept (answered with "जवाब N ..."), else a plain alert. */
  private async forwardQuestion(phone: string, text: string, now: Date): Promise<void> {
    if (this.questions) {
      await this.questions.record(phone, text, now).catch(() => this.log.warn("question not recorded"));
      return;
    }
    if (this.questionAlertDue(phone, now)) {
      await this.outbox
        .alertOwners(`❓ WhatsApp नंबर ${fullPhone(phone)} का सवाल (बॉट जवाब नहीं दे पाया):\n"${redactForModel(text).slice(0, 300)}"`)
        .catch(() => undefined);
    }
  }

  /**
   * A question in the middle of the bot's own questions that does not answer them: "kya Sunday ko khula hai" when the
   * place was asked. Anything with an amount, a size, a place or a document in it is their answer.
   */
  private isAside(state: State, text: string): boolean {
    if (!state || state.mode === "done" || !looksLikeQuestion(text) || text.trim().split(/\s+/).length < 3) return false;
    if (/\d/.test(normDigits(text)) || parseMoney(text) !== null || costAsked(text) || readCostDoc(text) !== null || asksGuideline(text) || isClose(text) || DONT_KNOW_WORDS.test(text)) return false;
    const f = guideFacts(text);
    return !f.area && !f.type && !f.district && !placeNamed(text) && !RATE_ASKED.test(text);
  }

  private readonly questionAlerts = new Map<string, number>();
  /** One owner alert per number per 5 minutes, however many questions come. */
  private questionAlertDue(phone: string, now: Date): boolean {
    const last = this.questionAlerts.get(phone) ?? 0;
    if (now.getTime() - last < 5 * 60_000) return false;
    this.questionAlerts.set(phone, now.getTime());
    return true;
  }

  // ---------- call (menu 5) ----------
  /** Menu 5: buttons inside the 24h window (the customer just wrote), else numbered text. */
  private async callMenu(phone: string): Promise<FrontReply> {
    const n = this.callNumber()!;
    await this.setContact(phone, { state: { mode: "call", step: "CHOICE" } });
    const body = `📞 ऑफिस का नंबर: ${showNumber(n)}\nआप क्या चाहेंगे?`;
    if (process.env.WA_ACCESS_TOKEN) {
      const r = await this.outbox.post(phone, {
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: body },
          action: {
            buttons: [
              { type: "reply", reply: { id: "call:now", title: "मैं अभी कॉल करूँगा" } },
              { type: "reply", reply: { id: "call:back", title: "मुझे कॉल बैक करें" } },
            ],
          },
        },
      });
      if (r.ok) return { replies: [], route: "call" };
    }
    return { replies: [`${body}\n${CALL_CHOICE_TEXT}`], route: "call" };
  }

  /** A call button ("call:now" / "call:back"); null for other buttons. */
  async callButton(phone: string, id: string, now = new Date()): Promise<string[] | null> {
    if (!this.callNumber() || (id !== "call:now" && id !== "call:back")) return null;
    const r = await this.call(phone, { mode: "call", step: "CHOICE" }, id === "call:now" ? "1" : "2", now);
    return r.replies;
  }

  private async call(phone: string, state: Extract<NonNullable<State>, { mode: "call" | "callback" }>, text: string, now: Date): Promise<FrontReply> {
    const v = normDigits(text).trim();
    const n = this.callNumber();
    if (state.mode === "call") {
      if (/^1[.)]?$|अभी कॉल|abhi call|मैं कॉल|main call|now/i.test(v) && n) {
        await this.setContact(phone, { state: null });
        const open = await this.isOpen(now);
        return {
          replies: [`📞 कृपया ${showNumber(n)} पर कॉल करें।${open ? "" : `\nऑफिस अभी बंद है — ${whenHi(await this.opening(now), now)} के बाद कॉल करें।`}`],
          route: "call",
        };
      }
      if (/^2[.)]?$|कॉल ?बैक|call ?back|मुझे कॉल|mujhe call/i.test(v)) {
        await this.setContact(phone, { state: { mode: "callback", step: "WHEN" } });
        return { replies: [CALLBACK_WHEN_ASK], route: "callback" };
      }
      return { replies: [`कृपया 1 या 2 लिखें:\n${CALL_CHOICE_TEXT}`], route: "call" };
    }
    if (state.step === "WHEN") {
      let at: Date | null = null;
      if (!saysAsap(v)) {
        at = parseDue(v, now);
        // "9 बजे रात" / "7 बजे शाम": evening hours.
        if (at && /रात|raat|शाम|shaam|sham|evening|night/i.test(v) && Number(at.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false })) < 12) {
          at = new Date(at.getTime() + 12 * 3600 * 1000);
        }
        if (!at) return { replies: ['समय समझ नहीं आया। जैसे "आज 4 बजे", "कल सुबह" लिखें, या "अभी" लिखें।'], route: "callback" };
        if (at < now) at = null;
      }
      await this.setContact(phone, { state: { mode: "callback", step: "PURPOSE", at: at?.toISOString() ?? null, atText: saysAsap(v) ? null : v.slice(0, 100) } });
      return { replies: [CALLBACK_PURPOSE_ASK], route: "callback" };
    }
    // PURPOSE
    if (v.length < 2) return { replies: [CALLBACK_PURPOSE_ASK], route: "callback" };
    let at = state.at ? new Date(state.at) : null;
    const { hours, holidays } = await this.hours();
    let when: string;
    if (!at) {
      when = inOfficeHours(now, hours, holidays)
        ? "स्टाफ जल्द आपको कॉल करेगा।"
        : `ऑफिस अभी बंद है (समय ${hours.startTime}–${hours.endTime})। आपको ${whenHi(nextOpening(now, hours, holidays), now)} के बाद कॉल आएगा।`;
    } else if (!inOfficeHours(at, hours, holidays)) {
      at = nextOpening(at, hours, holidays);
      when = `यह समय ऑफिस के समय (${hours.startTime}–${hours.endTime}) से बाहर है — आपको ${whenHi(at, now)} के बाद कॉल आएगा।`;
    } else when = `आपको ${whenHi(at, now)} के आसपास कॉल आएगा।`;
    const cb = await this.callbacks.create({ phone, preferredAt: at, preferredText: state.atText, purpose: v, source: "whatsapp" });
    await this.setContact(phone, { state: null });
    return { replies: [`✅ कॉल बैक दर्ज हो गया (नंबर ${cb.number})।\n${when}`], route: "callback" };
  }

  /** One message inside the geo tag's talk. undefined: a question or "cancel", for the usual answers; null: he has left it. */
  private async geoTagTurn(phone: string, state: Extract<NonNullable<State>, { mode: "geotag" }>, text: string, now: Date): Promise<FrontReply | null | undefined> {
    if (state.step === "PAY") return this.geoMoneyTurn(phone, state, text, now);
    if (isClose(text)) return undefined;
    if (state.step === "PLACE" && isPin(text)) return this.geoTag(phone, state, text, now);
    const bareNo = /^\s*\d{1,2}\s*[.)।]?\s*$/.test(normDigits(text));
    const another = !GEO.test(text) && /रजिस्ट्री|registr[iy]|ड्राफ्ट|draft|गाइडलाइन|guideline/i.test(text) && (COST_WORDS.test(text) || looksLikeQuestion(text));
    if (now.getTime() - state.at > TALK_MS || isGreeting(text) || another || (bareNo && state.step === "PLACE")) {
      await this.setContact(phone, { state: null });
      return null;
    }
    if (/कितन|kitn|शुल्क|फ़?ीस|(?<![a-z])fees?(?![a-z])|चार्ज|charge/i.test(text) && text.trim().split(/\s+/).length <= 8) {
      return { replies: [`${geoTagFee()}\n${state.step === "WHEN" ? GEO_WHEN_ASK : GEO_PLACE_ASK}`], route: "geotag", force: true };
    }
    return looksLikeQuestion(text) ? undefined : this.geoTag(phone, state, text, now);
  }

  /** The property's place, then the day; the office gets it as a call-back with its number. */
  private async geoTag(phone: string, state: Exclude<Extract<NonNullable<State>, { mode: "geotag" }>, GeoMoney> | null, text: string, now: Date): Promise<FrontReply> {
    const v = text.replace(/\s+/g, " ").trim();
    if (state?.step === "WHEN") {
      if (v.length < 2) return { replies: [GEO_WHEN_ASK], route: "geotag" };
      const at = parseDue(normDigits(v), now);
      const purpose = `जियो-टैग (₹${geoTagConfig().fee}): ${state.place}`;
      const cb = await this.callbacks.create({ phone, staffPhone: geoTagConfig().contact, preferredAt: at && at > now ? at : null, preferredText: v.slice(0, 100), purpose, source: "whatsapp" });
      const money: GeoMoney = { mode: "geotag", step: "PAY", at: now.getTime(), place: state.place, number: cb.number };
      const ways = await this.geoWays();
      await this.setContact(phone, { state: ways ? money : null });
      return { replies: await this.geoAsk(phone, money, ways, geoTagDone(cb.number, state.place, v.slice(0, 100))), route: "geotag", force: true };
    }
    const place = state ? v : geoPlaceIn(text);
    if (!place || place.length < 3) {
      await this.setContact(phone, { state: { mode: "geotag", step: "PLACE", at: now.getTime() } });
      return { replies: [geoTagStart()], route: "geotag", force: true };
    }
    const where = geoTagAt(place);
    if (where !== "town") {
      await this.setContact(phone, { state: null });
      if (where === "district") await this.outbox.alertOwners(`📍 WhatsApp नंबर ${fullPhone(phone)} जियो-टैग करवाना चाहते हैं। जगह ग्वालियर शहर के बाहर है: ${place.slice(0, 200)}`).catch(() => undefined);
      return { replies: [geoTagNotHere(where)], route: "geotag", force: true };
    }
    await this.setContact(phone, { state: { mode: "geotag", step: "WHEN", at: now.getTime(), place: place.slice(0, 300) } });
    return { replies: [state ? GEO_WHEN_ASK : `${geoTagStart(place)}\n\n${GEO_WHEN_ASK}`], route: "geotag", force: true };
  }

  // The geo tag is paid online only: the QR goes with the request's number. The bot never says that the money has come;
  // the owner is told what the customer says, and looks into his account.

  /** The office's UPI ID as for a draft, with the geo tag's price; null while the owner has given none. */
  private async geoWays(): Promise<DraftPay | null> {
    const p = await this.pay?.settings().catch(() => null);
    return p?.upi ? { ...p, price: geoTagConfig().fee } : null;
  }

  /** `first` with the QR above it; what is still to be sent as text when the picture did not go. */
  private async geoAsk(phone: string, s: GeoMoney, p: DraftPay | null, first = ""): Promise<string[]> {
    if (!p?.upi) return [first];
    const words = (qr: boolean) => [first, geoPayWays(p.upi!, p.payee, qr)].filter(Boolean).join("\n\n");
    const qr = qrPng(upiUrl(p, String(s.number), `Geo tag ${s.number}`));
    return (await this.outbox.sendPicture(phone, qr, "image/png", "upi-qr.png", words(true)).catch(() => false)) ? [] : [words(false)];
  }

  /** null: not about it, for the usual answers (it stays open for a day). */
  private async geoMoneyTurn(phone: string, s: GeoMoney, text: string, now: Date): Promise<FrontReply | null> {
    if (now.getTime() - s.at > TALK_MS || isClose(text)) {
      await this.setContact(phone, { state: null });
      return null;
    }
    const say = (replies: string[]): FrontReply => ({ replies, route: "geotag", force: true });
    if (isPin(text)) {
      const pin = geoPinAlert(s.number, fullPhone(phone), text.trim().slice(0, 300));
      await this.outbox.alertOwners(pin).catch(() => 0);
      await this.outbox.deliverDirect(`91${geoTagConfig().contact}`, pin, null).catch(() => null);
      return say([GEO_PIN_THANKS]);
    }
    const paid = readsPaid(text, now, true);
    if (paid) return say(await this.geoPaid(phone, s, paid.utr, null));
    return asksHowToPay(text) ? say(await this.geoAsk(phone, s, await this.geoWays())) : null;
  }

  /** A photo from somebody who has just been given the QR of a geo tag: his payment's screenshot. null = not awaited. */
  async geoPhoto(phone: string, file: IncomingFile, caption: string, now = new Date()): Promise<string[] | null> {
    const s = ((await this.prisma.waContact.findUnique({ where: { phone } }))?.state as State) ?? null;
    if (s?.mode !== "geotag" || s.step !== "PAY" || now.getTime() - s.at > TALK_MS) return null;
    const paid = readsPaid(caption, now);
    if (!file.mime.startsWith("image/") && !paid) return null;
    return this.geoPaid(phone, s, paid?.utr ?? null, file);
  }

  private async geoPaid(phone: string, s: GeoMoney, utr: string | null, file: IncomingFile | null): Promise<string[]> {
    const text = geoPaidAlert(s.number, s.place, fullPhone(phone), utr, !!file);
    if (file) {
      let seen = 0;
      for (const to of await this.outbox.ownerNumbers(this.orgId)) if (await this.outbox.sendPicture(to, file.buf, file.mime, "payment.jpg", text).catch(() => false)) seen++;
      if (!seen) await this.outbox.alertOwners(geoPaidAlert(s.number, s.place, fullPhone(phone), utr, false)).catch(() => 0);
      await deleteMedia(file.key).catch(() => this.log.warn("payment picture not deleted"));
    } else await this.outbox.alertOwners(text).catch(() => 0);
    await this.setContact(phone, { state: null });
    this.log.log(`geo tag ${s.number}: customer says paid (${file ? "picture" : utr ? "number" : "words"})`);
    return [GEO_PAID_THANKS];
  }

  private async hours() {
    const s = await this.attendance.settings(this.orgId);
    const holidays = (await this.attendance.holidays(this.orgId)).map((h) => h.date);
    return { hours: s, holidays };
  }
  private async isOpen(now: Date) {
    const { hours, holidays } = await this.hours();
    return inOfficeHours(now, hours, holidays);
  }
  private async opening(now: Date) {
    const { hours, holidays } = await this.hours();
    return nextOpening(now, hours, holidays);
  }

  /** A file while the cost questions are open: read the registry, quote with the guideline value, delete the file. */
  async handleDocument(phone: string, file: IncomingFile): Promise<FrontReply | null> {
    const c = await this.prisma.waContact.findUnique({ where: { phone } });
    const state = (c?.state as State) ?? null;
    if (state?.mode !== "cost" && state?.mode !== "guide") return null;
    const deed = await this.extractor.extract(file.buf, file.mime).catch(() => null);
    // Not part of any request: the customer's file is not kept.
    await deleteMedia(file.key).catch(() => this.log.warn(`cost: uploaded file not deleted (${maskPhone(phone)})`));
    const g = deed?.property ? await this.guideline.lookup(deed.property, { owners: deed.buyers?.length }).catch(() => null) : null;
    const amount = state.amount ?? null;
    // A gift, release or lease: the value from the paper, and only that document's own questions.
    if (state.mode === "guide" && state.deed) {
      const turn = guideNext(g ? { ...state, paper: { value: g.marketValue, urban: g.stamp.sdPct >= 0.095 } } : state, await this.fees());
      const r = await this.guideTurn(phone, turn, null, state.deed);
      return g ? r : { ...r, replies: ["इस दस्तावेज़ से गाइडलाइन अपने-आप नहीं मिल पाई।", ...r.replies] };
    }
    if (!g) {
      // Not read from the file: value it by the questions instead (place, type, area), like the calculator.
      const g = await this.guideStart(phone, amount, "", true);
      return { ...g, replies: ["इस दस्तावेज़ से गाइडलाइन अपने-आप नहीं मिल पाई।", ...g.replies] };
    }
    const guideline = { value: g.marketValue, sdPct: g.stamp.sdPct };
    await this.setContact(phone, { state: amount ? null : { mode: "cost", step: "AMOUNT", guideline } });
    const fees = await this.fees();
    return {
      replies: [
        registryCostText({ amount, guideline }, fees),
        ...(amount ? [] : ["रजिस्ट्री गाइडलाइन से ज़्यादा राशि पर होगी तो वह राशि लिखें, अनुमान उसी पर बता देंगे।"]),
      ],
      route: "cost",
      force: true,
    };
  }

  /** An amount: "25 लाख", "25,00,000", or a bare 5..999 (lakh). Menu digits 1-4 are not. */
  private amountLike(text: string): boolean {
    if (parseMoney(text) !== null) return true;
    const bare = normDigits(text).trim().match(/^(\d{1,3}(?:\.\d+)?)\s*[.)।]?$/);
    return !!bare && Number(bare[1]) > 4;
  }

  /** After "not found": the property already described, with the place this message names; null = it names none. */
  private placeAgain(missed: GuideState, text: string): GuideState | null {
    const choice = parseMenuChoice(text, !!this.callNumber());
    if ((choice !== null && choice !== 2) || isGreeting(text) || isThanks(text) || isClose(text) || isOfficeInfo(text) || docCostAsked(text) || wantsDeedMade(text) || faqAnswer(text)) return null;
    const f = guideFacts(text);
    const at = placeNamed(text) ?? (f.name && (f.ward || f.district) ? { name: f.name, ward: f.ward, district: f.district } : null);
    return at && mergeFacts({ ...missed, ...at, step: "NAME" }, f);
  }

  private async cost(phone: string, state: Extract<NonNullable<State>, { mode: "cost" }>, text: string): Promise<FrontReply> {
    const fees = await this.fees();
    const amount = parseMoney(text);
    if (state.step === "KIND") {
      const doc = readCostDoc(text);
      if (doc && doc !== "registry") return this.startDoc(phone, doc, text, amount);
      // "60 लाख की रजिस्ट्री": an amount means a registry.
      if (amount) return this.costEstimate(phone, state, amount, text, fees);
      if (this.wantsGuideline(text)) return this.guideStart(phone, null, text, doc === "registry");
      if (!doc) return { replies: [COST_KIND_ASK], route: "cost", force: true };
      return this.guideStart(phone, null, text, true);
    }
    // Waiting for the amount: never silent.
    if (!amount && this.wantsGuideline(text)) return this.guideStart(phone, state.amount ?? null, text);
    // A bare "20" for the amount of a property means 20 लाख (said so in the answer).
    const bare = normDigits(text).trim().match(/^(\d{1,3}(?:\.\d+)?)\s*[.)।]?$/);
    if (!amount && bare && Number(bare[1]) > 0) {
      const lakh = Math.round(Number(bare[1]) * 1e5);
      const r = await this.costEstimate(phone, state, lakh, text, fees);
      return { ...r, replies: [`(₹${Number(bare[1])} लाख माना है — अलग राशि हो तो पूरी लिखें, जैसे 20,50,000)`, ...r.replies] };
    }
    if (!amount) return { replies: [COST_AMOUNT_UNCLEAR], route: "cost", force: true };
    return this.costEstimate(phone, state, amount, text, fees);
  }

  /**
   * The estimate for an amount. A guideline asked in words (colony / ward /
   * area) is not guessed: the customer is asked for the old registry, and the
   * amount is kept so the estimate from that file uses it.
   */
  private async costEstimate(
    phone: string,
    state: Extract<NonNullable<State>, { mode: "cost" }>,
    amount: number,
    text: string,
    fees: WaOfficeFees,
  ): Promise<FrontReply> {
    const guideline = state.guideline ?? null;
    // Like the office calculator: no guideline value yet -> value the property first (place, type,
    // area ...), keeping the amount as the consideration. Never a cost on the amount alone.
    if (!guideline && !state.guideTried) return this.guideStart(phone, amount, text, true);
    await this.setContact(phone, { state: null });
    return { replies: [registryCostText({ amount, guideline }, fees)], route: "cost", force: true };
  }

  // ---------- guideline by the office calculator ----------
  /** Guideline words with something to work on (a locality, ward or area). */
  private wantsGuideline(text: string): boolean {
    if (!asksGuideline(text)) return false;
    // "guideline kya hai" names the guideline itself: ask for the locality.
    if (/guide\s*line|गाइड\s*लाइन/i.test(text)) return true;
    const f = guideFacts(text);
    return !!(f.name || f.ward || f.area);
  }

  /** `at` = the words to read the place from, when the message has others that could be taken for one. */
  private async guideStart(phone: string, amount: number | null, text: string, forCost = false, deed: GuideDeed | null = null, at = text): Promise<FrontReply> {
    const own = deed ? { deed, ...(deed === "lease" ? { lease: leaseFacts(text) } : { kin: kinFacts(text) }) } : {};
    const g = mergeFacts({ mode: "guide", step: "NAME", amount, forCost, amountAsked: amount != null, ...own }, guideFacts(deed ? withoutDoc(at) : at));
    const turn = guideNext(g, await this.fees());
    // "33 लाख की रजिस्ट्री": say the amount was noted before asking the place.
    if (forCost && !deed && amount && turn.state?.step === "NAME") turn.replies = [`✅ राशि ₹${inr(amount)} नोट कर ली। ${turn.replies[0]}`, ...turn.replies.slice(1)];
    return this.guideTurn(phone, turn, amount, deed);
  }

  private async guide(phone: string, state: GuideState, text: string): Promise<FrontReply> {
    const turn = guideReply(state, text, await this.fees());
    // The amount may have come with this answer (a cost question): keep it for the no-row fallback too.
    const amount = turn.state?.amount ?? state.amount ?? (state.forCost ? parseMoney(text) : null);
    return this.guideTurn(phone, turn, amount, state.deed ?? null);
  }

  // ---------- every other document's cost ----------
  /** `open` = the registry questions already going on: the same property is kept for the other document. */
  private async startDoc(phone: string, doc: CostDoc, text: string, amount: number | null, open: GuideState | null = null): Promise<FrontReply> {
    if (doc === "registry") return this.guideStart(phone, amount, text, true);
    if (doc === "loan") return this.loan(phone, { mode: "loan", deed: readLoanDeed(text, false), amount, urban: readLoanPlace(text, false) }, null);
    if (doc === "gift" && shareOfOther(text)) {
      const r = await this.guideStart(phone, null, text, true, doc, withoutShare(text));
      return { ...r, replies: [SHARE_OF_OTHER, ...r.replies] };
    }
    if (isGuideDeed(doc)) {
      if (!open) return this.guideStart(phone, null, text, true, doc);
      const g: GuideState = { ...open, deed: doc, kin: kinFacts(text), amount: null, lease: doc === "lease" ? leaseFacts(text) : null };
      return this.guideTurn(phone, guideNext(g, await this.fees()), null, doc);
    }
    const reply = fixedDocText(doc, await this.fees());
    await this.answered(phone, doc, reply);
    return { replies: [reply], route: "cost", force: true };
  }

  /** `text` = the answer to its open question; null = just started. */
  private async loan(phone: string, state: Extract<NonNullable<State>, { mode: "loan" }>, text: string | null, now = new Date()): Promise<FrontReply> {
    let { deed, amount, urban = null } = state;
    let head: string | null = null;
    if (text !== null) {
      if (!deed) {
        deed = readLoanDeed(text);
        amount = parseMoney(text) ?? amount;
        urban = readLoanPlace(text, false) ?? urban;
        if (!deed) head = "समझ नहीं आया।";
      } else if (deed === "mortgagePossession" && urban == null) {
        const money = parseMoney(text);
        urban = readLoanPlace(text);
        amount = money ?? amount;
        if (urban == null) head = money ? `✅ रकम ₹${inr(money)} नोट कर ली।` : "समझ नहीं आया।";
      } else {
        const a = readLoanAmount(text);
        amount = a?.amount ?? null;
        head = !a ? "राशि समझ नहीं आई।" : a.lakh ? `(₹${a.amount / 1e5} लाख माना है। अलग राशि हो तो पूरी लिखें, जैसे 20,50,000)` : null;
      }
    }
    const said = head ? [head] : [];
    // With possession the stamp is a registry's: more inside a nagar nigam / nagar palika than in a village.
    const place = deed === "mortgagePossession" && urban == null;
    if (!deed || !amount || place) {
      await this.setContact(phone, { state: { mode: "loan", deed, amount, urban } });
      return { replies: [[...said, !deed ? LOAN_ASK : place ? LOAN_PLACE_ASK : loanAmountAsk(deed)].join(" ")], route: "cost", force: true };
    }
    const reply = loanText(deed, amount, await this.fees(), urban);
    await this.answered(phone, "loan", reply, { loan: { deed, amount, urban } }, now);
    return { replies: [...said, reply], route: "cost", force: true };
  }

  /** Keeps the answered cost for a while: a change to it, its draft, and the staff's note come from here. */
  private async answered(phone: string, doc: CostDoc, reply: string, more: { guide?: GuideState | null; loan?: LoanSum | null } = {}, now = new Date()): Promise<void> {
    await this.setContact(phone, { state: { mode: "done", at: now.getTime(), doc, note: noteOf("WhatsApp बॉट का हिसाब", reply, now), ...more } });
  }

  /** The message after an answered cost: "1" / "बनवाना है" starts its draft, a changed fact works it out again; null = a new message. */
  private async afterAnswer(phone: string, state: Extract<NonNullable<State>, { mode: "done" }>, text: string, now: Date): Promise<FrontReply | null> {
    if (now.getTime() - state.at > DONE_MS || isGreeting(text) || isThanks(text) || isClose(text)) return null;
    const bare = /^\s*(\d{1,2})\s*[.)।]?\s*$/.exec(normDigits(text))?.[1];
    // "हाँ" answers the last line of the estimate ("... ड्राफ्ट बनवाना हो तो 1 लिखें").
    if (bare === "1" || /^\s*(?:जी\s*)?(?:हाँ|हां|हा|haan|han|haa|yes|जी|ji)(?:\s*(?:जी|ji))?[\s.!।]*$/i.test(text)) return this.draftFor(phone, state);
    if (bare) return null;
    const named = costDocOf(text);
    if (wantsThisOne(text) && (!named || named === state.doc)) return this.draftFor(phone, state);
    const choice = parseMenuChoice(text, !!this.callNumber());
    if (choice !== null && choice > 2) return null;
    if (state.loan) {
      const amount = parseMoney(text) ?? state.loan.amount;
      const said = readLoanPlace(text, false);
      const urban = said ?? state.loan.urban ?? null;
      // "नगर निगम में है" after a mortgage with possession is its place, not the nigam's own mortgage.
      const place = state.loan.deed === "mortgagePossession" && said !== null && named !== "loan";
      const deed = place ? state.loan.deed : (readLoanDeed(text, false) ?? state.loan.deed);
      if (deed === state.loan.deed && amount === state.loan.amount && (deed !== "mortgagePossession" || urban === (state.loan.urban ?? null))) return null;
      return this.loan(phone, { mode: "loan", deed, amount, urban }, null, now);
    }
    const g = state.guide;
    if (!g) return null;
    const fees = await this.fees();
    // "इसी का दान पत्र करें तो?": the same property, another document.
    if (named && named !== state.doc && (named === "registry" || isGuideDeed(named)) && g.sno && g.type) {
      const f = guideFacts(withoutDoc(text));
      if (f.name || f.ward || f.district) return null;
      const deed = named === "registry" ? null : named;
      const next: GuideState = { ...g, deed, kin: kinFacts(text), forCost: true, amount: parseMoney(text), amountAsked: parseMoney(text) != null, lease: deed === "lease" ? leaseFacts(text) : null };
      return this.guideTurn(phone, guideNext(next, fees), next.amount, deed);
    }
    const turn = faqAnswer(text) ? null : guideAgain(g, text, fees);
    return turn && (turn.state || turn.outcome === "answered") ? this.guideTurn(phone, turn, turn.state?.amount ?? null, g.deed ?? null) : null;
  }

  /** The draft of the document just worked out: its papers, with the estimate kept for the staff. */
  private async draftFor(phone: string, state: Extract<NonNullable<State>, { mode: "done" }>): Promise<FrontReply> {
    const usual = state.doc === "registry" || state.doc === "loan";
    const kind = usual || state.doc === "other" ? null : namedKind(COST_DOC_HI[state.doc]);
    if (!usual && !kind) return { replies: [DRAFT_HOWTO], route: "draft-howto", force: true };
    await this.setContact(phone, { state: { mode: "draft", step: kind && !kind.papers ? "DETAIL" : "PAPERS", requested: COST_DOC_HI[state.doc], doc: kind?.id, detail: null, usual, note: state.note, at: Date.now() } });
    return { replies: [kind ? draftWelcome(kind) : state.doc === "loan" ? LOAN_PAPERS : DRAFT_HOWTO], route: "draft-howto", force: true };
  }

  // ---------- from the calculator app ----------
  /** The app's message while a request is still being filled in: its cost, and how to go on. Null = not from the app. */
  async appWhileBusy(phone: string, text: string): Promise<string[] | null> {
    const app = readAppMessage(text);
    return app && [(await this.appSum(app, await this.fees())).reply, 'आपका एक अनुरोध पहले से चल रहा है। उसी को पूरा करना हो तो ऊपर पूछी गई जानकारी भेजें। यह नया शुरू करना हो तो पहले "रद्द" लिखें, फिर ऐप से दोबारा भेजें।'];
  }

  /** The app's code read: the same sum worked out here, then only the papers are asked. */
  private async fromApp(phone: string, app: AppMessage, now: Date): Promise<FrontReply> {
    const { doc, lines, reply } = await this.appSum(app, await this.fees());
    const sum = lines.filter((l) => l !== advocateFees(null)); // for the office itself
    const note = noteOf("ऐप का हिसाब", sum.join("\n"), now);
    const usual = doc === "registry" || doc === "loan";
    const kind = usual ? null : namedKind(COST_DOC_HI[doc]);
    await this.setContact(phone, { state: { mode: "draft", step: kind && !kind.papers ? "DETAIL" : "PAPERS", requested: COST_DOC_HI[doc], doc: kind?.id, detail: null, usual, note, at: now.getTime() } });
    await this.outbox.alertOwners(`📲 ऐप से नया ग्राहक (${COST_DOC_HI[doc]}): ${fullPhone(phone)}\n${sum.join("\n").replace(/\*/g, "")}`).catch(() => undefined);
    this.log.log(`from the app: ${doc}`);
    return { replies: [reply, kind ? draftWelcome(kind) : doc === "loan" ? LOAN_PAPERS : APP_PAPERS], route: "draft-howto", force: true };
  }

  /** The short answer to the app's message: the place, the property and the same total as on the customer's screen. */
  private async appSum(app: AppMessage, fees: WaOfficeFees): Promise<{ doc: CostDoc; lines: string[]; reply: string }> {
    let doc: CostDoc;
    let lines: string[];
    if (app.kind === "property") {
      const g = app.state;
      doc = g.deed ?? "registry";
      const turn = guideNext(g, fees);
      // A row without that rate (the app would not offer it): the property is kept, the figure left to the office.
      const sum = turn.sum ?? null;
      const name = doc === "registry" ? ` (${g.buyer === "woman" ? "महिला के नाम" : g.buyer === "both" ? "दोनों के नाम" : "पुरुष के नाम"})` : "";
      lines = [
        `📍 ${rowLabel(app.entry).replace(/^क्र\. \d+ — /, "").replace(/ — भूखण्ड.*$/, "")}, ${districtByKey(g.district)?.hi ?? "ग्वालियर"}`,
        `${doc === "registry" ? "" : `${COST_DOC_HI[doc]}: `}${propertyHi(g, app.entry)}`,
        ...(g.deed === "gift" || g.deed === "release" ? [kinHi(g.kin)] : []),
        ...(g.deed === "lease" ? [leaseHi(g.lease!)] : []),
        ...(sum?.value ? [`गाइडलाइन मूल्य: ₹${inr(sum.value)}`] : []),
        ...(g.amount && !g.deed ? [`सौदे की राशि: ₹${inr(g.amount)}${sum && g.amount < sum.value ? " (गाइडलाइन से कम, शुल्क गाइडलाइन पर)" : ""}`] : []),
        ...(sum ? [`*कुल सरकारी खर्च${name}: ₹${inr(g.buyer === "woman" ? sum.woman : sum.total)}*`, advocateFees(sum.fee)] : ["सरकारी खर्च ऑफिस बताएगा।"]),
      ];
    } else {
      doc = app.kind;
      const text = app.kind === "loan" ? loanText(app.deed, app.amount, fees, app.urban) : fixedDocText(app.kind, fees);
      lines = text.split("\n\n")[0]!.replace(/^📋 /, "").split("\n");
    }
    return { doc, lines, reply: ["✅ ऐप से आपका हिसाब मिल गया।", "", ...lines].join("\n") };
  }

  /**
   * Saves the next question's state. Without a value (no row, a house / shop ...)
   * the amount estimate is still given and a registry PDF sent next is used.
   */
  private async guideTurn(phone: string, turn: GuideTurn, amount: number | null, deed: GuideDeed | null = null): Promise<FrontReply> {
    let replies = turn.replies;
    if (turn.state) await this.setContact(phone, { state: turn.state });
    else if (turn.outcome === "answered") await this.answered(phone, turn.done?.deed ?? "registry", turn.replies.at(-1)!, { guide: turn.done ?? null });
    else if (deed && !turn.missed) await this.setContact(phone, { state: null });
    else {
      // The place was not found: its other spelling goes on with the same property, an amount gives only a rough figure.
      await this.setContact(phone, { state: { mode: "cost", step: "AMOUNT", guideline: null, amount, guideTried: true, ...(turn.missed ? { missed: turn.missed } : {}) } });
      if (amount && !deed) replies = [registryCostText({ amount, guideline: null }, await this.fees()), ...replies];
    }
    this.log.log(`guideline chat step=${turn.state?.step ?? "-"} outcome=${turn.outcome ?? "asking"}`);
    return { replies, route: "cost", force: true };
  }

  /** This number's own requests only (menu 3); with `ref`, just that one or null. */
  private async myRequests(phone: string, ref?: string): Promise<string> {
    const rows = await this.prisma.draftIntake.findMany({
      where: { ...(this.orgId ? { organizationId: this.orgId } : {}), phone, status: "SUBMITTED" },
      orderBy: { createdAt: "desc" },
      take: ref ? 50 : 3,
      select: { id: true, workStatus: true, phone: true, data: true },
    });
    const mine = rows.filter((r) => r.phone === phone);
    const line = (r: { id: string; workStatus: string | null; data?: unknown }) => {
      const pay = (r.data as { draftPay?: PayState } | null | undefined)?.draftPay;
      if (pay && waitsForMoney(pay)) return waitingLine(r.id.slice(-6).toUpperCase(), pay.price);
      return `अनुरोध ${r.id.slice(-6).toUpperCase()} — ${STATUS_PHRASE[r.workStatus ?? "NEW"] ?? STATUS_PHRASE.NEW}`;
    };
    if (ref) {
      const hit = mine.find((r) => r.id.slice(-6).toUpperCase() === ref.toUpperCase());
      return hit ? line(hit) : "";
    }
    if (!mine.length) return 'इस नंबर से अभी कोई अनुरोध दर्ज नहीं है। नया ड्राफ्ट बनवाने के लिए "1" लिखें।';
    return ["आपके अनुरोध:", ...mine.map(line)].join("\n");
  }

  // ---------- office fees (owner-editable) ----------
  async fees(orgId = this.orgId): Promise<WaOfficeFees> {
    const row = orgId ? await this.prisma.waOfficeFeeConfig.findUnique({ where: { organizationId: orgId } }).catch(() => null) : null;
    const parsed = WaOfficeFees.safeParse(row?.config);
    return parsed.success ? parsed.data : DEFAULT_OFFICE_FEES;
  }

  private async setContact(phone: string, data: Record<string, unknown>): Promise<void> {
    await this.prisma.waContact.upsert({
      where: { phone },
      create: { phone, lastInboundAt: new Date(), ...(data as any) },
      update: data as any,
    });
  }
}
