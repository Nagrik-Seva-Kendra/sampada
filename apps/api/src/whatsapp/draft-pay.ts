/**
 * Money for a draft (the owner, 26-12-2026: 99 rupees for each). When he releases a draft, its customer is first
 * asked for the fee: by UPI (QR, link, ID) or into the bank. The file goes when the owner writes that the money has
 * come; "ड्राफ्ट AB12CD मुफ़्त भेजो" sends one without it. Until he has written his UPI ID nobody is asked anything.
 * Pure: settings, commands, words, the QR and the open page (draft-pay.spec.ts). Nothing here moves money.
 */
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import qrcode from "qrcode-generator";
import { maskIdNumbers } from "@sampada/shared";
import { OFFICE_ADDRESS } from "./chat-words.js";
import { normDigits } from "./intake-rules.js";

export interface DraftPay {
  on: boolean;
  /** Rupees for one draft. */
  price: number;
  /** The office's UPI ID; without one nothing is asked. */
  upi: string | null;
  /** The office's name, given to the UPI app while the real one is not known. */
  name: string;
  /** The name UPI apps show for this ID (the account holder's), as the owner wrote it: customers are told it beforehand. */
  payee: string | null;
  /** Account details as the owner wrote them, for those who pay at a bank. */
  bank: string | null;
}
export const DRAFT_PRICE = 99;
export const PAY_NAME = "Nagrik Seva Kendra";
export const NO_PAY: DraftPay = { on: true, price: DRAFT_PRICE, upi: null, name: PAY_NAME, payee: null, bank: null };
/** Asked for only when it is on and there is an ID to pay to. */
export const asksMoney = (p: DraftPay): boolean => p.on && p.price > 0 && !!p.upi;

/** On a request (DraftIntake.data.draftPay): asked → said by the customer → paid (the owner saw it), or let go free. */
export interface PayState {
  status: "ASKED" | "SAID" | "PAID" | "FREE";
  price: number;
  askedAt?: string;
  /** When the QR and the ways to pay reached him; missing = his 24 hours were over, they go when he writes. */
  sentAt?: string | null;
  saidAt?: string;
  utr?: string | null;
  at?: string;
}
/** Digits as 0-9 and one spelling of फ़ / ड़ (two exist). */
const plain = (s: string): string => normDigits(s).normalize("NFC").trim();
export const waitsForMoney = (s: PayState | null | undefined): boolean => s?.status === "ASKED" || s?.status === "SAID";

const UPI_ID = /^[a-z0-9][a-z0-9._-]{1,99}@[a-z][a-z0-9]{1,30}$/i;
/** "name@bank": an e-mail address has a dot after the @ and is none. */
export const isUpiId = (s: string): boolean => UPI_ID.test(s);

const PAYEE = /^[\p{L}\p{M}][\p{L}\p{M}\d .,&'()/-]{1,78}$/u; // "RAMESH KUMAR S/O MOHAN LAL" is how some banks keep it
/** Settings as stored; anything odd falls back to "nothing is asked". */
export function readDraftPay(raw: unknown): DraftPay {
  const r = (raw ?? {}) as Record<string, unknown>;
  const price = Number(r.price);
  return {
    on: r.on !== false,
    price: Number.isInteger(price) && price > 0 && price <= 9999 ? price : DRAFT_PRICE,
    upi: typeof r.upi === "string" && isUpiId(r.upi) ? r.upi : null,
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 60) : PAY_NAME,
    payee: typeof r.payee === "string" && PAYEE.test(r.payee.trim()) ? r.payee.trim() : null,
    bank: typeof r.bank === "string" && r.bank.trim() ? r.bank.trim().slice(0, 300) : null,
  };
}

// ---------------------------------------------------------------- the owner's words

export type PayCommand =
  | { kind: "upi"; upi: string }
  | { kind: "payee"; payee: string }
  | { kind: "badUpi" | "on" | "off" | "show" }
  | { kind: "price"; price: number }
  /** null = take the account away. */
  | { kind: "bank"; bank: string | null }
  | { kind: "paid" | "unpaid"; ref: string | null };

