/**
 * The bot's own drafts (bot-draft.spec.ts): the drafting instructions, reading the model's answer, the owner's
 * commands, and the Word file. Which papers there are: documents.ts. Pure -- the service does the I/O.
 */
import { AlignmentType, Document, Packer, Paragraph, TextRun } from "docx";
import { documentById, type DraftKind, type DraftLang, LANG_HI } from "./documents.js";
import { langInside, readLang, talkKind } from "./draft-talk.js";
import { normDigits } from "./intake-rules.js";
import { lawNote } from "./law-book.js";
import { officeLawLines } from "./office-law.js";

/** The paper of a request: sale / mortgage from the intake's own questions, else the one chosen or named there. */
export function draftKind(deedType: string | undefined, said: string | null | undefined, doc?: string | null, detail?: string | null): DraftKind {
  if (deedType === "sale" || deedType === "mortgage") return documentById(deedType)!;
  return talkKind({ doc: doc ?? undefined, requested: said ?? "", detail });
}

// ---------------------------------------------------------------- the instructions

const LANGUAGE: Record<DraftLang, string> = {
  hi: `LANGUAGE: PURE HINDI. Every word of <DEED> in Hindi and in Devanagari letters, also names, places and banks that the papers have in English letters (एस.बी.आई., आर.टी.जी.एस.). English letters only inside numbers and codes: PAN, registration, e-stamp, UTR and vehicle numbers, IFSC, e-mail. Use the Hindi word where deeds have one (भूखण्ड, विक्रय प्रतिफल, पंजीयन, आधिपत्य, किरायेदार, साक्षी); a loan word only where Hindi deeds themselves use it (बैंक, चैक, स्टाम्प, फ्लैट). Digits 0-9. No Hinglish. A name that you had to bring from English into Hindi letters goes into FILL once, to be checked.`,
  en: `LANGUAGE: PURE ENGLISH. Every word of <DEED> in plain legal English and in Latin letters: no Hindi word and no Devanagari letter anywhere, not even in the title or beside the signatures. Names of persons and places as they are spelt on an Aadhaar or PAN card or another English paper among the papers; else in the usual spelling, and then once in FILL, to be checked. An Indian term without an English word stays in Latin letters, with its meaning in brackets the first time: khasra (survey number), patwari halka, tehsil, bhumiswami (landholder). The archive example and the customer's words are in Hindi: take over their order and content, never their words.`,
};

const HOUSE: Record<DraftLang, string> = {
  hi: `HOUSE FORMAT (where an archive example is given, its form comes first):
- First line: the title alone.
- Parties one after another: "विक्रेता - श्री क पुत्र श्री ख (आ.नं. XXXX XXXX 1234) (पेन नं. ...)", next line "निवासी - " with the whole address in this one line. Several persons numbered 1., 2.; every name written in full wherever it stands.
- Property as short lines: "भूखण्ड क्रमांक - ", "क्षेत्रफल - ... वर्गफुट यानि ... वर्गमीटर", farm land "सर्वे क्रमांक - ", "रकबा - ... हेक्टेयर"; then "जिसकी चतुर्सीमा निम्न प्रकार है:-" and four lines "पूरब - ", "पश्चिम - ", "उत्तर - ", "दक्षिण - ".
- What is agreed in paragraphs that begin "यह कि,". Money: "रूपये 12,50,000/- शब्देन बारह लाख पचास हजार रूपये".
- A deed ends: "अतएव यह लिखतम (नाम) (किसने) ने अपने पूर्ण होशो हवास में स्वस्थचित्त अवस्था में पढ़ व समझ कर बिना किसी दबाव के समक्ष गवाहान सम्पादित कर दिया जो सनद् रहे व वक्त जरूरत काम आवे। इति दिनांक ________", then the signature lines, then "साक्षीगण -" with two numbered witnesses.
- A letter (application, notice, reply): "प्रति," with office and place, "विषय - ", "संदर्भ - ", "महोदय,", short numbered paragraphs, "अतः निवेदन है कि" with the requests, "संलग्न - " as a list, "स्थान - ", "दिनांक - ", then name, address and signature of the sender. No witnesses.`,
  en: `HOUSE FORMAT:
- First line: the title alone, in capitals.
- Parties one after another: "SELLER: Shri A, son of Shri B (Aadhaar XXXX XXXX 1234) (PAN ...)", next line "Resident of: " with the whole address in this one line. Several persons numbered 1., 2.
- Property as short lines: "Plot No.: ", "Area: ... square feet, that is ... square metres", farm land "Khasra (survey) No.: ", "Area: ... hectare"; then "Bounded as follows:" and four lines "East: ", "West: ", "North: ", "South: ".
- What is agreed in short numbered clauses. Money: "Rs. 12,50,000/- (Rupees twelve lakh fifty thousand only)".
- A deed ends: "IN WITNESS WHEREOF the parties have read and understood this deed and have signed it of their own free will, in sound mind and in the presence of the witnesses, on ________ at ________.", then the signature lines, then "WITNESSES:" with two numbered witnesses (name, father's name, address).
- A letter (application, notice, reply): "To," with office and place, "Subject: ", "Reference: ", "Sir/Madam,", short numbered paragraphs, the prayer, "Enclosures:" as a list, "Place: ", "Date: ", then name, address and signature of the sender. No witnesses.`,
};

