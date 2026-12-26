/**
 * A draft that munshi ji wrote in the calculator app, ordered here (munshi-order.spec.ts). The app shows its first
 * lines; the button under them opens this bot with "ड्राफ्ट नंबर: NSK-M-…". The bot asks the app's server for the
 * whole text, the office checks it, and the customer gets it as every other draft: ₹99, then the Word file.
 * Pure: the number, what the app's server brings, and the words. The service does the rest.
 */
import { z } from "zod";
import { DOCUMENT_IDS, documentById, type DraftKind, LANG_HI } from "./documents.js";
import { asksMoney, type DraftPay } from "./draft-pay.js";

/** No 0, O, 1 and I: it may be read out or typed. */
const REF = "[A-HJ-NP-Z2-9]{10}";
/** The draft's number in a message, in capitals; null = none. */
export const munshiRefIn = (text: string): string | null => new RegExp(`(?<![A-Za-z0-9])NSK-M-(${REF})(?![A-Za-z0-9])`, "i").exec(text)?.[1]?.toUpperCase() ?? null;

const lines = (max: number, each: number) => z.array(z.string().transform((s) => s.trim().slice(0, each))).transform((l) => l.filter(Boolean).slice(0, max)).default([]);
export const MUNSHI_DRAFT = z.object({
  ref: z.string().regex(new RegExp(`^${REF}$`)),
  /** documents.ts */
  kind: z.string().refine((k) => k === "other" || DOCUMENT_IDS.includes(k)),
  lang: z.enum(["hi", "en"]),
  /** Its first line, for a paper that has no row of its own. */
  title: z.string().max(300).default(""),
  deed: z.string().min(60).max(90_000),
  fill: lines(20, 300),
  notes: lines(6, 500),
  /** What he told munshi ji: for the office's check, and when the draft is changed later. */
  said: z.string().max(30_000).default(""),
});
export type MunshiDraft = z.infer<typeof MUNSHI_DRAFT>;
export const munshiKind = (d: Pick<MunshiDraft, "kind" | "title">): DraftKind => documentById(d.kind, d.title)!;

/** The answer to a draft's number that came for the first time. */
export function orderedText(kind: DraftKind, lang: MunshiDraft["lang"], ref: string, pay: DraftPay | null): string {
  const steps = ["ऑफिस इसे पढ़ कर जाँचेगा।", ...(pay && asksMoney(pay) ? [`जाँच के बाद यहीं ₹${pay.price} का QR आएगा (ऑफिस का शुल्क, सरकारी फीस नहीं)। अभी कुछ नहीं देना है।`, "पैसा दिखते ही पूरे ड्राफ्ट की Word फ़ाइल यहीं आ जाएगी।"] : ["जाँच के बाद पूरे ड्राफ्ट की Word फ़ाइल यहीं आ जाएगी।"])];
  return [
    `✅ मुंशी जी का बनाया ड्राफ्ट मिल गया: ${kind.hindi}, ${LANG_HI[lang]}`,
    `अनुरोध नंबर: ${ref}`,
    "",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    kind.papers ? `जाँच के लिए ${kind.papers} की साफ़ फ़ोटो या PDF यहीं भेज दें।` : "इससे जुड़ा कोई कागज़ हो तो उसकी साफ़ फ़ोटो या PDF भी यहीं भेज दें।",
  ].join("\n");
}
/** The same number once more: how it stands. */
export function againText(ref: string, status: string | undefined): string {
  if (status === "SENT") return `अनुरोध ${ref}: यह ड्राफ्ट आपको यहीं भेजा जा चुका है। कुछ बदलवाना हो तो लिख दें क्या बदलना है।`;
  if (status === "CANCELLED") return `अनुरोध ${ref}: इस ड्राफ्ट के बारे में ऑफिस आपसे बात करेगा। फ़ोन: 78984 75648`;
  return `अनुरोध ${ref}: आपका ड्राफ्ट ऑफिस में है, जाँच हो रही है। हो जाने पर यहीं बताएँगे।`;
}
export const OTHERS_DRAFT = "यह ड्राफ्ट नंबर किसी दूसरे WhatsApp नंबर से आ चुका है। अपना ड्राफ्ट ऐप में मुंशी जी से बनवा लें, या यहीं लिख दें कि क्या बनवाना है।";
export const NO_SUCH_DRAFT = "यह ड्राफ्ट नंबर नहीं मिला। बने हुए ड्राफ्ट 7 दिन तक रखे जाते हैं। ऐप में मुंशी जी से दोबारा बनवा लें, या यहीं लिख दें कि क्या बनवाना है।";
export const NOT_NOW = "अभी ऐप से आपका ड्राफ्ट नहीं आ पाया। थोड़ी देर में यही संदेश फिर भेज दें। ऑफिस को भी बता दिया है। फ़ोन: 78984 75648";
/** One of the photos for the check has come. */
export const paperForCheck = (ref: string, link: string): string => `📎 अनुरोध ${ref} (ऐप का ड्राफ्ट): ग्राहक जाँच के लिए कागज़ भेज रहा है।\nदेखें: ${link}\nड्राफ्ट में लेना हो तो लिखें: ड्राफ्ट ${ref} बदलो नए पन्नों के हिसाब से`;