const D = "(?:ड्राफ्ट|ड्राफ़्ट|draft|drafat|drft)";
const FEE = "(?:फीस|फ़ीस|शुल्क|चार्ज|रेट|का\\s*पैसा|fees?|charges?|shulk|rate|price|ka\\s*paisa)";
const REF = "#?([A-Za-z0-9]{6})";
const DO = "(?:\\s*(?:है|hai|कर\\s*दो|कर\\s*दें|करो|करें|kar\\s*do|karo|kr\\s*do|kro|रखो|rakho))?";
const MONEY = "(?:(?:₹\\s*|rs\\.?\\s*)?\\d{2,4}\\s*(?:/-|रुपय[ेा]|रुपए|rs\\.?|rupay[ea]?|rupees?)?|पैसा|पैसे|पेमेंट|भुगतान|paisa|paise|pese|pesa|payment)";
const HAS = "(?:\\s*(?:है|हैं|hai|he|h))?";

/**
 * "UPI 9812345678@ybl", "UPI नाम रमेश कुमार", "ड्राफ्ट फीस 99", "ड्राफ्ट फीस बंद", "खाता: SBI ... IFSC ...", "पैसा मिला AB12CD",
 * "पैसा नहीं मिला AB12CD"; null for everything else ("रमेश से पैसा लेना है" is a task).
 */
export function parsePayCommand(text: string): PayCommand | null {
  const t = plain(text).replace(/\s+/g, " ").replace(/[।!]+$/, "").trim();
  if (isUpiId(t)) return { kind: "upi", upi: t };
  const upi = /^(?:मेरी\s*|मेरा\s*|meri\s*|mera\s*|my\s*)?(?:upi|यूपीआई|यू\.?पी\.?आई\.?)\s*(?:id|आईडी|आई\.?डी\.?)?\s*(?:है|hai|is)?\s*[:：=\-]?\s*(\S+@\S+?)(?:\s*(?:है|hai|h))?\.?$/i.exec(t);
  if (upi) return isUpiId(upi[1]!) ? { kind: "upi", upi: upi[1]! } : { kind: "badUpi" };
  const payee = /^(?:upi|यूपीआई|यू\.?पी\.?आई\.?)\s*(?:में\s*|मे\s*|का\s*|mein\s*|me\s*|ka\s*)?(?:नाम|naam|name)\s*(?:है\s*|hai\s*)?[:：=\-]?\s*(.{2,80}?)(?:\s*(?:है|hai|दिखेगा|dikhega|आएगा|aayega|aata\s*hai))?\.?$/i.exec(t);
  if (payee && PAYEE.test(payee[1]!) && !ASKS.test(payee[1]!)) return { kind: "payee", payee: payee[1]!.trim() };
  const fee = new RegExp(`^${D}\\s*(?:की\\s*|का\\s*|ki\\s*|ka\\s*)?${FEE}\\s*(.*)$`, "i").exec(t);
  if (fee) {
    const rest = fee[1]!.replace(/[.\s]+$/, "").trim();
    if (!rest || /^(?:\?|कितन[ीाे]\s*(?:है|हैं)?|kitn[iae]\s*(?:hai|h)?|दिखाओ|dikhao|बताओ|batao)\??$/i.test(rest)) return { kind: "show" };
    if (new RegExp(`^(?:बंद|बन्द|band|off|हटाओ|hatao|मत\\s*लो|mat\\s*lo)${DO}$`, "i").test(rest)) return { kind: "off" };
    if (new RegExp(`^(?:चालू|चालु|chalu|chaalu|on|शुरू|शुरु|shuru)${DO}$`, "i").test(rest)) return { kind: "on" };
    const n = new RegExp(`^[:=\\-]?\\s*(?:₹|rs\\.?|रु\\.?)?\\s*(\\d{1,4})\\s*(?:/-|rs\\.?|रुपय[ेा]|रुपए|rupay[ea]?|rupees?)?${DO}$`, "i").exec(rest);
    return n && Number(n[1]) > 0 ? { kind: "price", price: Number(n[1]) } : null;
  }
  const per = new RegExp(`^(?:(?:₹\\s*|rs\\.?\\s*)?(\\d{2,4})\\s*(?:/-|rs\\.?|रुपय[ेा]|रुपए|rupay[ea]?|rupees?)?\\s*(?:per|प्रति|हर|har)\\s*${D}|(?:(?:per|प्रति|हर|har)\\s*)?${D}\\s*(?:का\\s*|ka\\s*)?(?:₹\\s*(\\d{2,4})|(\\d{2,4})\\s*(?:/-|rs\\.?|रुपय[ेा]|रुपए|rupay[ea]?|rupees?)))${DO}$`, "i").exec(t);
  if (per) return { kind: "price", price: Number(per[1] ?? per[2] ?? per[3]) };
  const ACCOUNT = "(?:बैंक\\s*|bank\\s*)?(?:खाता|खाते\\s*की\\s*जानकारी|khata|account(?:\\s*(?:details?|number|no\\.?))?|a/c)";
  if (new RegExp(`^${ACCOUNT}\\s*(?:हटाओ|हटा\\s*दो|hatao|hata\\s*do)$`, "i").test(t)) return { kind: "bank", bank: null };
  const bank = new RegExp(`^${ACCOUNT}\\s*[:：\\-]\\s*(.{8,300})$`, "i").exec(t);
  if (bank && /(?<![a-z0-9])[a-z]{4}0[a-z0-9]{6}(?![a-z0-9])/i.test(bank[1]!)) return { kind: "bank", bank: bank[1]!.trim() };
  const no = new RegExp(`^(?:${REF}\\s+)?(?:का\\s+|ka\\s+)?${MONEY}\\s*(?:अभी\\s*|abhi\\s*)?(?:नहीं|नही|nahi|nahin|nhi|not)\\s*(?:मिल[ाे]|आय[ाे]|आए|mil[ae]|aay[ae]|aaya|aaye|aya|aye|received)${HAS}(?:\\s+${REF})?\\.?$`, "i").exec(t);
  if (no) return { kind: "unpaid", ref: (no[1] ?? no[2])?.toUpperCase() ?? null };
  const yes = new RegExp(`^(?:${REF}\\s+)?(?:का\\s+|ka\\s+)?${MONEY}\\s*(?:मिल\\s*(?:गय[ाे]|गए|चुक[ाे])|मिल[ाे]|आ\\s*(?:गय[ाे]|गए|चुक[ाे])|mil\\s*(?:ga?y[ae]|gaye|chuk[ae])|mil[ae]|aa?\\s*(?:ga?y[ae]|gaye|chuk[ae])|received|recd)${HAS}(?:\\s+${REF})?\\.?$`, "i").exec(t);
  return yes ? { kind: "paid", ref: (yes[1] ?? yes[2])?.toUpperCase() ?? null } : null;
}

