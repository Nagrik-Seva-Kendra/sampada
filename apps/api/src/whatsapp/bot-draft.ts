/**
 * The bot's own drafts (bot-draft.spec.ts): the drafting rules, the deed kind
 * from the customer's words, reading the model's answer, the owner's
 * commands, and the Word file. Pure -- the service does the I/O.
 */
import { AlignmentType, Document, Packer, Paragraph, TextRun } from "docx";
import { normDigits } from "./intake-rules.js";

/** The office archive type to learn from, and the Hindi name, for a request. */
export interface DraftKind {
  archiveType: string;
  hindi: string;
}

const KINDS: { re: RegExp; kind: DraftKind }[] = [
  { re: /संशोधन|सुधार|शुद्धि|त्रुटि|गलती|ग़लती|गलत|galti|galat|sudhar|sanshodhan|sansodhan|sanshodan|amend|correction|rectif/i, kind: { archiveType: "amendment-deed", hindi: "संशोधन विलेख" } },
  { re: /हक\s*त्याग|हकत्याग|रिलीज|release|hak\s*tyag/i, kind: { archiveType: "release-deed", hindi: "हक त्याग पत्र" } },
  { re: /दान|गिफ्ट|gift|daan|\bdan\b|dan\s*patr|danpatr/i, kind: { archiveType: "gift-deed", hindi: "दान पत्र" } },
  { re: /वसीयत|will|vasiyat|wasiyat/i, kind: { archiveType: "will-deed", hindi: "वसीयतनामा" } },
  { re: /बंटवारा|बँटवारा|विभाजन|partition|batwara|bantwara/i, kind: { archiveType: "partition-deed", hindi: "बंटवारा (विभाजन) पत्र" } },
  { re: /मुख्तार|पावर|power\s*of\s*attorney|\bpoa\b|mukhtar/i, kind: { archiveType: "power-of-attorney", hindi: "मुख्तारनामा" } },
  { re: /किराया|लीज़|लीज|पट्टा|lease|kiraya/i, kind: { archiveType: "lease-deed", hindi: "किरायानामा / पट्टा विलेख" } },
  { re: /निर्मोचन|reconvey|मुक्ति|loan\s*(close|khatam)/i, kind: { archiveType: "reconveyance-deed", hindi: "निर्मोचन (पुनर्हस्तांतरण) विलेख" } },
  { re: /अनुबंध|इकरार|agreement|anubandh|ikrar/i, kind: { archiveType: "agreement", hindi: "अनुबंध पत्र" } },
];

/** sale / mortgage from the intake; "other" read from what the customer wrote. */
export function draftKind(deedType: string | undefined, said: string | null | undefined): DraftKind {
  if (deedType === "sale") return { archiveType: "sale-deed", hindi: "विक्रय पत्र" };
  if (deedType === "mortgage") return { archiveType: "equitable-mortgage-deed", hindi: "बंधक पत्र (साम्यिक बंधक)" };
  const s = said ?? "";
  for (const k of KINDS) if (k.re.test(s)) return k.kind;
  return { archiveType: "agreement", hindi: s.trim().slice(0, 60) || "दस्तावेज़" };
}

/** A deed named in the customer's words ("sansodhan", "दान पत्र"); null when none is. */
export function namedKind(said: string): DraftKind | null {
  for (const k of KINDS) if (k.re.test(said)) return k.kind;
  return null;
}

/** "draft bana doge kya sansodhan ka", "दान पत्र बनवाना है": asks for a deed to be made. */
export function wantsDeedMade(text: string): DraftKind | null {
  const kind = namedKind(text);
  if (!kind) return null;
  // "sansodhan kya hota hai?", "daan patra me kitna kharcha": a question / a cost, not "make one".
  if (/kya\s*hot|क्या\s*होत|matlab|मतलब|kitna|kitni|कितना|कितनी|kharch|खर्च|fees?\b|फीस|duty|ड्यूटी|stamp|स्टाम्प|स्टांप/i.test(text)) return null;
  const want =
    /draft|ड्राफ्ट|ड्राफ़्ट|बन(वा|ा)|ban(wa|a)|bnwa|bna|चाहिए|chahiye|chaiye|करवा|karwa|krwa|लिख(वा|ना)|likh|कराना|karana|करना|karna|krna|सुधार|sudhar|ठीक|theek|thik|बदल|badal/i;
  return want.test(text) ? kind : null;
}

