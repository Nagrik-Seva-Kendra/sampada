/**
 * The talk before a draft (draft-talk.spec.ts): the papers, his own words, the language. The same before the first
 * file (front-door.service.ts keeps it on the contact) and after it (draft-intake.service.ts, on the request). Pure.
 */
import { documentById, type DraftKind, type DraftLang, LANG_HI, ofKind, plain } from "./documents.js";
import { namedKind } from "./document-words.js";
import { normDigits, validAadhaar } from "./intake-rules.js";

/** What is known so far of a paper that is wanted (not a usual sale or mortgage). */
export interface DraftTalk {
  /** documents.ts; absent in talks begun before 26-12-2026. */
  doc?: string | null;
  /** His first words. */
  requested: string;
  /** What the paper must say, in his words; "" = asked, and he knows nothing more. */
  detail?: string | null;
  lang?: DraftLang | null;
  /** He said that he has no papers to send. */
  noPapers?: boolean;
}
export const DETAIL_MAX = 4000;
/** His next words belong to the talk for a day, papers sent for a week. */
export const TALK_MS = 24 * 3600_000;
export const TALK_FILES_MS = 7 * TALK_MS;

/** The paper of a talk or a request. */
export const talkKind = (t: Pick<DraftTalk, "doc" | "requested" | "detail">): DraftKind =>
  documentById(t.doc ?? undefined, t.requested) ?? namedKind(t.requested) ?? (t.detail ? namedKind(t.detail) : null) ?? documentById("other", t.requested)!;

// ---------------------------------------------------------------- the language

const HI = "(?:hindi|hindhi|हिंदी|हिन्दी)";
const EN = "(?:english|inglish|englis|eng|angre[zj]i|angra[zj]i|इंग्लिश|अंग्रेजी|अँग्रेजी|अंगरेजी)";
const PURE = "(?:(?:shud+h?|pure|keval|only|sirf|शुद्ध|केवल|सिर्फ|प्योर)\\s*)?";
const TAIL = "(?:\\s*(?:me|mein|mai|men|में|मे|hi|ही|bhasha|भाषा|language|draft|ड्राफ्ट|chahiye|chaiye|चाहिए|hai|h|है|karo|do|kar\\s*do|bana\\s*do|banao|banana|likho|बनाओ|बनाना|लिखो|बना\\s*दो|कर\\s*दो|please|pls|ji|जी|sir|wala|वाला))*[\\s.!।]*$";
const ONLY_HI = new RegExp(`^\\s*${PURE}${HI}${TAIL}`, "i");
const ONLY_EN = new RegExp(`^\\s*${PURE}${EN}${TAIL}`, "i");
const IN_HI = new RegExp(`(?<![a-z])(?:${HI}\\s*(?:me|mein|mai|men|में|मे|draft|ड्राफ्ट|bhasha|भाषा)|in\\s*hindi)(?![a-z])`, "i");
const IN_EN = new RegExp(`(?<![a-z])(?:${EN}\\s*(?:me|mein|mai|men|में|मे|draft|ड्राफ्ट|bhasha|भाषा|language)|in\\s*english)(?![a-z])`, "i");

/** The answer to "which language?": "1", "2", "hindi", "English me chahiye"; null = something else. */
export function readLang(text: string, numbers = true): DraftLang | null {
  const t = plain(text).replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
  if (numbers && /^\s*1\s*[.)।]?\s*$/.test(t)) return "hi";
  if (numbers && /^\s*2\s*[.)।]?\s*$/.test(t)) return "en";
  return ONLY_HI.test(t) ? "hi" : ONLY_EN.test(t) ? "en" : null;
}
/** The language named within a longer sentence: "mujhe english me rent agreement chahiye". */
export function langInside(text: string): DraftLang | null {
  const t = plain(text);
  const [hi, en] = [IN_HI.test(t), IN_EN.test(t)];
  return hi === en ? null : hi ? "hi" : "en";
}

// ---------------------------------------------------------------- short answers

/** "ho gaya", "bas", "sab bhej diya": nothing more comes. */
const DONE =
  /^\s*(?:(?:ab\s*)?(?:sab(?:\s*kuch)?\s*)?(?:ho\s*ga[iy]a|hogaya|ho\s*gya|bhej\s*di[yae]+|likh\s*diya|de\s*diya)|bas+|itna\s*hi(?:\s*hai)?|itna\s*kaafi\s*hai|done|complete|finish|poora|pura(?:\s*ho\s*gaya)?|shuru\s*kar(?:o|\s*do)|(?:draft\s*)?bana\s*(?:do|dijiye|dena)|aa?ge\s*badho|ok|okay|thee?k\s*hai|thik\s*hai|हो\s*गया|(?:सब|सब\s*कुछ)\s*(?:हो\s*गया|भेज\s*द\S+|लिख\s*दिया)|भेज\s*दिया|बस|इतना\s*ही(?:\s*है)?|पूरा(?:\s*हो\s*गया)?|शुरू\s*कर(?:ो|\s*दो)|(?:ड्राफ्ट\s*)?बना\s*(?:दो|दीजिए)|ठीक\s*है|ओके)(?:\s*(?:hai|ji|sir|bhai|है|जी|सर|भाई))*[\s.!।🙏👍]*$/iu;