// ---------------------------------------------------------------- the customer's words, while he is asked for the fee

/** The number of a UPI payment (RRN): 12 digits, the first four are the year's last digit and the day of the year. */
export function isUpiNumber(n: string, now: Date): boolean {
  if (!/^\d{12}$/.test(n)) return false;
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  for (let back = -1; back <= 10; back++) {
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - back));
    const day = Math.round((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86_400_000);
    if (n.startsWith(`${d.getUTCFullYear() % 10}${String(day).padStart(3, "0")}`)) return true;
  }
  return false;
}

const ASKS = /[?？]|कैसे|कहाँ|कहां|कितन|क्यों|कब|क्या|(?<![a-z])(?:kaise|kese|kaha|kahan|kitn[a-z]*|kyu|kyun|kyon|kab|kya|how|where|why|when|what)(?![a-z])/i;
const NOT_YET = /नहीं|नही|(?<![a-z])(?:nahi|nahin|nhi|not|fail(?:ed)?|cancel[a-z]*)(?![a-z])|फेल|बाद\s*में|(?<![a-z])(?:baad|kal|later)(?![a-z])/i;
const MONEY_WORD = /पैस[ाे]|पेमेंट|भुगतान|रुपय|रुपए|₹|(?<![a-z])(?:payment|pement|paymant|paisa|paise|pese|pesa|amount|money|rs|rupay[ae]?|rupees?)(?![a-z])/i;
const SENT_WORD = /भेज\s*दि|भेजा|भेजे|कर\s*दि|हो\s*ग[यए]|डाल\s*दि|दे\s*दि|(?<![a-z])(?:bhej\s*di[a-z]*|bheja|bheje|kar\s*di[a-z]*|kr\s*di[a-z]*|ho\s*ga[a-z]*|hogya|hogaya|daal\s*di[a-z]*|dal\s*di[a-z]*|de\s*di[a-z]*|sent|done|success[a-z]*|transfer[a-z]*|completed?)(?![a-z])/i;
const PAID_WORD = /(?<![a-z])(?:paid|utr|txn|transaction\s*id)(?![a-z])|यूटीआर/i;
const FIGURE_SENT = /(?<!\d)\d{2,4}(?!\d)\s*(?:भेज|दे\s*दि|डाल|bhej|de\s*di|daal|dal\s*di)/i;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/**
 * He says that he has paid; `utr` only when it is surely a payment's number (another 12-digit number may be an
 * Aadhaar and is passed over). `bare`: a short "कर दिया" counts too -- nothing else is being asked of him.
 */