/** The answer to "draft bana doge?": yes, and what to send. */
export function draftWelcome(kind: DraftKind): string {
  const correction = kind.archiveType === "amendment-deed";
  return [
    `हाँ, ${kind.hindi} का ड्राफ्ट हम बना देंगे ✅`,
    correction
      ? "1. पुरानी रजिस्ट्री की PDF या सभी पन्नों की साफ़ फ़ोटो भेजें\n2. लिखें क्या गलत है और सही क्या होना चाहिए (जैसे: क्रेता के पिता का नाम अरुण प्रताप गलत है, सही अंत राम है)"
      : "1. संपत्ति की पुरानी रजिस्ट्री / कागज़ की PDF या फ़ोटो भेजें\n2. मुख्य बातें लिखें — किसके बीच, कौन सी संपत्ति, क्या शर्तें",
    "ड्राफ्ट बनते ही जाँच के बाद यहीं भेजा जाएगा।",
  ].join("\n");
}

/** True when the customer's words ask for a correction deed. */
export const isCorrection = (said: string | null | undefined) => draftKind("other", said).archiveType === "amendment-deed";

export const BOT_DRAFT_SYSTEM = `You are the senior deed writer (दस्तावेज़ लेखक) of Nagrik Seva Kendra, Gwalior, Madhya Pradesh. You draft registrable deeds in Hindi (Devanagari) for the Sub-Registrar offices of Madhya Pradesh.

LAW — every draft must be correct under:
- Registration Act 1908 (registrable instrument, parties' full identity, property description sufficient to identify it, execution and presentation by the right persons);
- Indian Stamp Act 1899 as applied in MP (Schedule 1-A): the instrument's true nature decides the duty, so write the deed so its nature is exactly what is intended and no registrar can treat it as another instrument (e.g. a correction deed must not read like a fresh transfer, a release must be between co-owners, a gift must say no consideration);
- Transfer of Property Act 1882 (sale s.54, mortgage s.58, gift s.122-123, lease s.105, release/relinquishment);
- MP Land Revenue Code 1959 for agricultural land (khasra/survey no., rakba in hectare, village, patwari halka, tehsil, district, bhumiswami).

STYLE — short, clean, readable: limited clauses, only what this deed needs, plain Hindi a customer understands. No padding, no repeated recitals, no English except proper names and registration numbers. Dates DD-MM-YYYY. Money in figures and words.

FACTS — use only facts in the customer's papers, the request data and the instruction. Never invent a name, number, area, date or amount. Anything missing or unreadable: write ________ (8 underscores) in its place and list it under FILL. Aadhaar: only the last four digits (XXXX XXXX 1234). Do not write any stamp duty or fee amount.

CORRECTION DEED (संशोधन विलेख), when asked: parties are the same parties as the original deed; recite the original deed (type, date, registration number / e-registry no., office); say exactly what was written wrongly and what is correct, at each place it occurs; state that no new transfer takes place, no consideration is paid, the property, area, boundaries, amount and all other terms remain as in the original deed, and this deed shall be read as part of the original deed. Correct only what the instruction asks; if the papers show another inconsistency, do not change it — mention it under NOTES.

EXAMPLES from this office's own archive may follow; personal details in them are masked. Follow their structure, headings and phrasing where they fit, never copy their facts.

ANSWER FORMAT — exactly these three blocks, nothing else:
<DEED>
(the full deed text: first line the title; then paragraphs; numbered clauses where needed; at the end signature lines for each party and two witnesses with ________ for name, father's name, address)
</DEED>
<FILL>
(one line per blank left in the deed, in Hindi; empty if none)
</FILL>
<NOTES>
(at most 4 short lines in Hindi for the owner: inconsistencies in the papers, assumptions made, anything to check; empty if none)
</NOTES>`;