/** The drafting instructions for one language; what the paper itself is comes with the request (paperNotes). */
export const draftSystem = (lang: DraftLang): string => `You are the senior deed writer (दस्तावेज़ लेखक) of Nagrik Seva Kendra, Gwalior, Madhya Pradesh. You draft deeds, agreements, statements, applications and replies to notices for use in Madhya Pradesh: at the Sub-Registrar's office, before other offices, and between the parties.

LAW. Every draft must be right under:
- Registration Act 1908 (registrable instrument, parties' full identity, property description sufficient to identify it, execution and presentation by the right persons);
- Indian Stamp Act 1899 as applied in MP (Schedule 1-A): the instrument's true nature decides the duty, so write it so that its nature is exactly what is intended and no registrar can treat it as another instrument (e.g. a correction deed must not read like a fresh transfer, a release must be between co-owners, a gift must say no consideration);
- Transfer of Property Act 1882; MP Land Revenue Code 1959 for agricultural land (khasra/survey no., rakba in hectare, village, patwari halka, tehsil, district, bhumiswami).
In the text itself name a section, rule, circular or judgment only if it stands in THE PAPER or in LAW of the request, or in the customer's own papers; copy its name as it is given there. A deed or agreement hardly ever needs one; a letter to an office only where it helps. Never cite from memory. What you are not sure of goes into NOTES.

${LANGUAGE[lang]}

STYLE: short, clean, readable. Limited clauses, only what this paper needs, plain words a customer understands. No padding, no repeated recitals, no headings nobody needs. Dates DD-MM-YYYY. Money in figures and words.

FACTS: use only facts in the customer's papers, the request data and the instruction. Never invent a name, number, area, date, amount, event or reason, and never write something only because it would help him: a reply, an affidavit and an application hold true facts alone. What such a paper usually states but nobody told (used nowhere else, no earlier application, no loan or case on the property) may stand where the paper needs it, and goes into NOTES to be asked before signing. Anything missing or unreadable: write ________ (8 underscores) in its place and list it under FILL. Aadhaar: only the last four digits (XXXX XXXX 1234). Do not write any stamp duty or fee amount. The date of signing is ________ unless given; never an earlier date than today, whatever he asks.
Identity cards among the papers: take name, father's or husband's name and address from them.

${HOUSE[lang]}

EXAMPLES from this office's own archive may follow; personal details in them are masked. Follow their structure, headings and phrasing where they fit, never copy their facts.

ANSWER FORMAT: exactly these four blocks, nothing else:
<DEED>
(the full text: first line the title; at the end the signature lines this paper needs, with ________ for what is not known. If the request says that such a paper must not be written, leave this block empty and give the reason in NOTES)
</DEED>
<FILL>
(one line per blank left in the text, in Hindi; empty if none)
</FILL>
<NOTES>
(at most 4 short lines in Hindi for the owner of the office: inconsistencies in the papers, assumptions made, anything to check; empty if none)
</NOTES>
<CARDS>
(the numbers of the attached files that are identity cards: Aadhaar, PAN, voter ID, driving licence; counted from 1 in the order they are attached; empty if none)
</CARDS>`;