export function readsPaid(text: string, now: Date, bare = false): { utr: string | null } | null {
  const t = plain(text);
  const utr = (t.match(/(?<!\d)\d{12}(?!\d)/g) ?? []).find((n) => isUpiNumber(n, now)) ?? null;
  if (utr) return { utr };
  if (ASKS.test(t) || NOT_YET.test(t)) return null;
  const said = PAID_WORD.test(t) || FIGURE_SENT.test(t) || (SENT_WORD.test(t) && (MONEY_WORD.test(t) || (bare && words(t) <= 4)));
  return said ? { utr: null } : null;
}

const WAY = /(?<![a-z])qr(?![a-z])|क्यू\s*\.?\s*आर|स्कैन|(?<![a-z])(?:scan(?:ner)?|upi|g\s*-?pay|google\s*pay|phone\s*pe|phonepay|paytm|bhim|khata|link|ifsc|account\s*(?:no|number|details?))(?![a-z])|यूपीआई|यू\s*\.?\s*पी\s*\.?\s*आई|गूगल\s*पे|फ़?ोन\s*पे|फोन\s*पे|पेटीएम|खाता|लिंक/i;
const HOW = /कैसे|कहाँ|कहां|किस|कितन|(?<![a-z])(?:kaise|kese|kaha|kahan|kis|kisko|kitn[a-z]*|how|where)(?![a-z])/i;
const GIVE = /दूँ|दूं|देना|देने|भेजूँ|भेजूं|भेजना|भेजने|करूँ|करूं|(?<![a-z])(?:du|dun|doon|dena|dene|deni|bhej[a-z]*|pay|karu|karun|karna)(?![a-z])/i;
const OTHER_MONEY = /स्टाम्प|स्टांप|रजिस्ट्री|ड्यूटी|गाइडलाइन|लोन|(?<![a-z])(?:stamp|registry|ragistry|rajistri|duty|guideline|loan|emi)(?![a-z])/i;
/** "QR फिर भेजो", "paise kaise du", "UPI id kya hai": the ways to pay once more. */
export function asksHowToPay(text: string): boolean {
  const t = plain(text);
  if (words(t) > 12 || OTHER_MONEY.test(t)) return false;
  return WAY.test(t) || (HOW.test(t) && (MONEY_WORD.test(t) || GIVE.test(t)));
}

/** "draft ka charge kitna hai", "ड्राफ्ट बनवाने के कितने पैसे": the price of a draft alone. */
export function asksDraftPrice(text: string): boolean {
  const t = plain(text);
  if (!/ड्राफ्ट|ड्राफ़्ट|(?<![a-z])draft[a-z]*/i.test(t) || OTHER_MONEY.test(t) || words(t) > 14) return false;
  return /कितन|फ़?ीस|फीस|शुल्क|चार्ज|पैस[ाे]|रेट|खर्च|(?<![a-z])(?:kitn[a-z]*|fees?|shulk|charges?|paisa|paise|pese|rate|kharch[a-z]*|price|cost)(?![a-z])/i.test(t);
}

// ---------------------------------------------------------------- the words

/** Said together with "send the papers", so that nobody is surprised later. */
export const feeLine = (p: DraftPay): string => `ड्राफ्ट का शुल्क ₹${p.price} है। ड्राफ्ट तैयार होने पर यहीं UPI से दे सकते हैं।`;