export interface DraftAnswer {
  deed: string;
  fill: string[];
  notes: string[];
}

/** The model's answer → deed / blanks / notes; null when there is no deed in it. */
export function parseDraftAnswer(text: string): DraftAnswer | null {
  const block = (tag: string) => text.match(new RegExp(`<${tag}>\\s*([\\s\\S]*?)\\s*</${tag}>`))?.[1]?.trim() ?? "";
  const deed = block("DEED") || (text.includes("<DEED>") ? text.split("<DEED>")[1]!.trim() : "");
  if (deed.length < 200) return null;
  const lines = (s: string) =>
    s
      .split("\n")
      .map((l) => l.replace(/^[-•*\d.)\s]+/, "").trim())
      .filter((l) => l.length > 1);
  return { deed, fill: lines(block("FILL")).slice(0, 20), notes: lines(block("NOTES")).slice(0, 6) };
}

export type DraftCommand =
  | { kind: "send"; ref: string | null; free?: boolean }
  | { kind: "change"; ref: string | null; change: string }
  | { kind: "cancel"; ref: string | null };

/**
 * The owner on a bot draft: "ड्राफ्ट AB12CD भेजो" / "draft ok" → to the customer (who is asked for the fee first, see
 * draft-pay.ts); "ड्राफ्ट AB12CD मुफ़्त भेजो" → without the fee;
 * "ड्राफ्ट AB12CD बदलो पिता का नाम ..." → redrafted; "ड्राफ्ट AB12CD रद्द" → dropped.
 * The ref may be left out when only one draft waits.
 */
