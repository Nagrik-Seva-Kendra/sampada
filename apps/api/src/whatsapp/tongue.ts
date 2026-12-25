/**
 * The bot's fixed replies are written in Hindi. Somebody who writes Hinglish, English, Gujarati ... gets the same
 * reply in his own language (tongue.service.ts); a customer's message in another script is read as Hindi by the
 * step-by-step questions. Pure: the instructions, and the checks that nothing was changed on the way.
 */
import { plainDigits, type Tongue, TONGUE_NAME } from "./law-answer.js";

const PARTS = /<m(\d+)>([\s\S]*?)<\/m\1>/g;
export const asParts = (texts: string[]): string => texts.map((t, i) => `<m${i + 1}>${t}</m${i + 1}>`).join("\n");
export function readParts(raw: string, n: number): string[] | null {
  const out: string[] = [];
  for (const m of raw.matchAll(PARTS)) out[Number(m[1]) - 1] = m[2]!.trim();
  return out.length === n && Array.from(out).every((x) => typeof x === "string" && x.length > 0) ? out : null;
}

export const SAY_SYSTEM = `You put the ready WhatsApp messages of an Indian property registration office into the language its customer writes. The office is Nagrik Seva Kendra (NSK), Gwalior.
- The wanted language is given first. Write only in that language and script. Use the plain everyday words people type on WhatsApp; keep words such as registry, draft, plot, stamp, guideline, Aadhaar, PAN, OTP, SAMPADA, PDF, photo, staff.
- Say exactly what the message says: nothing added, nothing left out, no greeting, no comment.
- Keep every number, ₹ amount, date, time, phone number, link, emoji, line break, "• " and option number ("1.", "2.") exactly where it is. Write digits as 0-9.
- Names of people, places and banks stay the same names, written in the wanted script.
- Words in quotation marks are what the customer has to type. For English, Hinglish and every other script write them in Latin letters the way the Hindi word sounds: "रद्द" → "radd", "हाँ" → "haan", "नहीं" → "nahi", "पता नहीं" → "pata nahi", "दान पत्र का खर्च" → "daan patra ka kharch". Example amounts and digits in quotation marks stay.
- Each message comes as <m1>...</m1>, <m2>...</m2>. Give back the same tags with the message in the wanted language, and nothing else. A short label (a button) stays short: at most 20 characters if it was that short.`;

export const HEAR_SYSTEM = `You turn a customer's WhatsApp message to an Indian property registration office into simple Hindi in Devanagari, so that a program can read it. Keep every number exactly, digits as 0-9. Names of places and people: the same names in Devanagari. Nothing added, nothing explained, no answer to the message. The message comes as <m1>...</m1>; give back <m1>...</m1> with the Hindi only.`;

export const sayAsk = (tongue: Tongue, texts: string[]): string => `Wanted language: ${TONGUE_NAME[tongue]}\n${asParts(texts)}`;

const numbers = (t: string): string =>
  (plainDigits(t).match(/\d[\d,]*(?:\.\d+)?/g) ?? [])
    .map((x) => String(Number(x.replace(/,/g, ""))))
    .sort()
    .join("|");
const links = (t: string): string => (t.match(/https?:\/\/[^\s"”)]+/g) ?? []).sort().join("|");

/** The same figures and links, about the same length, and really in the wanted script. */
export function saidSame(hindi: string, said: string, tongue: Tongue): boolean {
  if (!said.trim() || said.length > Math.max(60, hindi.length * 3.2)) return false;
  if (numbers(hindi) !== numbers(said) || links(hindi) !== links(said)) return false;
  if (tongue !== "mr" && (said.match(/[\u0900-\u0963\u0970-\u097F]/g) ?? []).length > 2) return false;
  return true;
}

/** Is there Hindi in it that somebody who writes another language could not read? */
export const isHindi = (t: string): boolean => (t.match(/[\u0900-\u0963\u0970-\u097F]/g) ?? []).length > 2;

/** For the assistant: Aadhaar, phone and account numbers, PAN and e-mails out; amounts of up to 9 digits stay. */
export const keepAmounts = (text: string): string =>
  plainDigits(text)
    .replace(/[A-Z]{5}\s?\d{4}\s?[A-Z](?![A-Za-z])/gi, "[ID]")
    .replace(/\S+@\S+\.\S+/g, "[EMAIL]")
    .replace(/\+?\d(?:[\s-]?\d){9,}/g, "[NUMBER]")
    .slice(0, 1200);