/** Replies that offer to draft or ask for the last yes: the fee is said there. In the check list it stands above "हाँ लिखें". */
export function withFee(reply: string, p: DraftPay): string {
  if (/^(?:ड्राफ्ट के लिए पहले पुरानी रजिस्ट्री|बंधक पत्र का ड्राफ्ट बनाने के लिए यहीं भेजें|हाँ, .+ का ड्राफ्ट हम बना देंगे|पुरानी रजिस्ट्री में क्या गलत लिखा है|इस दस्तावेज़ की मुख्य बातें|और पन्ने या बातें हों|हम ये सब ड्राफ्ट बनाते हैं)/.test(reply)) return `${reply}\n${feeLine(p)}`;
  if (!reply.startsWith("कृपया विवरण जाँचें:")) return reply;
  const at = reply.lastIndexOf("\n\n");
  return at < 0 ? `${reply}\n${feeLine(p)}` : `${reply.slice(0, at)}\n\n${feeLine(p)}${reply.slice(at + 1)}`;
}

const API = (env: NodeJS.ProcessEnv = process.env) => (env.PUBLIC_API_URL || "https://api.nsk.mpe-registry.com/api/v1").replace(/\/+$/, "");
export const payLink = (ref: string): string => `${API()}/pay/${ref}`;

/** What a UPI app opens: whom to pay, how much, for which request (`note`: what the payment says it is for). */
export const upiUrl = (p: DraftPay, ref: string, note = `Draft ${ref}`): string =>
  `upi://pay?${[["pa", p.upi ?? ""], ["pn", p.payee ?? p.name], ["am", p.price.toFixed(2)], ["cu", "INR"], ["tn", note]].map(([k, v]) => `${k}=${encodeURIComponent(v!).replace(/%40/g, "@")}`).join("&")}`;

