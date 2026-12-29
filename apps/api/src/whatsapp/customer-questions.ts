/**
 * Customer questions the bot could not answer (customer-questions.spec.ts):
 * the owner's commands to answer / remember them, and matching a new
 * question to a remembered answer. Pure.
 */
import { normDigits } from "./intake-rules.js";
import { soundKey } from "./name-sound.js";

export type QuestionCommand =
  | { kind: "answer"; n: number; answer: string }
  | { kind: "learn"; n: number }
  | { kind: "forget"; n: number }
  | { kind: "dismiss"; n: number }
  | { kind: "list" };

/** OTP / login-code / bank alerts sent by apps (Instagram, banks…): not a customer, never a question. */
export function isAutomatedMessage(text: string): boolean {
  const t = normDigits(text);
  if (/\?/.test(t)) return false; // a customer asking ("कोड क्या होता है?") — apps don't ask
  const word = "(?:otp|code|verification|verify|passcode|pin|ओटीपी|कोड|सत्यापन)";
  if (new RegExp(`\\d{4,8}\\D{0,25}${word}|${word}\\D{0,25}\\d{4,8}`, "i").test(t)) return true;
  return /(don'?t|do not|never)\s+share|किसी\s+(के\s+)?(साथ|को)\s+(साझा|शेयर|न\s+बताएं)|is your .{0,30}(code|otp)/i.test(t);
}

/**
 * "जवाब 12 हाँ हो सकती है" / "jawab #12: ..." → answer question 12;
 * "याद रखो 12" → remember that answer; "भूल जाओ 12" → stop using it;
 * "सवाल" / "sawal" → the open questions.
 */
export function parseQuestionCommand(text: string): QuestionCommand | null {
  const t = normDigits(text).trim();
  const a = t.match(/^(जवाब|ज़वाब|jawab|javab|jvab|answer|ans|उत्तर|uttar)\s*#?(\d{1,5})\s*[:：\-–.]?\s*([\s\S]+)$/i);
  if (a && a[3]!.trim().length >= 2) return { kind: "answer", n: Number(a[2]), answer: a[3]!.trim() };
  const l = t.match(/^(याद\s*रखो|याद\s*रखें|yaad\s*rakho|yad\s*rakho|yaad\s*rakhna|remember|सीख\s*लो|seekh\s*lo|sikh\s*lo)\s*#?(\d{1,5})[\s.।!]*$/i);
  if (l) return { kind: "learn", n: Number(l[2]) };
  const f = t.match(/^(भूल\s*जाओ|भूलो|bhool\s*jao|bhul\s*jao|bhulo|forget)\s*#?(\d{1,5})[\s.।!]*$/i);
  if (f) return { kind: "forget", n: Number(f[2]) };
  // "सवाल 1 हटाओ" / "हटाओ सवाल 1" / "sawal 1 band": closed without an answer (spam, OTP, wrong number).
  const d =
    t.match(/^(?:सवाल|sawal|swal|savaal|question)\s*#?(\d{1,5})\s*(?:हटाओ|हटा\s*दो|hatao|hata\s*do|बंद(?:\s*करो)?|band(?:\s*karo)?|close|ignore|छोड़ो|chhodo|chodo|delete|डिलीट|रद्द|radd)[\s.।!]*$/i) ??
    t.match(/^(?:हटाओ|हटा\s*दो|hatao|hata\s*do|बंद\s*करो|band\s*karo|close|ignore|delete|डिलीट|रद्द|radd)\s*(?:सवाल|sawal|swal|savaal|question)\s*#?(\d{1,5})[\s.।!]*$/i);
  if (d) return { kind: "dismiss", n: Number(d[1]) };
  if (/^(सवाल|सवालों|sawal|swal|savaal|questions?|ग्राहकों के सवाल|grahakon ke sawal|खुले सवाल|khule sawal)[\s?।.!]*$/i.test(t)) return { kind: "list" };
  return null;
}

const THIS = String.raw`(?:(?:इसका|उसका|(?:इस|उस)\s*(?:सवाल|प्रश्न)?\s*का|iska|isska|uska|(?:is|iss|us)\s+(?:(?:sawaa?l|swal|savaa?l|question)\s+)?ka)\s*)`;
const RIGHT = String.raw`(?:(?:सही|असली|sahi+|sahee|shi|asli|correct|right)\s*)`;
const ANSWER = String.raw`(?:जवाब|ज़वाब|जबाब|जवाव|उत्तर|ja[wvb]aa?[bv]|jwab|uttar|answer|ans)`;
const THUS = String.raw`(?:\s*(?:यह|ये|yah|yeh|ye))?`;
const IS = String.raw`(?:\s*(?:हैं?|होगा|होना\s*चाहिए|hain?|he?|hoga|hona\s*chahiye|is)(?![\p{L}\p{M}]))`;
const TOLD = new RegExp(
  String.raw`^(?:(?:नहीं|nahi+|nhi|no|(?:(?:यह|ये|yah|yeh|ye)\s*)?(?:गलत|ग़लत|galat|wrong)(?:\s*(?:है|hai))?)[\s,.।!]+)?(?:${THIS}${RIGHT}?|${RIGHT}${THIS}?)${ANSWER}` +
    String.raw`(?:${THUS}${IS}?\s*[:：=,\-–—]+\s*([\s\S]{3,})|${THUS}${IS}?[^\S\n]*\n\s*([\s\S]{3,})|${THUS}${IS}\s+([\s\S]{3,}))$`,
  "iu",
);
/** "iska sahi jawab hai kya", "... ya nahi", "... batao": he asks for one, he does not give it. */
const NO_ANSWER = /^(?:क्या|या\s*नहीं|ना?|बताओ|बताइए|दो|दे|kya+|ya\s*nahi+|ya\s*nhi|na+|batao|btao|bataiye|do|de)(?![\p{L}\p{M}])/iu;

/**
 * The owner gives the right answer to what he just asked: "सही जवाब: ...", "Iska sahi jawab hai <new line> G 11 12, ...",
 * "इसका जवाब है ..." (29-12-2026: noted as work, for want of a colon). null = no answer given.
 */
export function toldAnswer(text: string): string | null {
  const m = TOLD.exec(text.trim());
  if (!m) return null;
  const said = (m[1] ?? m[2] ?? m[3] ?? "").trim();
  if (said.length < 3 || (m[3] !== undefined && (NO_ANSWER.test(said) || /[?？]\s*$/.test(said)))) return null;
  return said;
}

/** Filler words that say nothing about what is asked. */
const FILLER = new Set(
  [
    "kya", "kyaa", "hai", "h", "hain", "he", "ka", "ki", "ke", "ko", "se", "me", "mein", "main", "mai", "to", "toh", "bhi", "ye", "yah", "yeh",
    "vo", "wo", "woh", "aur", "ya", "par", "pe", "kaise", "kese", "kab", "kitna", "kitni", "kitne", "kaun", "kahan", "hoga", "hogi", "honge",
    "sakta", "sakti", "sakte", "skta", "skti", "hota", "hoti", "hote", "kar", "karna", "karni", "karne", "kare", "karen", "karu", "karoon",
    "mujhe", "hume", "humein", "hamko", "mera", "meri", "mere", "apka", "aapka", "aapki", "apki", "sir", "ji", "please", "plz", "bataye",
    "batao", "btao", "bataiye", "the", "a", "an", "is", "are", "can", "i", "my", "of", "for", "to", "in", "on", "what", "how", "when", "do",
    "does", "will", "be", "it", "this", "that", "hello", "hi", "namaste", "ab", "abhi", "agar", "jo", "liye", "lie", "wala", "wali", "wale",
    "usko", "isko", "unko", "inko", "uske", "iske", "nahi", "nhi", "nahin", "raha", "rahi", "rahe", "gaya", "gayi", "gaye", "tha", "thi", "the",
  ].map((w) => soundKey(w).replace(/g/g, "j")),
);

/** A question's content words as sound keys ("रजिस्ट्री" and "registry" match). */
export function questionKeys(text: string): string[] {
  const words = normDigits(text)
    .toLowerCase()
    .split(/[^\p{L}\p{M}\d]+/u)
    .filter(Boolean);
  const keys = new Set<string>();
  for (const w of words) {
    // "registry" / "रजिस्ट्री": g and j sound alike here.
    const k = /^\d+$/.test(w) ? w : soundKey(w).replace(/g/g, "j");
    if (k.length >= 2 && !FILLER.has(k)) keys.add(k);
  }
  return [...keys];
}

const figures = (keys: Iterable<string>) => [...keys].filter((k) => /^\d+$/.test(k)).sort().join("|");
/**
 * The remembered answer whose question this one matches: at least two content
 * words in common, covering 70% of the new question's words and half of the
 * remembered one's, and the same figures ("60 लाख" is not "80 लाख").
 * Null when none is close enough.
 */
export function matchLearned<T extends { keys: string[] }>(text: string, learned: T[]): T | null {
  const q = new Set(questionKeys(text));
  if (q.size < 2) return null;
  let best: { item: T; score: number } | null = null;
  for (const item of learned) {
    if (figures(q) !== figures(item.keys)) continue;
    const common = item.keys.filter((k) => q.has(k)).length;
    if (common < 2) continue;
    const ofNew = common / q.size;
    const ofOld = common / item.keys.length;
    if (ofNew < 0.7 || ofOld < 0.5) continue;
    const score = ofNew + ofOld;
    if (!best || score > best.score) best = { item, score };
  }
  return best?.item ?? null;
}

export const answerToCustomerText = (answer: string) => `📩 आपके सवाल का जवाब — नागरिक सेवा केंद्र:\n${answer}\n\nकुछ और पूछना हो तो यहीं लिखें।`;
export const learnedReplyText = (answer: string) => `${answer}\n\n(और जानकारी के लिए 4 लिखें — हमारा स्टाफ बात करेगा।)`;