export const saysDone = (text: string): boolean => DONE.test(plain(text));

/** "nahi hai", "kagaz abhi nahi hai", "registry baad me dunga": nothing but a "no" or "later" and words around it. */
const NOT_NOW = /^(?:nahi+n?|nhi|nai|nahi|no|नहीं|नही|baad|बाद)$/;
const AROUND =
  /^(?:abhi|filhal|mere|mera|humare|hamare|apne|paa?s|pass|koi|kuchh?|aur|or|purani|purana|ye|yeh|to|bhi|ji|sir|bhai|kaa?gaz\S*|kaa?gaj\S*|paper\S*|registry|rajistri|dastaa?ve[jz]\S*|document\S*|copy|photo|pdf|notice|khasr[ae]|deed|ka|ki|ke|uska|uski|me|mein|mai|hai+n?|h|he|mil\S*|dunga|denge|de|bhej\S*|raha|rahi|rahe|अभी|फिलहाल|मेरे|मेरी|हमारे|पास|कोई|कुछ|और|पुरानी|पुराना|यह|ये|तो|भी|जी|सर|भाई|कागज\S*|रजिस्ट्री|दस्तावेज\S*|कॉपी|फोटो|नोटिस|खसरा|डीड|का|की|के|उसका|उसकी|में|मे|है|हैं|मिल\S*|दूंगा|देंगे|दे|भेज\S*|रहा|रही|रहे)$/;
export function saysNoPapers(text: string): boolean {
  const w = plain(text).match(/[a-z]+|[\u0900-\u097f]+/g) ?? [];
  return w.length > 0 && w.length <= 8 && !/\d/.test(text) && w.some((x) => NOT_NOW.test(x)) && w.every((x) => NOT_NOW.test(x) || AROUND.test(x));
}

const ASKS = /कितन|कब|कैसे|कहाँ|कहां|क्यों|(?<![a-z])(?:kitn[a-z]*|kab|kaise|kese|kaise|kaha|kahan|kyo|kyon|kyu|kyun|how|when|where|why)(?![a-z])/i;
/**
 * A question of his own in the middle, not a detail of the paper: "kitne din lagenge", "kya gawah chahiye?". Without a
 * question mark only a short one, and none with a figure or a colon in it ("notice kab mila: 12 tarikh ko").
 */
export function asksInTalk(text: string): boolean {
  const t = text.trim();
  const count = t.split(/\s+/).length;
  if (/\n/.test(t)) return false;
  if (/[?？]\s*$/.test(t)) return count <= 20;
  return count <= 10 && ASKS.test(t) && !/[:：]/.test(t) && (!/[\d०-९]/.test(t) || /कितन|(?<![a-z])kitn/i.test(t));
}

// ---------------------------------------------------------------- the bot's words

const bullets = (l: string[]) => l.map((x) => `• ${x}`);
const bothLangs = (lang?: DraftLang | null) => (lang ? `ड्राफ्ट शुद्ध ${lang === "en" ? "अंग्रेज़ी" : "हिंदी"} में बनेगा` : "ड्राफ्ट शुद्ध हिंदी या शुद्ध अंग्रेज़ी में बनेगा");
const PAPER = (papers: string) => `${papers} की साफ़ फ़ोटो या PDF`;

/** The answer to "trust deed banwana hai": yes, and what to send. `brief` = without its point of law. */
export function draftWelcome(kind: DraftKind, lang?: DraftLang | null, brief = false): string {
  const write = kind.ask.length === 1 ? [`लिखें: ${kind.ask[0]}`] : ["ये बातें लिख कर या बोल कर भेजें:", ...bullets(kind.ask)];
  return [
    `हाँ, ${ofKind(kind)} का ड्राफ्ट हम बना देंगे ✅`,
    ...(kind.say && !brief ? [kind.say] : []),
    ...(!kind.ask.length ? [`${PAPER(kind.papers)} भेजें।`] : kind.papers ? [`1. ${PAPER(kind.papers)} भेजें`, `2. ${write[0]}`, ...write.slice(1)] : write.map((l, i) => (i ? l : l.replace(/^ये/, "अब ये")))),
    `${bothLangs(lang)}, और जाँच के बाद यहीं भेजा जाएगा।`,
  ].join("\n");
}