/** With the QR picture the text is its caption (WhatsApp: at most 1024 characters). */
export function askMoneyText(p: DraftPay, ref: string, kind: string, qr = true): string {
  const ways = [
    ...(qr ? ["यह QR किसी भी UPI ऐप से स्कैन करें"] : []),
    `यह लिंक खोल कर UPI ऐप से भेजें: ${payLink(ref)}`,
    `इस UPI ID पर भेजें: ${p.upi}${p.payee ? ` (ऐप में नाम ${p.payee} दिखेगा)` : ""}`,
    ...(p.bank ? [`बैंक खाते में डालें: ${p.bank}`] : []),
  ];
  return [
    `✅ अनुरोध ${ref}: आपका ड्राफ्ट तैयार है (${kind.slice(0, 60)})।`,
    `शुल्क: *₹${p.price}* (नागरिक सेवा केन्द्र कार्यालय का, सरकारी फीस नहीं)`,
    "",
    "इनमें से कोई एक तरीका:",
    ...ways.map((w, i) => `${i + 1}. ${w}`),
    "",
    "भेज कर उसका स्क्रीनशॉट या UTR नंबर यहीं भेज दें। पैसा दिखते ही ड्राफ्ट की Word फ़ाइल यहीं आ जाएगी।",
  ].join("\n");
}
/** The first lines of his own draft, so that he sees what he pays for. */
export function previewText(deed: string, max = 420): string {
  const t = maskIdNumbers(deed.replace(/[#*]+/g, "").replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim());
  const cut = t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, "")} ...`;
  return `📄 आपके ड्राफ्ट की शुरुआत:\n\n${cut}`;
}
export const PAID_THANKS = "धन्यवाद 🙏 ऑफिस को बता दिया है। पैसा दिखते ही ड्राफ्ट की फ़ाइल यहीं आ जाएगी।";
export const notSeenText = (ref: string, price: number): string => `अनुरोध ${ref}: आपके ₹${price} अभी हमारे खाते में नहीं दिखे। कृपया UTR नंबर (12 अंक) या भुगतान का साफ़ स्क्रीनशॉट भेज दें।`;
export const waitingLine = (ref: string, price: number): string => `अनुरोध ${ref} — ड्राफ्ट तैयार है, ₹${price} आते ही यहीं भेज देंगे`;

/** Under the draft the owner checks: what "भेजो" does now. */
export const sendLines = (p: DraftPay | null, ref: string, s: PayState | null | undefined): string[] =>
  p && asksMoney(p) && s?.status !== "PAID" && s?.status !== "FREE"
    ? [`ग्राहक को भेजना हो: ड्राफ्ट ${ref} भेजो (पहले उससे ₹${p.price} माँगे जाएँगे)`, `बिना पैसे भेजना हो: ड्राफ्ट ${ref} मुफ़्त भेजो`]
    : [`ग्राहक को भेजना हो: ड्राफ्ट ${ref} भेजो`];

const doneLines = (ref: string): string[] => [`पैसा आ गया हो तो लिखें: पैसा मिला ${ref}`, `न आया हो तो: पैसा नहीं मिला ${ref}`];
export const saidAlert = (ref: string, price: number, customer: string, utr: string | null, picture = false): string =>
  [
    picture ? `💰 अनुरोध ${ref}: ग्राहक ${customer} ने ₹${price} के लिए यह फ़ोटो भेजी।` : `💰 अनुरोध ${ref}: ग्राहक ${customer} ने बताया कि ₹${price} भेज दिए।`,
    ...(utr ? [`UTR: ${utr}`] : []),
    "अपने खाते में ज़रूर देख लें।",
    ...doneLines(ref),
  ].join("\n");
/** The customer has it now / only a notice went, the QR goes when he writes / nothing reached him. */
export type Reached = "now" | "later" | "no";
export const askedOwnerText = (ref: string, price: number, reached: Reached, phone: string): string =>
  [
    reached === "now"
      ? `💰 अनुरोध ${ref}: ग्राहक को QR के साथ ₹${price} का संदेश भेज दिया। उसके बताते ही आपको खबर दूँगा।`
      : reached === "later"
        ? `⏳ अनुरोध ${ref}: ग्राहक का 24 घंटे का WhatsApp समय निकल गया है। सूचना भेज दी, उसके लिखते ही ₹${price} का QR चला जाएगा। फ़ोन: ${phone}`
        : `⚠️ अनुरोध ${ref}: ग्राहक तक अभी संदेश नहीं पहुँचा। उसके लिखते ही ₹${price} का QR चला जाएगा, चाहें तो फ़ोन कर लें: ${phone}`,
    `बिना पैसे भेजना हो: ड्राफ्ट ${ref} मुफ़्त भेजो`,
  ].join("\n");
export const stillWaitingText = (ref: string, s: PayState): string =>
  [
    s.status === "SAID"
      ? `अनुरोध ${ref}: ग्राहक ने ₹${s.price} भेजना बताया है, खाते में देख लें।`
      : s.sentAt
        ? `अनुरोध ${ref}: ग्राहक से ₹${s.price} माँगे जा चुके हैं, अभी आए नहीं।`
        : `अनुरोध ${ref}: ग्राहक को ₹${s.price} की सूचना गई है, उसके लिखते ही QR चला जाएगा।`,
    ...doneLines(ref), `बिना पैसे भेजना हो: ड्राफ्ट ${ref} मुफ़्त भेजो`].join("\n");

export const BAD_UPI = "यह UPI ID सही नहीं लग रही। ऐसे लिखें: UPI आपकी-आईडी@बैंक (जैसे 98XXXXXX10@ybl)।";
/** The owner sees how it stands, and what his customers will see. */
export function settingsText(p: DraftPay, sums: { waiting: string[]; month: { n: number; rupees: number } } = { waiting: [], month: { n: 0, rupees: 0 } }): string {
  const tail = [
    ...(sums.waiting.length ? ["", `पैसा आना बाकी: ${sums.waiting.slice(0, 15).join(", ")}${sums.waiting.length > 15 ? ` और ${sums.waiting.length - 15}` : ""}`] : []),
    ...(sums.month.n ? ["", `इस महीने मिला: ₹${sums.month.rupees} (${sums.month.n} ड्राफ्ट)`] : []),
  ];
  if (!p.on) return ["ड्राफ्ट का शुल्क अभी बंद है, ड्राफ्ट बिना पैसे माँगे जाएँगे।", "चालू करना हो: ड्राफ्ट फीस चालू", ...tail].join("\n");
  if (!p.upi) return [`ड्राफ्ट का शुल्क ₹${p.price} रखा है, पर अभी किसी से माँगा नहीं जाएगा, क्योंकि आपकी UPI ID नहीं है।`, "ऐसे लिखें: UPI आपकी-आईडी@बैंक", ...tail].join("\n");
  return [
    `✅ ड्राफ्ट का शुल्क ₹${p.price} चालू है।`,
    `UPI ID: ${p.upi}`,
    p.payee ? `ग्राहक को UPI ऐप में नाम दिखेगा: ${p.payee}` : "ग्राहक को UPI ऐप में जो नाम दिखेगा, वह भी लिख दें (भरोसे के लिए): UPI नाम आपका-नाम",
    p.bank ? `बैंक खाता: ${p.bank}` : "बैंक खाता भी दिखाना हो तो लिखें: खाता: नाम, बैंक, खाता नंबर, IFSC",
    "",
    '"ड्राफ्ट AB12CD भेजो" लिखने पर पहले ग्राहक से यह रकम माँगी जाएगी। "पैसा मिला AB12CD" लिखते ही उसे फ़ाइल चली जाएगी।',
    "बिना पैसे भेजना हो: ड्राफ्ट AB12CD मुफ़्त भेजो",
    "रकम बदलनी हो: ड्राफ्ट फीस 149 · बंद करना हो: ड्राफ्ट फीस बंद",
    ...tail,
  ].join("\n");
}
export const SAMPLE_REF = "NAMUNA";
export const sampleCaption = (p: DraftPay): string => `ग्राहक को यह QR जाएगा। एक बार खुद स्कैन करके देख लें कि नाम सही आ रहा है।\nलिंक: ${payLink(SAMPLE_REF)}\nUPI ID: ${p.upi}`;
export const changedAlert = (p: DraftPay): string => `ℹ️ ड्राफ्ट के शुल्क की सेटिंग बदली गई है: ₹${p.price}, ${p.on ? "चालू" : "बंद"}, UPI ID: ${p.upi ?? "नहीं है"}${p.payee ? ` (${p.payee})` : ""}। यह आपने नहीं बदला तो तुरंत देखें।`;

// ---------------------------------------------------------------- the QR, as a picture and in the page

function modules(text: string): boolean[][] {
  const q = qrcode(0, "M");
  q.addData(text, "Byte");
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  let c = 0xffffffff;
  for (const b of body) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}
/** Black on white with a quiet border, 8-bit grey. */
export function qrPng(text: string, size = 14, border = 4): Buffer {
  const m = modules(text);
  const n = (m.length + 2 * border) * size;
  const raw = Buffer.alloc(n * (n + 1), 0xff);
  for (let y = 0; y < n; y++) {
    raw[y * (n + 1)] = 0; // no filter on this line
    const row = m[Math.floor(y / size) - border];
    if (row) for (let x = 0; x < n; x++) if (row[Math.floor(x / size) - border]) raw[y * (n + 1) + 1 + x] = 0;
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(n, 0);
  head.writeUInt32BE(n, 4);
  head.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function qrSvg(text: string): string {
  const m = modules(text);
  const n = m.length + 8;
  const d = m.flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join("");
  return `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="UPI QR" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const isPayRef = (s: string): boolean => /^[A-Za-z0-9]{6}$/.test(s);

const COPY = 'document.querySelectorAll("[data-c]").forEach(function(b){b.hidden=false;b.onclick=function(){navigator.clipboard.writeText(b.dataset.c).then(function(){b.textContent="कॉपी हो गई ✓"})}})';
/** The name sounds like a government centre: whoever pays is told that it is a private office, and where it is. */
const PRIVATE_FEE = "नागरिक सेवा केन्द्र के निजी कार्यालय का शुल्क है, सरकारी फीस नहीं।";
const OFFICE_PHONE = "7898475648";
/** Only this one small script and the page's own styles may run on it. */
export const PAGE_POLICY = `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${createHash("sha256").update(COPY).digest("base64")}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

/**
 * The page behind the link: how to pay for this request by UPI. Nothing of the customer is on it, and not the bank
 * account either (that is in his WhatsApp message). `state` is the request's (null = no such request, or nothing asked). Without a script everything but the copy button works.
 */
export function payPage(p: DraftPay, ref: string, state: PayState | null, bot = "918517056224"): string {
  const wa = (label: string, says?: string) => `<a class="wa" href="https://wa.me/${bot}${says ? `?text=${encodeURIComponent(says)}` : ""}">${label}</a>`;
  let body = `<h1>यह लिंक अभी काम नहीं कर रहा</h1><p class="soft">कृपया WhatsApp पर पूछ लें।</p>${wa("WhatsApp खोलें")}`;
  if (state && !waitsForMoney(state)) body = `<h1>${state.status === "PAID" ? "पैसा मिल चुका है ✅" : "इस ड्राफ्ट का कुछ नहीं देना है ✅"}</h1><p class="soft">अनुरोध ${ref}। आपका ड्राफ्ट WhatsApp पर है।</p>${wa("WhatsApp खोलें")}`;
  if (state && waitsForMoney(state) && p.upi) {
    const pay = { ...p, price: state.price };
    const url = upiUrl(pay, ref);
    body = `<h1>ड्राफ्ट का शुल्क</h1><p class="sum">₹${pay.price}</p><p class="soft">अनुरोध ${ref}</p>
<a class="go" href="${esc(url)}">UPI ऐप से ₹${pay.price} भेजें</a>
<div class="qr">${qrSvg(url)}</div><p class="soft">दूसरे फ़ोन से देना हो तो यह QR स्कैन करें</p>
<dl>${p.payee ? `<dt>UPI ऐप में नाम दिखेगा</dt><dd>${esc(p.payee)}</dd>` : ""}<dt>UPI ID</dt><dd>${esc(p.upi)}</dd></dl><button data-c="${esc(p.upi)}" hidden>UPI ID कॉपी करें</button>
<p class="soft">${p.payee ? "यही नाम दिखे तभी भेजें।" : "भेजने से पहले UPI ऐप में नाम देख लें।"} फिर स्क्रीनशॉट WhatsApp पर भेज दें, ड्राफ्ट वहीं आएगा।</p>
${wa("WhatsApp पर बताएँ", `अनुरोध ${ref}: ₹${pay.price} भेज दिए हैं`)}`;
  }
  const office = `<footer>यह ${PRIVATE_FEE}<br>${OFFICE_ADDRESS}<br><a href="tel:+91${OFFICE_PHONE}">फ़ोन: ${OFFICE_PHONE}</a></footer>`;
  return `<!doctype html><html lang="hi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>NSK: ड्राफ्ट का शुल्क</title><style>
:root{color-scheme:light dark;--ink:#10233f;--soft:#51627c;--line:#d8e1ec;--bg:#f4f8fc;--card:#fff}
@media(prefers-color-scheme:dark){:root{--ink:#f1f5ff;--soft:#aebbda;--line:#2c3a66;--bg:#0b1330;--card:#111a38}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:500 17px/1.45 system-ui,"Noto Sans Devanagari",sans-serif;padding:20px 16px 32px}
main{max-width:420px;margin:0 auto;background:var(--card);border:1px solid var(--line);border-radius:22px;padding:22px 18px 24px;text-align:center}
h1{font-size:22px;line-height:1.3;margin:4px 0 0}
p{margin:0}.by,.soft{color:var(--soft);font-size:15px}.soft{margin-top:8px}.sum{font-size:46px;font-weight:800;line-height:1.1;margin:10px 0 0}
a,button{display:block;width:100%;text-decoration:none;font-family:inherit;font-size:17px;font-weight:700;line-height:1.3;border-radius:16px;padding:15px 12px;margin-top:18px;color:#fff}
.go{background:#c24a00;font-size:19px}.wa{background:#0f6b34}
button{background:none;color:inherit;border:1px solid var(--line);margin-top:10px;padding:12px;cursor:pointer}[hidden]{display:none}
.qr{width:230px;margin:22px auto 0;border-radius:14px;overflow:hidden;border:1px solid var(--line)}.qr svg{display:block;width:100%}
dl{text-align:left;margin:18px 0 0;border-top:1px solid var(--line)}dt{color:var(--soft);font-size:14px;margin-top:12px}
footer{margin-top:22px;padding-top:14px;border-top:1px solid var(--line);color:var(--soft);font-size:14px}
footer a{display:inline-block;width:auto;margin:0;padding:10px 4px 0;color:inherit;font-size:15px;text-decoration:underline}
dd{margin:0;font-weight:700;overflow-wrap:anywhere;user-select:all;-webkit-user-select:all}
</style></head><body><main><p class="by">नागरिक सेवा केन्द्र, ग्वालियर</p>${body}${office}</main><script>${COPY}</script></body></html>`;
}