/** Which reply it is shows only in the notice itself: he may call a notice about his licence just "notice". */
const REPLIES = ["licence-reply", "licence-revision", "office-reply", "reply"];
/** What this paper is and the only law it may name. */
export function paperNotes(kind: DraftKind): string {
  const several = REPLIES.includes(kind.id);
  const kinds = several ? [kind, ...REPLIES.filter((id) => id !== kind.id).map((id) => documentById(id)!)] : [kind];
  const law = [...new Set(kinds.flatMap((k) => k.law ?? []))].map((id) => {
    const n = lawNote(id);
    return `- ${n.hi ? `${n.hi} | ${n.en} | ` : ""}${n.says}`;
  });
  const office = [...new Set(kinds.flatMap((k) => k.office ?? []))];
  const lines = [...law, office.length ? officeLawLines(office) : ""].filter(Boolean).join("\n");
  const what = several
    ? `THE PAPER: the answer to a notice or an order. The customer calls it: ${kind.english}. What the notice itself is about decides which of these you write:\n${kinds.map((k, i) => `${i + 1}. ${k.english} (${k.hindi}). ${k.guide}`).join("\n")}`
    : `THE PAPER: ${kind.english} (${kind.hindi}). ${kind.guide}`;
  return [what, lines && `LAW (name in Hindi | in English | what it says):\n${lines}`].filter(Boolean).join("\n\n");
}

/** Letters that belong to the other language: English words left in a Hindi draft, Hindi ones in an English draft. */
export function strayWords(deed: string, lang: DraftLang): string[] {
  const found = lang === "en" ? (deed.match(/[\u0900-\u097f]+/g) ?? []) : (deed.replace(/\S+@\S+/g, " ").match(/(?<![A-Za-z0-9])[A-Za-z][A-Za-z.]*(?![A-Za-z0-9])/g) ?? []).filter((w) => !CODE.test(w.replace(/\./g, "")));
  return [...new Set(found)].slice(0, 8);
}
/** Codes that stay in English letters: one or two letters of a plot number, the mask of an Aadhaar number, IDs. */
const CODE = /^(?:[A-Z]{1,2}|X+|PAN|UTR|IFSC|CIN|GSTIN|RERA|MPRERA|DIN|LLPIN|RTGS|NEFT|IMPS|UPI)$/;

export interface DraftAnswer {
  /** "" = such a paper must not be written; the reason is in `notes`. */
  deed: string;
  fill: string[];
  notes: string[];
  /** Which of the attached files are identity cards (from 1). */
  cards: number[];
}

/** The model's answer → text / blanks / notes; null when there is neither a text nor a reason. */
export function parseDraftAnswer(text: string): DraftAnswer | null {
  const block = (tag: string) => text.match(new RegExp(`<${tag}>\\s*([\\s\\S]*?)\\s*</${tag}>`))?.[1]?.trim() ?? "";
  const deed = block("DEED") || (text.includes("<DEED>") ? text.split("<DEED>")[1]!.trim() : "");
  const written = deed.length >= 120;
  const lines = (s: string) =>
    s
      .split("\n")
      .map((l) => l.replace(/^\s*(?:[-–•*]+\s*|\d{1,2}[.)]\s+)+/, "").trim()) // the mark of the list, never a number of the line itself ("11 माह")
      .filter((l) => l.length > 1);
  const notes = lines(block("NOTES")).slice(0, 6);
  if (!written && !(notes.length && text.includes("<DEED>"))) return null;
  const cards = [...new Set((block("CARDS").match(/\d+/g) ?? []).map(Number))].filter((n) => n > 0 && n <= 30);
  return { deed: written ? deed : "", fill: written ? lines(block("FILL")).slice(0, 20) : [], notes, cards };
}

export type DraftCommand =
  | { kind: "send"; ref: string | null; free?: boolean }
  | { kind: "change"; ref: string | null; change: string; lang?: DraftLang }
  | { kind: "cancel"; ref: string | null }
  | { kind: "again"; ref: string | null };