export function parseDraftCommand(text: string): DraftCommand | null {
  const t = normDigits(text).normalize("NFC").trim();
  const m = t.match(/^(?:ड्राफ्ट|ड्राफ़्ट|draft|drafat|drft)\b\s*([\s\S]*)$/i) ?? t.match(/^(?:ड्राफ्ट|ड्राफ़्ट)\s*([\s\S]*)$/);
  if (!m) return null;
  let rest = m[1]!.trim();
  const first = rest.match(/^#?([A-Za-z0-9]{6})(?=\s|$)/);
  const COMMAND = /^(cancel|change|sudhar|bhejdo|okayyy)$/i;
  const ref = first && (/\d/.test(first[1]!) || !COMMAND.test(first[1]!)) ? first[1]!.toUpperCase() : null;
  if (ref) rest = rest.slice(first![0].length).trim();
  const free = rest.match(/^(?:मुफ़?्त|फ्री|free|muft|mufat|बिना\s*(?:पैस[ाेों]*|फ़?ीस|शुल्क)|bina\s*(?:pais[ae]|fees?|shulk))\s*(?:में|मे|के|लिए|mein|me|ke|liye)?\s*([\s\S]*)$/i);
  if (free) rest = free[1]!.trim() || "भेजो";
  if (/^(भेजो|भेज\s*दो|bhejo|bhej\s*do|send|ok|okay|ठीक(\s*है)?|thik(\s*hai)?|theek(\s*hai)?|हाँ|हां|haan|han|ha|yes|sahi|सही)[\s.।!]*$/i.test(rest)) return { kind: "send", ref, ...(free ? { free: true } : {}) };
  if (free) return null;
  if (/^(रद्द|radd|cancel|हटाओ|hatao|मत\s*भेजो|mat\s*bhejo)[\s.।!]*$/i.test(rest)) return { kind: "cancel", ref };
  const c = rest.match(/^(?:बदलो|बदलें|बदल\s*दो|badlo|badal\s*do|change|सुधारो|sudharo|ठीक\s*करो|thik\s*karo)\s*[:：\-–]?\s*([\s\S]{3,})$/i);
  if (c) return { kind: "change", ref, change: c[1]!.trim() };
  return null;
}

/** The deed text as a Word file (Mangal; blanks highlighted for the writer). */
export async function deedDocx(text: string): Promise<Buffer> {
  const FONT = "Mangal";
  const run = (t: string, o: { bold?: boolean; size?: number; highlight?: boolean } = {}) =>
    new TextRun({ text: t, font: { name: FONT, cs: FONT } as any, size: o.size ?? 24, sizeComplexScript: o.size ?? 24, bold: o.bold, boldComplexScript: o.bold, highlight: o.highlight ? "yellow" : undefined });
  const runs = (line: string, bold = false) =>
    line
      .split(/(_{4,}|\[[^\]]{1,60}\])/)
      .filter(Boolean)
      .map((part) => run(part, { bold, highlight: /^(_{4,}|\[[^\]]{1,60}\])$/.test(part) }));
  const lines = text.replace(/\r/g, "").split("\n");
  const first = lines.findIndex((l) => l.trim());
  const children: Paragraph[] = [];
  lines.forEach((raw, i) => {
    const l = raw.trim();
    if (!l) return;
    if (i === first) {
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [run(l.replace(/^#+\s*/, ""), { bold: true, size: 32 })] }));
      return;
    }
    if (/^\(.{3,80}\)$/.test(l) && lines.slice(first + 1, i).every((x) => !x.trim())) {
      // "(पंजीकृत विक्रय पत्र में त्रुटि सुधार)" right under the title.
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [run(l)] }));
      return;
    }
    const heading = /^#{1,3}\s+/.test(l) || (/^\*\*.+\*\*$/.test(l) && l.length < 80);
    const clean = l.replace(/^#{1,3}\s+/, "").replace(/\*\*/g, "");
    children.push(
      new Paragraph({
        alignment: heading ? AlignmentType.LEFT : AlignmentType.JUSTIFIED,
        spacing: { before: heading ? 160 : 0, after: 140, line: 330 },
        keepNext: heading,
        children: runs(clean, heading),
      }),
    );
  });
  const doc = new Document({
    styles: { default: { document: { run: { font: FONT, size: 24 } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1418, right: 1134 } } }, children }],
  });
  return Packer.toBuffer(doc);
}

/** The message to the owner with the draft. */
export function ownerDraftText(ref: string, kindHindi: string, a: DraftAnswer, customer: string, send: string[] = [`ग्राहक को भेजना हो: ड्राफ्ट ${ref} भेजो`]): string {
  const out = [`📝 बॉट ने ड्राफ्ट बनाया — अनुरोध ${ref} (${kindHindi}), ग्राहक ${customer}`];
  if (a.fill.length) out.push("", "भरना बाकी:", ...a.fill.slice(0, 8).map((f) => `• ${f}`));
  if (a.notes.length) out.push("", "ध्यान दें:", ...a.notes.map((n) => `• ${n}`));
  out.push("", ...send, `बदलना हो: ड्राफ्ट ${ref} बदलो <क्या बदलना है>`, `न भेजना हो: ड्राफ्ट ${ref} रद्द`);
  return out.join("\n");
}

/** Asked of the customer for a non-sale/mortgage document before it is drafted. */
export function otherDetailQuestion(said: string | null | undefined): string {
  if (isCorrection(said))
    return "पुरानी रजिस्ट्री में क्या गलत लिखा है और सही क्या होना चाहिए? एक संदेश में लिखें (जैसे: पिता का नाम अरुण प्रताप गलत है, सही अंत राम है)।\nपुरानी रजिस्ट्री की PDF / फ़ोटो नहीं भेजी हो तो वह भी भेज दें।";
  return "इस दस्तावेज़ की मुख्य बातें एक संदेश में लिखें — किसके बीच, कौन सी संपत्ति, क्या शर्तें (जो पता हो)।\nसंपत्ति की पुरानी रजिस्ट्री / कागज़ की PDF या फ़ोटो भी भेज दें।";
}