/** Asked once the papers are here: what the paper must say. */
export function detailQuestion(kind: DraftKind): string {
  if (kind.id === "amendment")
    return "पुरानी रजिस्ट्री में क्या गलत लिखा है और सही क्या होना चाहिए? एक संदेश में लिखें (जैसे: पिता का नाम रामलाल लिखा है, सही रामपाल है)।\nपुरानी रजिस्ट्री की PDF / फ़ोटो नहीं भेजी हो तो वह भी भेज दें।";
  return [`इस दस्तावेज़ की मुख्य बातें एक संदेश में लिखें या बोल कर भेजें (${kind.hindi}):`, ...bullets(kind.ask), "जो पता न हो उसकी जगह खाली छोड़ दी जाएगी।"].join("\n");
}

export const LANG_ASK = "ड्राफ्ट किस भाषा में चाहिए? नंबर लिखें:\n1. हिंदी\n2. English";
const NOTED = "नोट कर लिया ✅";
const MORE = 'कुछ और जोड़ना हो तो लिखें या भेजें। पूरा हो गया हो तो "हो गया" लिखें, ड्राफ्ट शुरू कर देंगे।';
/** Under the first answer when his first message told the story. */
export const TOLD_ALREADY = 'आपकी बात नोट कर ली है ✅ ऊपर में से जो बाकी हो वह भेज दें, नहीं तो "हो गया" लिखें।';
/** To "ok", "thanks" or "hello" before he has told anything. */
export const WHEN_READY = "ठीक है 🙏 जब तैयार हों, ऊपर बताई चीज़ें यहीं लिख कर, बोल कर या फ़ोटो से भेज दें।";
export const paperAck = (n: number): string => `✅ पन्ना ${n} मिल गया।`;

export interface DraftNext {
  /** What is waited for; "go" = everything is here. */
  step: "papers" | "detail" | "lang" | "more" | "go";
  reply: string[];
}

/** What is still missing, and how it is asked. `files` = papers have come; `done` = he said that nothing more comes. */
export function askNext(t: DraftTalk, { files = false, done = false, noted = false }: { files?: boolean; done?: boolean; noted?: boolean } = {}): DraftNext {
  const kind = talkKind(t);
  const first = noted ? [NOTED] : [];
  const join = (...l: string[]) => [[...first, ...l].join("\n")];
  if (kind.papers && !files && !t.noPapers) return { step: "papers", reply: join(`अब ${PAPER(kind.papers)} भेज दें।`, ...(t.detail ? [] : ["साथ में मुख्य बातें भी लिख दें।"]), '(कागज़ अभी न हो तो "नहीं है" लिखें।)') };
  if (t.detail == null || (!t.detail && !files)) return { step: "detail", reply: join(detailQuestion(kind)) };
  if (!t.lang) return { step: "lang", reply: join(...(files ? ["और पन्ने या बातें हों तो पहले वे भी भेज दें।"] : noted ? ["कुछ और लिखना या फ़ोटो भेजनी हो तो पहले वह भेज दें।"] : []), LANG_ASK) };
  return done ? { step: "go", reply: [] } : { step: "more", reply: join(MORE) };
}

/**
 * His words as they are kept: of an Aadhaar number only the last four digits, which is all that a deed shows. Other
 * numbers of twelve digits (UTR, account) stay: they fail the check digit, or stand after such a word.
 */
export function safeWords(text: string): string {
  return text.replace(/(?<![\d०-९])[\d०-९]{4}[\s-]?[\d०-९]{4}[\s-]?[\d०-९]{4}(?![\d०-९])/g, (m, at: number, all: string) => {
    const digits = normDigits(m).replace(/\D/g, "");
    const before = all.slice(Math.max(0, at - 24), at);
    return validAadhaar(digits) && !/(?:utr|rrn|ref\w*|txn|a\/?c|account|khata|यूटीआर|खाता)\W*(?:n(?:o|umber)?\W*|नंबर\W*|no\W*)?$/i.test(before) ? `XXXX XXXX ${digits.slice(-4)}` : m;
  });
}
/** Words added to what the paper must say. */
export const withDetail = (old: string | null | undefined, more: string): string => [old, safeWords(more.trim())].filter(Boolean).join("\n").slice(0, DETAIL_MAX);

/** A long first message already tells the whole story. */
export const tellsStory = (text: string): boolean => text.trim().split(/\s+/).length > 14 || /\n/.test(text.trim());

/** Under the request's number. */
export const draftLine = (kind: DraftKind, lang: DraftLang): string => `दस्तावेज़: ${kind.hindi}\nभाषा: ${LANG_HI[lang]}`;