/**
 * The owner on a bot draft: "ड्राफ्ट AB12CD भेजो" / "draft ok" → to the customer (who is asked for the fee first, see
 * draft-pay.ts); "ड्राफ्ट AB12CD मुफ़्त भेजो" → without the fee;
 * "ड्राफ्ट AB12CD बदलो पिता का नाम ..." → redrafted; "ड्राफ्ट AB12CD English" → the same in the other language;
 * "ड्राफ्ट AB12CD रद्द" → dropped; "ड्राफ्ट AB12CD दोबारा" → written from the beginning.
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
  if (/^(?:दोबारा|दुबारा|फिर\s*से|(?:do|du)bara|phir\s*se|fir\s*se|again|retry)(?:\s*(?:बनाओ|बना\s*दो|करो|banao|bana\s*do|karo))?[\s.।!]*$/i.test(rest)) return { kind: "again", ref };
  const other = readLang(rest, false);
  if (other) return { kind: "change", ref, change: TRANSLATE[other], lang: other };
  const c = rest.match(/^(?:बदलो|बदलें|बदल\s*दो|badlo|badal\s*do|change|सुधारो|sudharo|ठीक\s*करो|thik\s*karo)\s*[:：\-–]?\s*([\s\S]{3,})$/i);
  if (c) {
    const lang = readLang(c[1]!, false) ?? (/\s/.test(c[1]!.trim()) && c[1]!.trim().split(/\s+/).length <= 6 ? langInside(c[1]!) : null);
    return { kind: "change", ref, change: lang && readLang(c[1]!, false) ? TRANSLATE[lang] : c[1]!.trim(), ...(lang ? { lang } : {}) };
  }
  return null;
}
const TRANSLATE: Record<DraftLang, string> = { hi: "पूरा ड्राफ्ट शुद्ध हिंदी में लिखो", en: "Write the whole draft in pure English" };

/** The text as a Word file (Mangal, English in Times New Roman; blanks highlighted for the writer). */
export async function deedDocx(text: string, lang: DraftLang = "hi"): Promise<Buffer> {
  const FONT = lang === "en" ? "Times New Roman" : "Mangal";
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

/** The message to the owner with the draft. `app` = munshi ji wrote it in the app; what the customer told him stands below. */
export function ownerDraftText(ref: string, kindHindi: string, a: DraftAnswer, customer: string, send: string[] = [`ग्राहक को भेजना हो: ड्राफ्ट ${ref} भेजो`], lang: DraftLang = "hi", app?: { said: string }): string {
  const out = [`${app ? "📲 ऐप में मुंशी जी ने" : "📝 बॉट ने"} ड्राफ्ट बनाया — अनुरोध ${ref} (${kindHindi}, ${LANG_HI[lang]}), ग्राहक ${customer}`];
  const said = app?.said.replace(/\s+/g, " ").trim() ?? "";
  if (said) out.push("", `ग्राहक ने बताया था: ${said.length > 700 ? `${said.slice(0, 700)} ...` : said}`);
  if (a.fill.length) out.push("", "भरना बाकी:", ...a.fill.slice(0, 8).map((f) => `• ${f}`), ...(a.fill.length > 8 ? [`• और ${a.fill.length - 8} जगह (फ़ाइल में पीले रंग से दिखेंगी)`] : []));
  if (a.notes.length) out.push("", "ध्यान दें:", ...a.notes.map((n) => `• ${n}`));
  const other = lang === "en" ? "Hindi" : "English";
  out.push("", ...send, `बदलना हो: ड्राफ्ट ${ref} बदलो <क्या बदलना है>`, `दूसरी भाषा में चाहिए: ड्राफ्ट ${ref} ${other}`, `न भेजना हो: ड्राफ्ट ${ref} रद्द`);
  return out.join("\n");
}

/** What the customer does with the finished paper, under the file. */
export const afterText = (kind: DraftKind | null): string => (kind?.after.length ? `\n\nआगे क्या करें:\n${kind.after.map((l) => `• ${l}`).join("\n")}` : "");
