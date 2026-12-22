import {
  type ColonyDeedPreview,
  type ColonyGuidelineRow,
  type ColonyPartner,
  type ColonyProjectKind,
  type ColonySetupSuggestion,
  type ColonySource,
  type ColonySourced,
} from "@sampada/shared";
import { flatValue, GUIDELINE_DATA, type GuidelineEntry, plotAreaToSqm, plotValue, rupees, stampDuty } from "../whatsapp/guideline/calculator.js";
import { metresToFeet, missingMarkers, sqmToSqft } from "./colony-rules.js";

/**
 * Pure rules for "Setup from the old deeds": what an old sale deed of a colony /
 * commercial project says (developer, partner pair, development permission and
 * maintenance paragraphs, place, the plot / unit with its block), the merged
 * suggestion across many deeds, the marked standard text, the guideline value
 * from the office calculator, and the checks on a generated deed. No party's
 * Aadhaar / PAN / mobile ever goes into the standard text. Deeds typed in Word
 * carry invisible joiners ("ब्‍लॉक", "इन्‍फ्राटेक"): every rule reads cleaned text.
 */

const DEV = "०१२३४५६७८९";
export const asciiDigits = (s: string) => s.replace(/[०-९]/g, (d) => String(DEV.indexOf(d)));
/** Zero-width joiners / non-joiners, BOM and NBSP out; CRLF → LF. */
export const cleanText = (s: string) => s.replace(/[​-‍﻿]/g, "").replace(/ /g, " ").replace(/\r/g, "").replace(/ाॅ|ॅा/g, "ॉ");
const norm = (s: string) => asciiDigits(cleanText(s)).replace(/[़]/g, "").replace(/\s+/g, " ").trim();
const key = (s: string) => norm(s).replace(/[\s,।.:;()-]/g, "").toLowerCase();

// ---------- personal data out ----------
/** Aadhaar, PAN, mobile and e-mail → "____" (the standard text never carries a party's ids). */
export function maskIds(text: string): string {
  return text
    .replace(/(?<![\d०-९])[2-9२-९][\d०-९]{3}[\s-]?[\d०-९]{4}[\s-]?[\d०-९]{4}(?![\d०-९])/g, "____")
    .replace(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/gi, "____")
    .replace(/(?<![\d०-९])(?:\+?91[\s-]?)?[6-9६-९][\d०-९]{9}(?![\d०-९])/g, "____")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "____");
}

// ---------- recognisers (on cleaned text) ----------
const SELLER_HEAD = /^\s*(विक्रेता|विक्रयकर्ता)\s*(पक्ष|गण)?/;
const BUYER_HEAD = /^\s*(क्रेता|क्रयकर्ता)\s*(पक्ष|गण)?/;
const DEV_RE = /(अनुमति|स्वीकृति|अनुज्ञा|अनुज्ञप्ति|परमिशन|permission|नगर तथा ग्राम निवेश|टी\.?\s*एन\.?\s*सी\.?\s*पी|T\s*&\s*C\s*P|रेरा|RERA|कॉलोनी\s*सेल|विकास\s*अनुमति)/i;
const DEV_REF_RE = /(क्रमांक|क्र\.|नं\.|No\.?|दिनांक)/i;
/** "मेंटेनेंस" in every spelling the deeds use (मेन्टेनेन्स, मेंटीनेंस, मेन्टीनेंस …). */
const MAINT_WORD = "मे(?:ं|न्)ट[ेी]ने(?:ं|न्)स";
export const MAINT_RE = new RegExp(`(रख-?\\s*रखाव|${MAINT_WORD}|अनुरक्षण|maintenance)`, "i");
const PLOT_LINE = /^\s*(कुल\s*(?:क्षेत्रफल|एरिया)|ब्लॉक|ब्लाक|block\b|प्ला(ट|ॅट)\s*(क्रमांक|नं|नंबर|क्र)|क्षेत्रफल|रकबा|(दुकान|शॉप|shop|यूनिट|इकाई)\s*(क्रमांक|नं|नंबर|no)?|(भूतल|प्रथम|द्वितीय|तृतीय|चतुर्थ|पंचम)\s*तल|तल\s*[-:]|मंजिल|मंज़िल|प्रकोष्ठ\s*\/?\s*(?:SHOP\s*)?(?:क्रमांक|नं)|फ्लोर\s*[-:]|एरिया\s*[-:])/i;
const DIRS = "(पूर्व|पूरब|पश्चिम|पश्चिमी|उत्तर|दक्षिण)";
const BOUNDARY_LINE = new RegExp(`^\\s*${DIRS}\\s*(में|दिशा में|दिशा)?\\s*[-:]`);
const BOUNDARY_HEAD = /चतुःसीमा|चतुर्सीमा|चौहद्दी|चतुरसीमा/;
const AMOUNT = /(\d[\d,]*\s*\/-|(?:रु|रू)\.?\s*\d|रूपये\s*\d|\d[\d,]{4,}\s*(?:रूपये|रुपये))/;
const PAY_WORD = /(कीमत|बिक्रीधन|बिक्री\s*धन|विक्रय\s*धन|प्रतिफल|विक्रय\s*(?:मूल्य|राशि))/;
const PAY_MODE = /(UTR|चैक|चेक|cheque|आर\.?\s*टी\.?\s*जी\.?\s*एस|RTGS|NEFT|एन\.?\s*ई\.?\s*एफ\.?\s*टी|डी\.?\s*डी\.?|डिमांड\s*ड्राफ्ट|नकद|यू\.?\s*पी\.?\s*आई|UPI|बैंक\s*ड्राफ्ट)/i;
const PAY_END = /लेना\s*देना\s*(कुछ\s*)?शेष\s*नहीं|लेन\s*देन\s*शेष\s*नहीं/;
const SHOP_RE = /(दुकान|शॉप|shop|यूनिट|unit|कार्यालय\s*क्रमांक|ऑफिस\s*क्रमांक)\s*(क्रमांक|नं\.?|नंबर|no\.?)?\s*[-:]?\s*([A-Z]{0,3}\s*-?\s*\d{1,4}[A-Z]?)/i;
const FLOOR_RE = /(भूतल|ग्राउंड\s*फ्लोर|प्रथम\s*तल|द्वितीय\s*तल|तृतीय\s*तल|चतुर्थ\s*तल|पंचम\s*तल|(?:ground|first|second|third|fourth|fifth)\s*floor|लोअर\s*ग्राउंड|अपर\s*ग्राउंड)/i;
const MASTER_DEED = /मास्टर\s*डीड|master\s*deed/i;

const MAINT_SUBJECT = new RegExp(`(रख-?\\s*रखाव|${MAINT_WORD}\\s*राशि|प्रति\\s*वर्ग\\s*फुट|प्रतिवर्गफुट|सोसायटी|अनुरक्षण)`);
const POSSESSION = /(रिक्त|मूर्तिमंत|कब्जा\s*(?:सौंप|दे\s*दिया|प्राप्त)|आधिपत्य)/;
/**
 * A paragraph whose subject is maintenance (रख-रखाव / मेन्टेनेन्स राशि / प्रतिवर्गफुट /
 * सोसायटी) -- not the possession paragraph that merely mentions "मेन्टेनेन्स चार्ज".
 */
function isMaintPara(p: string): boolean {
  if (!MAINT_RE.test(p)) return false;
  const first = p.split("।")[0] ?? p;
  if (MAINT_RE.test(first) && !POSSESSION.test(first)) return true;
  return MAINT_SUBJECT.test(p) && !POSSESSION.test(p);
}

const lineIsPayment = (l: string) => (PAY_WORD.test(l) && AMOUNT.test(l)) || (PAY_MODE.test(l) && AMOUNT.test(l)) || PAY_END.test(l);
const hasPlotLines = (p: string) => p.split("\n").some((l) => PLOT_LINE.test(l) || BOUNDARY_LINE.test(l));

type ParaKind = "seller" | "buyer" | "dev" | "maint" | "payment" | "other";
/** One paragraph's role -- the same rule decides what is extracted into a field and what becomes a marker. */
export function paraKind(p: string): ParaKind {
  if (SELLER_HEAD.test(p)) return "seller";
  if (BUYER_HEAD.test(p)) return "buyer";
  if (hasPlotLines(p)) return "other";
  if (isMaintPara(p)) return "maint";
  if (DEV_RE.test(p) && DEV_REF_RE.test(p) && !PAY_WORD.test(p)) return "dev";
  if (p.split("\n").every((l) => !l.trim() || lineIsPayment(l)) || (PAY_WORD.test(p) && AMOUNT.test(p))) return "payment";
  return "other";
}

/** Paragraphs (blank-line separated), cleaned. */
const paragraphs = (content: string) =>
  cleanText(content)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

// ---------- blocks ----------
const HINDI_BLOCK: Record<string, string> = { ए: "A", बी: "B", सी: "C", डी: "D", ई: "E", एफ: "F", जी: "G", एच: "H", एलआईजी: "LIG", एमआईजी: "MIG", एचआईजी: "HIG", ईडब्ल्यूएस: "EWS" };
const BLOCK_TOKEN = "(LIG|MIG|HIG|EWS|[A-Za-z]|एल\\.?\\s*आई\\.?\\s*जी\\.?|एम\\.?\\s*आई\\.?\\s*जी\\.?|एच\\.?\\s*आई\\.?\\s*जी\\.?|ई\\.?\\s*डब्ल्यू\\.?\\s*एस\\.?|एफ|एच|बी|सी|डी|जी|ए|ई)(?![\\u0900-\\u097FA-Za-z])";
/** "ई" / "बी" / "एल.आई.जी." / "e" → "E" / "B" / "LIG" / "E". */
export function normalizeBlock(raw: string): string {
  const s = raw.replace(/[.\s]/g, "");
  return HINDI_BLOCK[s] ?? s.toUpperCase();
}
/** "04" → "4", "12a" → "12A". */
const normPlotNo = (n: string) => n.replace(/^0+(?=\d)/, "").toUpperCase();

const BLOCK_WORD = "(?:ब्लॉक|ब्लाक|ब्लोक|ब्लौक|block)";
const LIST_SEP = "\\s*(?:,|&|एवं|और|तथा|व(?=\\s))\\s*";
const ITEM = `(?:${BLOCK_TOKEN}\\s*[-/]?\\s*)?(\\d{1,4}[A-Za-z]?)(?!\\d)`;

/** The block named in one line: "ब्‍लॉक - डी" → "D" (whole-token match). */
function blockInLine(l: string): string | null {
  const m = l.match(new RegExp(`${BLOCK_WORD}\\s*(?:नं\\.?|क्रमांक|क्र\\.?)?\\s*[-:]?\\s*${BLOCK_TOKEN}`, "i"));
  return m ? normalizeBlock(m[1]!) : null;
}

/** Most common block among "डी-18" / "ए-4" style neighbours in the boundary lines (a tie is no answer). */
function neighbourBlock(lines: string[]): string | null {
  const count = new Map<string, number>();
  for (const l of lines.filter((x) => BOUNDARY_LINE.test(x))) {
    for (const m of l.matchAll(new RegExp(`${BLOCK_TOKEN}\\s*[-/]\\s*\\d{1,4}`, "gi"))) {
      const b = normalizeBlock(m[1]!);
      count.set(b, (count.get(b) ?? 0) + 1);
    }
  }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1]);
  return best.length && (best.length === 1 || best[0]![1] > best[1]![1]) ? best[0]![0] : null;
}

export interface SoldPlotRef {
  /** null: the deed does not say -- the owner fills it by hand. */
  block: string | null;
  plotNo: string;
  /** Where the block came from. */
  blockFrom: "plotNo" | "blockLine" | "title" | "neighbours" | null;
}

/**
 * The plot(s) a deed sells. The sold plot line is the first "प्लाट क्रमांक …"
 * line that is not a boundary line; it may list several ("05 व 06",
 * "9, 10 व 11", "E-43 (कॉर्नर)"). Block per plot: its own prefix ("बी-04"),
 * else the "ब्लॉक - डी" line next to it (never one elsewhere in the deed),
 * else the title, else the most common block of the neighbours in the
 * boundary lines, else unknown (null).
 */
export function soldPlotsOf(text: string, title = ""): { plots: SoldPlotRef[]; corner: boolean } {
  const lines = asciiDigits(cleanText(text)).split("\n");
  const PLOT_LABEL = /प्ला(?:ट|ॅट)\s*(?:क्रमांक|नं\.?|नंबर|क्र\.?|न\.)/;
  const idx = lines.findIndex((l) => !BOUNDARY_LINE.test(l) && PLOT_LABEL.test(l));
  const titleA = asciiDigits(cleanText(title));
  const titleM = titleA.match(new RegExp(`${BLOCK_TOKEN}\\s*[-/]\\s*(\\d{1,4})(?!\\d)`, "i"));
  if (idx < 0) {
    if (!titleM) return { plots: [], corner: false };
    return { plots: [{ block: normalizeBlock(titleM[1]!), plotNo: normPlotNo(titleM[2]!), blockFrom: "title" }], corner: false };
  }
  const rest = lines[idx]!.replace(/^.*?प्ला(?:ट|ॅट)\s*(?:क्रमांक|नं\.?|नंबर|क्र\.?|न\.)\s*[-:]?\s*/, "");
  const corner = /कॉर्नर|कोर्नर|corner/i.test(rest);
  const listText = rest.replace(/\([^)]*\)/g, " ").replace(/कॉर्नर|कोर्नर|corner/gi, " ");
  const list = listText.match(new RegExp(`^\\s*${ITEM}(?:${LIST_SEP}${ITEM})*`, "i"))?.[0] ?? "";
  const items = [...list.matchAll(new RegExp(ITEM, "gi"))].map((m) => ({ own: m[1] ? normalizeBlock(m[1]) : null, no: normPlotNo(m[2]!) }));
  if (!items.length) return { plots: [], corner };
  let near: string | null = null;
  for (const k of [idx, idx + 1, idx + 2, idx + 3, idx - 1, idx - 2, idx + 4, idx + 5]) {
    const l = lines[k];
    if (l === undefined || BOUNDARY_LINE.test(l)) continue;
    near = blockInLine(l);
    if (near) break;
  }
  const fromTitle = titleM ? normalizeBlock(titleM[1]!) : blockInLine(titleA);
  const fromNeighbours = neighbourBlock(lines.slice(idx, idx + 25));
  return {
    corner,
    plots: items.map(({ own, no }): SoldPlotRef => {
      if (own) return { block: own, plotNo: no, blockFrom: "plotNo" };
      if (near) return { block: near, plotNo: no, blockFrom: "blockLine" };
      if (fromTitle) return { block: fromTitle, plotNo: no, blockFrom: "title" };
      if (fromNeighbours) return { block: fromNeighbours, plotNo: no, blockFrom: "neighbours" };
      return { block: null, plotNo: no, blockFrom: null };
    }),
  };
}

/** Block + plot no. of the (first) plot a deed sells. */
export function blockAndPlot(text: string, title = ""): { block: string; plotNo: string } | null {
  const p = soldPlotsOf(text, title).plots[0];
  return p ? { block: p.block ?? "", plotNo: p.plotNo } : null;
}

// ---------- shop units ----------
const UNIT_PREFIX_FLOOR: Record<string, string> = { LG: "Lower Ground", UG: "Upper Ground", GF: "Ground", FF: "First", SF: "Second", TF: "Third" };
const HUNDREDS_FLOOR = ["Ground", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth"];
const UNIT_ITEM = "(?:(LG|UG|GF|FF|SF|TF)\\s*-?\\s*)?(\\d{1,4})(?:\\s*\\(\\s*([A-Z])\\s*\\)|\\s?([A-Z])(?![A-Za-z]))?(?:\\s*\\(\\s*([\\d.,]+)\\s*(?:वर्गफुट|वर्ग\\s*फुट|वर्गफीट|sq\\.?\\s*ft)\\s*\\))?";
const UNIT_SEP = "\\s*(?:,|&|एवं|और|तथा|व(?=\\s))\\s*";

export interface SoldUnitRef {
  /** Stored / compared form: "FF-4", "SF-1A", "428A" -- or null when it cannot be read. */
  unitNo: string | null;
  /** As the deed writes it ("FF - 004", "228 (A)"). */
  written: string;
  /** The unit's own area from "(108.66 वर्गफुट)", else null. */
  areaSqft: number | null;
  /** From the prefix (GF/FF/SF/TF) or the hundreds digit of a 3-digit number. */
  floor: string | null;
}

/**
 * The unit(s) a shop deed sells, from its "प्रकोष्‍ठ/SHOP क्रमांक - …" line (else the
 * title): several per deed ("TF - 16 (108.66 वर्गफुट) व TF - 17 (118.42 वर्गफुट)",
 * "FF - 004 व 005"); a bare number after व / एवं / , inherits the previous prefix;
 * leading zeros are dropped ("FF-004" = "FF-4"); a letter suffix is kept
 * ("SF - 01 (A)" → SF-1A, "428 A" → 428A, "228 (A)" → 228A). A unit is either
 * <GF|FF|SF|TF|LG|UG>-<n>[letter] or a 3-digit number [letter]; anything else is
 * unreadable (unitNo null) -- fill by hand.
 */
export function soldUnitsOf(text: string, title = ""): SoldUnitRef[] {
  const LABEL = /(?:प्रकोष्ठ\s*\/?\s*(?:SHOP)?|दुकान|शॉप\s*(?:SHOP)?|shop|यूनिट|unit)\s*(?:क्रमांक|नं\.?|नंबर|no\.?)\s*[-:]?\s*/i;
  const lines = asciiDigits(cleanText(text)).split("\n");
  let line = lines.find((l) => !BOUNDARY_LINE.test(l) && LABEL.test(l));
  if (!line) {
    const t = asciiDigits(cleanText(title));
    if (!LABEL.test(t)) return [];
    line = t;
  }
  const rest = line.slice(line.search(LABEL)).replace(LABEL, "").toUpperCase();
  const list = rest.match(new RegExp(`^\\s*${UNIT_ITEM}(?:${UNIT_SEP}${UNIT_ITEM})*`))?.[0] ?? "";
  const items = [...list.matchAll(new RegExp(UNIT_ITEM, "g"))].filter((m) => m[2]);
  if (!items.length) return [{ unitNo: null, written: rest.trim().slice(0, 40) || "?", areaSqft: null, floor: null }];
  let prefix: string | null = null;
  return items.map((m, i) => {
    const own = m[1] ?? null;
    if (own) prefix = own;
    const p = own ?? (i > 0 ? prefix : null);
    const digits = m[2]!;
    const n = String(Number(digits));
    const suffix = m[3] ?? m[4] ?? "";
    const written = m[0].replace(/\s*\(\s*[\d.,]+\s*(?:वर्गफुट|वर्ग\s*फुट|वर्गफीट|SQ\.?\s*FT)\s*\)\s*$/i, "").trim();
    const area = m[5] ? Number(m[5].replace(/,/g, "")) : null;
    if (p) return { unitNo: `${p}-${n}${suffix}`, written, areaSqft: area, floor: UNIT_PREFIX_FLOOR[p] ?? null };
    if (/^\d{3}$/.test(n)) return { unitNo: `${n}${suffix}`, written, areaSqft: area, floor: HUNDREDS_FLOOR[Number(n[0])] ?? null };
    return { unitNo: null, written, areaSqft: area, floor: null };
  });
}

// ---------- seller ----------
/** The block after a heading line, up to a blank line. */
function blockAfter(content: string, head: RegExp): string {
  const lines = cleanText(content).split("\n");
  const i = lines.findIndex((l) => head.test(l));
  if (i < 0) return "";
  const out: string[] = [];
  for (let k = i; k < lines.length && (k === i || lines[k]!.trim()); k++) out.push(lines[k]!);
  return out.join("\n");
}

/** The seller part of a deed: from the "विक्रेता पक्ष" line up to the "क्रेता पक्ष" line (it may span paragraphs). */
export function sellerSection(content: string): string {
  const lines = cleanText(content).split("\n");
  const i = lines.findIndex((l) => SELLER_HEAD.test(l));
  if (i < 0) return "";
  const j = lines.findIndex((l, k) => k > i && BUYER_HEAD.test(l));
  return lines.slice(i, j > i ? j : Math.min(lines.length, i + 12)).join("\n").trim();
}

/** One partner whatever the spelling: first name + first letter of the surname ("आयुष लाधा" = "आयुष लढ्ढा"). */
export function personKey(name: string): string {
  const w = cleanText(name).replace(/[़्]/g, "").trim().split(/\s+/);
  return `${w[0] ?? ""}|${(w[1] ?? "").charAt(0)}`;
}

/** The partners named in the seller part: every "श्री/श्रीमती NAME" that is not someone's father / husband. */
export function partnerNames(seller: string): string[] {
  const out: string[] = [];
  const s = cleanText(seller).split(/\n/).join(" ");
  // Name words never run into the next "श्री" / relation / joining word.
  const W = "(?!श्री|श्रीमती|पुत्र|पुत्री|पत्नी|पति|एवं|तथा|और|निवासी|द्वारा)[\\u0900-\\u097F]{2,}";
  const NAME = `(${W}(?:\\s${W}){0,2})`;
  const STOP = /\s(पुत्र|पुत्री|पत्नी|पति|उम्र|आयु|निवासी|नि\.|जाति|व्यवसाय|पता|द्वारा|एवं|तथा|और|आधार|पैन|पार्टनर|भागीदार)(\s|$).*/;
  for (const m of s.matchAll(new RegExp(`(?:श्री|श्रीमती)\\s*${NAME}`, "g"))) {
    const before = s.slice(Math.max(0, m.index! - 14), m.index!);
    if (/(पुत्र|पुत्री|पत्नी|पति|पिता|स्व\.?|स्वर्गीय|वल्द|आत्मज|आत्मजा)\s*$/.test(before)) continue;
    const name = m[1]!.replace(STOP, "").trim();
    if (name && !out.some((x) => personKey(x) === personKey(name))) out.push(name);
  }
  return out;
}

/** The firm in the seller block, without its PAN: "मैसर्स ग्रीन इन्फ्राटेक (Pan No. …) द्वारा पार्टनर …" → "मैसर्स ग्रीन इन्फ्राटेक". */
export function developerOf(sellerBody: string): string | null {
  const s = cleanText(sellerBody).replace(/\s+/g, " ");
  const m = s.match(/((?:मैसर्स|मेसर्स|मै\.|मे\.|M\/s\.?|मेसर्स\.)\s*.+?)(?=\s+द्वारा|\s+के\s+(?:भागीदार|पार्टनर)|\s+(?:भागीदार|पार्टनर)\s|$)/i);
  if (!m) {
    // A company: "ब्लू लोटस रियल्टर्स प्रा.लि. द्वारा डायरेक्टर|निदेशक|अधिकृत हस्ताक्षरकर्ता".
    const c = s.match(/^(.+?(?:प्रा\.?\s*लि\.?|प्राइवेट\s*लिमिटेड|Pvt\.?\s*Ltd\.?|Private\s*Limited|L\.?L\.?P\.?|एल\.?\s*एल\.?\s*पी\.?|लिमिटेड|Ltd\.?))(?=\s*(?:\(|द्वारा|,|$))/i);
    return c ? c[1]!.replace(/\s{2,}/g, " ").trim() : null;
  }
  const v = m[1]!
    .replace(/\((?:[^()]*?(?:pan|पैन|PAN)[^()]*)\)/gi, "")
    .replace(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, "")
    .replace(/\s+,/g, ",")
    .replace(/\s{2,}/g, " ")
    .replace(/[,।\s-]+$/, "")
    .trim();
  return v || null;
}

// ---------- place ----------
/** The village of the property: "ग्राम डोंगरपुर पुतलीघर, तह. …" -- never "नगर तथा ग्राम निवेश …". */
export function villageOf(text: string): string | null {
  const t = cleanText(text);
  for (const m of t.matchAll(/ग्राम\s*[-:]?\s*([ऀ-ॿ]+(?:\s+[ऀ-ॿ]+){0,3})/g)) {
    const before = t.slice(Math.max(0, m.index! - 6), m.index!);
    if (/तथा\s*$/.test(before)) continue;
    const words: string[] = [];
    for (const w of m[1]!.split(/\s+/)) {
      if (/^(तह|तहसील|जिला|जिले|परगना|पटवारी|हल्का|वार्ड|स्थित|की|के|का|में|निवेश|पंचायत|सर्वे|खसरा|म|मप्र)$/.test(w)) break;
      words.push(w);
    }
    if (words.length && !/^निवेश/.test(words[0]!)) return words.join(" ");
  }
  return null;
}

export interface ColonyDeedFacts {
  developer: string | null;
  seller: string;
  partners: string[];
  devPermissions: string[];
  maintenance: string[];
  village: string | null;
  ward: string | null;
  surveyNos: string[];
  kind: ColonyProjectKind;
  plot: {
    block: string;
    plotNo: string;
    ewFt: number | null;
    nsFt: number | null;
    areaSqft: number | null;
    east: string | null;
    west: string | null;
    north: string | null;
    south: string | null;
    corner: boolean;
    floor: string | null;
  } | null;
  /** Every plot the deed sells (several: "05 व 06"); blockMissing when the deed does not say the block. */
  plots: (NonNullable<ColonyDeedFacts["plot"]> & { blockMissing?: boolean; blockFrom: SoldPlotRef["blockFrom"]; written?: string })[];
  /** The deed's own date ("dd/mm/yyyy" from the last "दिनांक"), null when none. */
  date: string | null;
}

const numOf = (s: string | undefined) => {
  const v = Number(asciiDigits(s ?? "").replace(/,/g, ""));
  return Number.isFinite(v) && v > 0 ? v : null;
};
const FLOOR_OF_PREFIX: Record<string, string> = { LG: "लोअर ग्राउंड", UG: "अपर ग्राउंड", GF: "भूतल", FF: "प्रथम तल", SF: "द्वितीय तल", TF: "तृतीय तल" };

/** What one old deed says. */
export function colonyDeedFacts(content: string, title = ""): ColonyDeedFacts {
  const text = cleanText(content);
  const ascii = asciiDigits(text);
  const seller = sellerSection(text);
  const sellerBody = seller.replace(SELLER_HEAD, "").replace(/^\s*[-:–]\s*/, "").trim();
  const paras = paragraphs(text);
  const devPermissions = paras.filter((p) => paraKind(p) === "dev").map((p) => p.slice(0, 3000));
  const maintenance = paras.filter((p) => paraKind(p) === "maint").map((p) => p.slice(0, 3000));

  const ward = ascii.match(/वार्ड\s*(?:क्रमांक|क्र\.?|नं\.?|नंबर)?\s*[-:]?\s*(\d{1,3})/)?.[1] ?? null;
  const surveyNos = [...new Set([...ascii.matchAll(/(?:सर्वे|खसरा)\s*(?:क्रमांक|नं\.?|नंबर|क्र\.?)\s*[-:]?\s*([\d/]+(?:\s*(?:,|एवं|व|और)\s*[\d/]+)*)/g)].flatMap((m) => m[1]!.split(/\s*(?:,|एवं|व|और)\s*/)).filter(Boolean))];

  const shop = ascii.match(SHOP_RE);
  const sold = soldPlotsOf(text, title);
  const bp = sold.plots[0] ?? null;
  const kind: ColonyProjectKind = shop && !/प्ला(?:ट|ॅट)\s*(?:क्रमांक|नं|नंबर|क्र)/.test(ascii) ? "SHOP" : "PLOT";
  // Sides and area in feet; else the metres written with the plot ("9.14 मीटर वाय 15.24 मीटर होकर 139.29 वर्गमीटर").
  const feet = ascii.match(/([\d.]+)\s*(?:फुट|फीट|ft)\s*(?:[xX×*]|वाय|बाय)\s*([\d.]+)\s*(?:फुट|फीट|ft)/);
  const plotAt = ascii.search(/प्ला(?:ट|ॅट)\s*(?:क्रमांक|नं|नंबर|क्र)/);
  const nearPlot = plotAt < 0 ? "" : ascii.slice(plotAt, plotAt + 600);
  const metres = feet ? null : nearPlot.match(/([\d.]+)\s*(?:मीटर|मी\.)\s*(?:[xX×*]|वाय|बाय)\s*([\d.]+)\s*(?:मीटर|मी\.)/);
  const side = (k: 1 | 2) => {
    const m = numOf(metres?.[k]);
    return numOf(feet?.[k]) ?? (m ? metresToFeet(m) : null);
  };
  const sqft = numOf(ascii.match(/([\d.,]+)\s*(?:वर्गफुट|वर्ग फुट|वर्गफीट|वर्ग फीट|sq\.?\s*ft)/i)?.[1]);
  const sqm = sqft ? null : numOf(nearPlot.match(/([\d.,]+)\s*(?:वर्गमीटर|वर्ग मीटर)/)?.[1]);
  const bound = (dir: string) => {
    const m = text.match(new RegExp(`^\\s*(?:${dir})\\s*(?:में|दिशा में|दिशा)?\\s*[-:]\\s*(.+)$`, "m"));
    return m ? m[1]!.replace(/[।]\s*$/, "").trim() : null;
  };
  let plot: ColonyDeedFacts["plot"] = null;
  const unitNo = kind === "SHOP" ? (soldUnitsOf(text, title)[0]?.unitNo ?? shop![3]!.replace(/\s+/g, "").toUpperCase()) : bp?.plotNo;
  // Several plots in one deed: size and boundaries are of the whole parcel, not of each plot.
  const multi = kind === "PLOT" && sold.plots.length > 1;
  if (unitNo) {
    const anchor = kind === "SHOP" ? shop![0]! : (ascii.match(/प्ला(?:ट|ॅट)\s*(?:क्रमांक|नं|नंबर|क्र)/)?.[0] ?? unitNo);
    const at = Math.max(0, ascii.indexOf(anchor));
    const near = ascii.slice(Math.max(0, at - 200), at + 400);
    const prefix = unitNo.match(/^([A-Z]{2})-/)?.[1];
    plot = {
      block: kind === "SHOP" ? "" : (bp?.block ?? ""),
      plotNo: unitNo,
      ewFt: multi ? null : side(1),
      nsFt: multi ? null : side(2),
      areaSqft: multi ? null : (sqft ?? (sqm ? sqmToSqft(sqm, side(1), side(2)) : null)),
      east: multi ? null : bound("पूर्व|पूरब"),
      west: multi ? null : bound("पश्चिम|पश्चिमी"),
      north: multi ? null : bound("उत्तर"),
      south: multi ? null : bound("दक्षिण"),
      corner: kind === "PLOT" ? sold.corner : /कॉर्नर|कोर्नर|corner|कोने\s*का/i.test(near),
      floor:
        kind === "SHOP"
          ? (ascii.match(/फ्लोर\s*[-:]\s*([A-Za-z][A-Za-z ]{1,20}?)\s*$/m)?.[1] ??
            near.match(FLOOR_RE)?.[1] ?? (prefix ? FLOOR_OF_PREFIX[prefix] : null) ?? (/^4\d\d$/.test(unitNo) ? "चतुर्थ तल" : null) ?? ascii.match(FLOOR_RE)?.[1] ?? null)
          : null,
    };
  }
  const dates = [...ascii.matchAll(/(?:दिनांक|दि\.)\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})/g)];
  const last = dates.at(-1);
  // Shop deeds: every unit on the "प्रकोष्ठ/SHOP क्रमांक" line, with its own area when the deed gives one.
  const units = kind === "SHOP" ? soldUnitsOf(text, title) : [];
  const deedFloor = ascii.match(/फ्लोर\s*[-:]\s*([A-Za-z][A-Za-z ]{1,20}?)\s*$/m)?.[1] ?? null;
  const plots: ColonyDeedFacts["plots"] = !plot
    ? []
    : kind === "SHOP"
      ? units.map((u) => ({
          ...plot!,
          plotNo: u.unitNo ?? u.written,
          written: u.written,
          areaSqft: u.areaSqft ?? (units.length === 1 ? plot!.areaSqft : null),
          floor: units.length === 1 && deedFloor ? deedFloor : (u.floor ?? plot!.floor),
          blockMissing: u.unitNo == null,
          blockFrom: null,
        }))
      : sold.plots.map((x) => ({ ...plot!, block: x.block ?? "", plotNo: x.plotNo, blockMissing: x.block == null, blockFrom: x.blockFrom }));
  return {
    plots,
    developer: developerOf(sellerBody),
    seller: sellerBody,
    partners: partnerNames(seller),
    devPermissions,
    maintenance,
    village: villageOf(text),
    ward,
    surveyNos,
    kind,
    plot,
    date: last ? `${last[1]!.padStart(2, "0")}/${last[2]!.padStart(2, "0")}/${last[3]}` : null,
  };
}

// ---------- the standard text ----------
/**
 * The project's standard text from one old deed, paragraph by paragraph:
 * seller → {{PARTNER}}, buyer → {{BUYER}}, the development-permission
 * paragraph(s) → {{DEV_PERMISSION}}, maintenance → one {{MAINTENANCE}}, the
 * बिक्रीधन paragraph with every payment-mode line → {{PAYMENT}}; inside other
 * paragraphs every plot / block / area line → {{PLOT}} and all four boundary
 * lines → {{BOUNDARY}}. Dates blanked; any Aadhaar / PAN / mobile / e-mail → "____".
 */
export function markProjectTemplate(content: string, deedKind: ColonyProjectKind = "PLOT"): { template: string; found: string[] } {
  const out: string[] = [];
  const found = new Set<string>();
  const once = (marker: string) => {
    if (found.has(marker)) return null;
    found.add(marker);
    return marker;
  };
  const paras = paragraphs(content);
  const buyerAt = paras.findIndex((p) => paraKind(p) === "buyer");
  let inSeller = false;
  for (const [pi, p] of paras.entries()) {
    const kind = paraKind(p);
    // The seller part may run over several paragraphs (one per partner) up to the buyer: all of it is {{PARTNER}}.
    if (inSeller && kind !== "buyer" && pi < buyerAt) continue;
    inSeller = false;
    if (kind === "seller") {
      inSeller = buyerAt > pi;
      const head = p.match(/^\s*(विक्रेता|विक्रयकर्ता)\s*(पक्ष|गण)?\s*[-:–]*/)![0].trim();
      const m = once("{{PARTNER}}");
      if (m) out.push(`${head} ${m}`);
      continue;
    }
    const marker = { buyer: "{{BUYER}}", dev: "{{DEV_PERMISSION}}", maint: "{{MAINTENANCE}}", payment: "{{PAYMENT}}" }[kind as string];
    if (marker) {
      const m = once(marker);
      if (m) out.push(m);
      continue;
    }
    // Line level: plot / block / area lines, boundary lines, stray payment lines.
    const lines: string[] = [];
    for (const l of p.split("\n")) {
      let m: string | null | undefined;
      if (PLOT_LINE.test(l)) m = found.has("{{PLOT}}") && lines.at(-1) !== "{{PLOT}}" ? undefined : once("{{PLOT}}") ?? null;
      // Shop deeds keep their own heading before the four "… दिशा में :" lines.
      else if ((deedKind !== "SHOP" && BOUNDARY_HEAD.test(l)) || BOUNDARY_LINE.test(l)) m = once("{{BOUNDARY}}") ?? null;
      else if (lineIsPayment(l)) m = once("{{PAYMENT}}") ?? null;
      else {
        lines.push(l.replace(/(दिनांक|दि\.)\s*[\d०-९]{1,2}[./-][\d०-९]{1,2}[./-][\d०-९]{2,4}/g, "$1 ____"));
        continue;
      }
      if (m) lines.push(m);
    }
    if (lines.length) out.push(lines.join("\n"));
  }
  return { template: maskIds(out.join("\n\n")), found: [...found] };
}

/**
 * Sale-specific text still in a standard text (blocks saving): an amount
 * ("36,00,000/- रूपये"), a UTR, a cheque / DD number, or a "ब्लॉक -" line.
 */
export function templateLeftovers(template: string): string[] {
  const t = asciiDigits(cleanText(template));
  const out: string[] = [];
  if (/\d[\d,]*\s*\/-\s*(?:रूपये|रुपये|रु)|(?:रूपये|रुपये|रु\.?)\s*\d[\d,]*\s*\/-/.test(t)) out.push("राशि (जैसे 36,00,000/- रूपये)");
  if (/\bUTR\b|यू\.?\s*टी\.?\s*आर/i.test(t)) out.push("UTR नंबर");
  if (/(चैक|चेक)\s*(क्रमांक|नं|नंबर)/.test(t)) out.push("चैक क्रमांक");
  if (/डी\.\s*डी\./.test(t)) out.push("डी.डी.");
  if (/^\s*(ब्लॉक|ब्लाक)\s*[-:]/m.test(t)) out.push('"ब्लॉक -" वाली पंक्ति');
  if (/^\s*(?:कुल\s*)?(?:क्षेत्रफल|एरिया|रकबा)\s*[-:]?\s*\d[\d.,]*\s*(?:वर्गफुट|वर्ग\s*फुट|वर्गफीट|वर्गमीटर|वर्ग\s*मीटर)/m.test(t)) out.push('क्षेत्रफल की पंक्ति (जैसे "कुल क्षेत्रफल 227.08 वर्गफुट …")');
  return out;
}

// ---------- merging many deeds ----------
function topValues(items: { value: string; src: ColonySource }[], n: number): ColonySourced<string>[] {
  const groups = new Map<string, { value: string; from: ColonySource[]; n: number }>();
  for (const it of items) {
    if (!it.value.trim()) continue;
    const k = key(it.value);
    const g = groups.get(k) ?? { value: it.value.trim(), from: [], n: 0 };
    if (!g.from.some((f) => f.deedId === it.src.deedId)) {
      g.n++;
      g.from.push(it.src);
    }
    groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => b.n - a.n).slice(0, n).map((g) => ({ value: g.value, from: g.from.slice(0, 5) }));
}
const top1 = (items: { value: string; src: ColonySource }[]) => topValues(items, 1)[0] ?? null;

/** Rough word overlap of two paragraphs (0..1). */
export function overlap(a: string, b: string): number {
  const w = (s: string) => new Set(norm(s).split(/\s+/).filter((x) => x.length > 2));
  const x = w(a);
  const y = w(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const t of x) if (y.has(t)) n++;
  return n / Math.min(x.size, y.size);
}

const words = (s: string) => norm(s).split(/\s+/).filter((x) => x.length > 1).length;
/** Two long paragraphs saying (mostly) the same thing -- short clauses that merely share a word are not repeats. */
export const sameClause = (a: string, b: string) => words(a) >= 8 && words(b) >= 8 && overlap(a, b) >= 0.6;

/** The owner's final maintenance form: payable from the registry date. */
export const FROM_REGISTRY = /(रजिस्ट्री|पंजीयन)\s*(?:दिनांक|तारीख|की तिथि|तिथि)\s*से/;

/** "1 अप्रैल 2026 से" / "रजिस्ट्री दिनांक से" -- where a maintenance clause starts. */
const startPhrase = (p: string) => norm(p).match(/([\d]{1,2}\s*[ऀ-ॿ]+\s*\d{4}\s*से|[\d./-]{8,10}\s*से|रजिस्ट्री\s*(?:दिनांक|तारीख|की तिथि)\s*से|पंजीयन\s*(?:दिनांक|तिथि)\s*से|कब्जा\s*(?:दिनांक|तिथि)?\s*से)/)?.[1] ?? null;

/** Guideline rows whose name matches the project's name / aliases. */
export function guidelineCandidates(names: string[], data: GuidelineEntry[] = GUIDELINE_DATA, n = 5): ColonyGuidelineRow[] {
  const tokens = [...new Set(names.flatMap((x) => norm(x).toUpperCase().split(/[\s,/]+/)).filter((t) => t.length >= 3 && !/^(CITY|ROAD|GRAM|NAGAR|COLONY|सिटी|नगर|ग्राम|रोड|कॉलोनी)$/.test(t)))];
  if (!tokens.length) return [];
  return data
    .map((e) => {
      const hay = `${norm(e.hi)} ${norm(e.en)}`.toUpperCase();
      const hits = tokens.filter((t) => hay.includes(t)).length;
      const phrase = names.some((x) => x.trim().length >= 5 && hay.includes(norm(x).toUpperCase()));
      return { e, score: hits + (phrase ? 2 : 0) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.e.sno - b.e.sno)
    .slice(0, n)
    .map(({ e }) => ({ sno: e.sno, hi: e.hi, en: e.en, ward: e.ward, plotRes: e.pr, plotCom: e.pc, multiCom: e.multi_com }));
}

// ---------- the Devanagari form of a Latin project name ----------
const WORDS_HI: Record<string, string[]> = {
  flora: ["फ्लोरा"],
  city: ["सिटी", "सिटि"],
  woods: ["वुड्स", "वुडस"],
  wood: ["वुड"],
  business: ["बिजनेस", "बिज़नेस", "बिजनिस"],
  courtyard: ["कोर्टयार्ड", "कोर्ट यार्ड"],
  green: ["ग्रीन"],
  park: ["पार्क"],
  residency: ["रेसीडेंसी", "रेजीडेंसी", "रेसिडेंसी"],
  enclave: ["एन्क्लेव", "एनक्लेव"],
  homes: ["होम्स"],
  valley: ["वैली"],
  garden: ["गार्डन"],
  gardens: ["गार्डन्स"],
  heights: ["हाइट्स"],
  tower: ["टावर"],
  towers: ["टावर्स"],
  plaza: ["प्लाजा", "प्लाज़ा"],
  mall: ["मॉल"],
  complex: ["कॉम्प्लेक्स", "काम्पलेक्स"],
  colony: ["कॉलोनी", "कालोनी"],
  square: ["स्क्वायर"],
  avenue: ["एवेन्यू"],
  vihar: ["विहार"],
  nagar: ["नगर"],
  puram: ["पुरम"],
  dham: ["धाम"],
  kunj: ["कुंज"],
  royal: ["रॉयल"],
  silver: ["सिल्वर"],
  golden: ["गोल्डन"],
  sun: ["सन"],
  shree: ["श्री"],
  shri: ["श्री"],
};
/** Very rough letter-by-letter fallback for a word not in the list. */
function roughHindi(w: string): string {
  const map: [RegExp, string][] = [
    [/^a/, "अ"], [/^e/, "ए"], [/^i/, "इ"], [/^o/, "ओ"], [/^u/, "उ"],
    [/sh/g, "श"], [/ch/g, "च"], [/th/g, "थ"], [/ph/g, "फ"], [/kh/g, "ख"], [/gh/g, "घ"], [/bh/g, "भ"], [/dh/g, "ध"],
    [/oo/g, "ू"], [/ee/g, "ी"], [/aa/g, "ा"], [/ai/g, "ै"], [/au/g, "ौ"],
    [/k|c|q/g, "क"], [/g/g, "ग"], [/j/g, "ज"], [/t/g, "ट"], [/d/g, "ड"], [/n/g, "न"], [/p/g, "प"], [/f/g, "फ"], [/b/g, "ब"], [/m/g, "म"],
    [/y/g, "य"], [/r/g, "र"], [/l/g, "ल"], [/v|w/g, "व"], [/s/g, "स"], [/h/g, "ह"], [/z/g, "ज़"], [/x/g, "क्स"],
    [/a/g, "ा"], [/e/g, "े"], [/i/g, "ि"], [/o/g, "ो"], [/u/g, "ु"],
  ];
  let s = w.toLowerCase();
  for (const [re, h] of map) s = s.replace(re, h);
  return s;
}
/**
 * Devanagari forms of a Latin project name ("FLORA CITY" → "फ्लोरा सिटी",
 * and its distinctive words "फ्लोरा"), so deeds written in Hindi are found.
 */
export function devanagariForms(name: string): string[] {
  const ws = name.toLowerCase().split(/[\s,/-]+/).filter((w) => /^[a-z]+$/.test(w));
  if (!ws.length) return [];
  const per = ws.map((w) => WORDS_HI[w] ?? [roughHindi(w)]);
  const out = new Set<string>([per.map((x) => x[0]!).join(" ")]);
  ws.forEach((w, i) => {
    if (w.length >= 4 && !/^(city|colony|nagar|park|homes|tower|towers|complex|square|business|courtyard|garden|gardens|residency)$/.test(w)) for (const h of per[i]!) out.add(h);
  });
  return [...out];
}

/**
 * The suggestion from many old sale deeds of one project. Sold plots are keyed
 * by block + plot; partner variants by the pair, named after it and ordered by
 * use; development permission and maintenance are whole paragraphs.
 */
export function buildSetupSuggestion(
  deeds: { id: string; title: string; content: string; date?: Date | null }[],
  names: string[],
  projectKind?: ColonyProjectKind,
  /** false: the colony numbers its plots without a block, so a deed without one is complete. */
  hasBlocks = true,
): ColonySetupSuggestion {
  const src = (d: { id: string; title: string }): ColonySource => ({ deedId: d.id, title: d.title });
  let facts = deeds.map((d) => ({ d, f: colonyDeedFacts(d.content, d.title) }));
  const warnings: string[] = [];
  const dateOf = (x: { d: { date?: Date | null }; f: ColonyDeedFacts }) =>
    x.f.date ?? (x.d.date ? x.d.date.toISOString().slice(0, 10).split("-").reverse().join("/") : "—");

  const kindCount = facts.filter((x) => x.f.kind === "SHOP").length;
  const kindValue: ColonyProjectKind = projectKind ?? (kindCount > facts.length / 2 ? "SHOP" : "PLOT");
  const kind: ColonySourced<ColonyProjectKind> | null = facts.length
    ? { value: kindValue, from: facts.filter((x) => x.f.kind === kindValue).slice(0, 5).map((x) => src(x.d)) }
    : null;
  // Only this project's kind of deed counts (a plot deed of another colony must never fill a shop project).
  const other = facts.filter((x) => x.f.kind !== kindValue);
  if (other.length) warnings.push(`${other.length} डीड इस प्रोजेक्ट के प्रकार की नहीं (${kindValue === "SHOP" ? "प्लाट" : "दुकान/यूनिट"} की) — उनसे कुछ नहीं लिया गया।`);
  facts = facts.filter((x) => x.f.kind === kindValue);

  // Partner variants: one per pair, named by the pair ("आयुष-रोहित"), most used first.
  const variants = new Map<string, ColonyPartner & { from: ColonySource[]; n: number }>();
  for (const { d, f } of facts) {
    if (!f.partners.length || !f.seller) continue;
    const pairKey = f.partners.map(personKey).sort().join("+");
    const v = variants.get(pairKey);
    if (v) {
      v.n++;
      if (v.from.length < 5) v.from.push(src(d));
      continue;
    }
    const label = f.partners.map((p) => p.split(/\s+/)[0]!).join("-").slice(0, 60);
    let k = label.replace(/[^\p{L}\p{M}\p{N}-]/gu, "").toLowerCase().slice(0, 28) || `p${variants.size + 1}`;
    while ([...variants.values()].some((x) => x.key === k)) k = `${k.slice(0, 26)}2`;
    variants.set(pairKey, { key: k, label, text: f.seller.slice(0, 4000), from: [src(d)], n: 1 });
  }
  // Two different people with the same first name: the label carries the surname too ("आयुष अग्रवाल-रोहित").
  const people = new Map<string, string>();
  for (const { f } of facts) for (const p of f.partners) if (!people.has(personKey(p))) people.set(personKey(p), p);
  const sameFirst = (key: string) => [...people.keys()].filter((k) => k.split("|")[0] === key.split("|")[0]).length > 1;
  for (const [pairKey, v] of variants) {
    const keys = pairKey.split("+");
    if (!keys.some(sameFirst)) continue;
    v.label = keys.map((k) => (sameFirst(k) ? people.get(k)!.split(/\s+/).slice(0, 2).join(" ") : people.get(k)!.split(/\s+/)[0]!)).join("-").slice(0, 60);
  }
  const partners = [...variants.values()].sort((a, b) => b.n - a.n).map(({ n: _n, ...p }) => p);
  if (partners.length > 1) warnings.push(`भागीदारों की ${partners.length} जोड़ियाँ मिलीं: ${[...variants.values()].sort((a, b) => b.n - a.n).map((v) => `${v.label} (${v.n} डीड)`).join(", ")}।`);

  const devPermissions = topValues(facts.flatMap(({ d, f }) => f.devPermissions.map((v) => ({ value: v, src: src(d) }))), 2);
  const maint = topValues(facts.flatMap(({ d, f }) => f.maintenance.map((v) => ({ value: v, src: src(d) }))), 8);
  for (const { d, f } of facts) {
    for (let a = 0; a < f.maintenance.length; a++)
      for (let b = a + 1; b < f.maintenance.length; b++)
        if (sameClause(f.maintenance[a]!, f.maintenance[b]!)) {
          const s1 = startPhrase(f.maintenance[a]!);
          const s2 = startPhrase(f.maintenance[b]!);
          const kept = [f.maintenance[a]!, f.maintenance[b]!].find((x) => FROM_REGISTRY.test(norm(x)));
          warnings.push(
            `"${d.title}" में रखरखाव वाला पैरा दो बार है${s1 && s2 && s1 !== s2 ? ` (एक में "${s1}", दूसरे में "${s2}")` : ""} — मानक टेक्स्ट में एक ही रखा गया${kept ? ` ("${startPhrase(kept)}" देय वाला)` : ""}।`,
          );
        }
  }
  const families: ColonySourced<string>[][] = [];
  for (const m of maint) {
    const fam = families.find((x) => x.some((y) => sameClause(y.value, m.value) || overlap(y.value, m.value) >= 0.7));
    if (fam) fam.push(m);
    else families.push([m]);
  }
  const maintenanceChoices: ColonySetupSuggestion["maintenanceChoices"] = [];
  const maintenanceClauses = families.slice(0, 2).map((fam) => {
    const chosen = fam.find((x) => FROM_REGISTRY.test(norm(x.value))) ?? fam[0]!;
    if (fam.length > 1) {
      maintenanceChoices.push({
        chosenStart: startPhrase(chosen.value),
        droppedStarts: fam.filter((x) => x !== chosen).map((x) => startPhrase(x.value) ?? x.value.slice(0, 40)),
      });
    }
    return chosen;
  });

  // The standard text from the most recent deed with the most markers. A marker is kept only when its field has a value.
  let template: ColonySetupSuggestion["template"] = null;
  for (const { d } of facts) {
    const t = markProjectTemplate(d.content, kindValue);
    const missing = missingMarkers(t.template);
    if (!template || missing.length < template.missing.length) template = { value: t.template, from: [src(d)], found: t.found, missing };
    if (!missing.length) break;
  }
  if (template && template.value.includes("{{DEV_PERMISSION}}") && !devPermissions.length) warnings.push("मानक टेक्स्ट में {{DEV_PERMISSION}} है पर अनुमति वाला पैरा नहीं मिला — खाना भरें।");

  // Sold plots / units, keyed by block + plot; the newest deed wins, repeats listed with both deeds.
  const plots: ColonySetupSuggestion["plots"] = [];
  const byKey = new Map<string, { title: string; date: string }[]>();
  const unplaced: ColonySetupSuggestion["unplaced"] = [];
  for (const x of facts) {
    const { d, f } = x;
    if (MASTER_DEED.test(norm(d.title))) continue;
    for (const pl of f.plots) {
      const { blockMissing, blockFrom, written, ...read } = pl;
      const blockless = f.kind === "PLOT" && !hasBlocks;
      if (blockMissing && !blockless) {
        unplaced.push({ plotNo: written ?? pl.plotNo, from: src(d), reason: f.kind === "SHOP" ? "यूनिट नंबर पढ़ा नहीं जा सका" : "ब्लॉक नहीं मिला" });
        continue;
      }
      // "ए-95" in a colony without blocks may be another plot than 95: for the owner to look at.
      if (blockless && blockFrom === "plotNo") {
        unplaced.push({ plotNo: `${pl.block}-${pl.plotNo}`, from: src(d), reason: "प्लाट नंबर ब्लॉक के साथ लिखा है" });
        continue;
      }
      const plotData = blockless ? { ...read, block: "" } : read;
      const k = `${plotData.block}|${pl.plotNo}`;
      const seen = byKey.get(k);
      const me = { title: d.title, date: dateOf(x) };
      if (seen) {
        seen.push(me);
        continue;
      }
      byKey.set(k, [me]);
      plots.push({ ...plotData, ...(written && written.replace(/\s+/g, "") !== pl.plotNo ? { written } : {}), from: src(d) });
      if (boundaryNamesSelf(pl)) warnings.push(`"${d.title}" की चतुःसीमा में वही ${f.kind === "SHOP" ? "यूनिट" : "प्लाट"} नंबर (${pl.plotNo}) लिखा है जो बिक रहा है।`);
    }
  }
  if (unplaced.length) {
    warnings.push(
      kindValue === "SHOP" || !hasBlocks
        ? `${unplaced.length} ${kindValue === "SHOP" ? "यूनिट" : "प्लाट"} का नंबर डीड से पढ़ा नहीं जा सका — "हाथ से भरें" सूची में देखें (ये आयात नहीं होंगे)।`
        : `${unplaced.length} प्लाट का ब्लॉक डीड से पता नहीं चला — "ब्लॉक नहीं मिला" सूची में देखें और हाथ से भरें (ये आयात नहीं होंगे)।`,
    );
  }
  for (const [k, list] of byKey) {
    if (list.length < 2) continue;
    const [block, plotNo] = k.split("|");
    warnings.push(
      `${block ? `ब्लॉक ${block} ` : ""}${kindValue === "SHOP" ? "यूनिट" : "प्लाट"} ${plotNo}: ${list.length} डीड — ${list.map((x) => `"${x.title}" (${x.date})`).join(", ")} — पुनर्विक्रय / दोहरी बिक्री जाँचें।`,
    );
  }

  return {
    deeds: deeds.map(src),
    kind,
    developer: top1(facts.map(({ d, f }) => ({ value: f.developer ?? "", src: src(d) }))),
    village: top1(facts.map(({ d, f }) => ({ value: f.village ?? "", src: src(d) }))),
    ward: top1(facts.map(({ d, f }) => ({ value: f.ward ?? "", src: src(d) }))),
    surveyNos: top1(facts.map(({ d, f }) => ({ value: f.surveyNos.join(", "), src: src(d) }))),
    partners,
    devPermissions,
    maintenanceClauses,
    maintenanceChoices,
    template,
    plots,
    unplaced,
    guideline: guidelineCandidates(names),
    warnings,
  };
}

// ---------- checks on a generated deed ----------
/** A boundary that names the plot / unit being sold ("दक्षिण - प्लाट 20" while selling plot 20). */
export function boundaryNamesSelf(p: { plotNo: string; east: string | null; west: string | null; north: string | null; south: string | null }): string | null {
  const no = asciiDigits(p.plotNo).toUpperCase();
  const re = new RegExp(`(?:प्ला(?:ट|ॅट)|plot|दुकान|यूनिट|unit)\\s*(?:क्रमांक|नं\\.?|नंबर|no\\.?)?\\s*[-:]?\\s*${no.replace(/[-]/g, "\\s*-?\\s*")}(?![\\dA-Z])`, "i");
  for (const [dir, v] of [["पूर्व", p.east], ["पश्चिम", p.west], ["उत्तर", p.north], ["दक्षिण", p.south]] as const) {
    if (v && re.test(asciiDigits(cleanText(v)).toUpperCase())) return dir;
  }
  return null;
}

/** Maintenance paragraphs that repeat in a deed / template (with their differing start). */
export function duplicateClauses(text: string): { a: string; b: string } | null {
  const ps = paragraphs(text).filter((p) => MAINT_RE.test(p));
  for (let i = 0; i < ps.length; i++)
    for (let j = i + 1; j < ps.length; j++) if (sameClause(ps[i]!, ps[j]!)) return { a: startPhrase(ps[i]!) ?? ps[i]!.slice(0, 40), b: startPhrase(ps[j]!) ?? ps[j]!.slice(0, 40) };
  return null;
}

// ---------- guideline value (office calculator) ----------
const SQM_PER_SQFT_CALC = 0.092903;
/**
 * The guideline value of a plot / unit from the office calculator: plot →
 * plotValue (residential, corner +10% the calculator way); SHOP unit →
 * flatValue (multi-storey commercial). Falls back to rate × area only when no
 * guideline row is chosen. `raw` is the value before rounding (for the duty).
 */
export function colonyGuideline(
  project: { kind: string; guidelineSno: number | null; guidelineRatePerSqm: number | null },
  plot: { areaSqft: number | null; ewFt: number | null; nsFt: number | null; corner: boolean },
  data: GuidelineEntry[] = GUIDELINE_DATA,
): { value: number; raw: number; rate: number; how: string } | null {
  const sqft = plot.areaSqft ?? (plot.ewFt && plot.nsFt ? plot.ewFt * plot.nsFt : null);
  if (!sqft) return null;
  const sqm = plotAreaToSqm(sqft, "sqft");
  const entry = project.guidelineSno ? data.find((e) => e.sno === project.guidelineSno) : undefined;
  if (entry) {
    if (project.kind === "SHOP") {
      const r = flatValue({ entry, areaSqm: sqm, commercial: true });
      if (r.rate > 0) return { value: Math.round(r.value), raw: r.value, rate: r.rate, how: `गाइडलाइन क्र. ${entry.sno} (बहुमंजिला व्यावसायिक) ₹${r.rate}/वर्गमीटर` };
    }
    const r = plotValue({ entry, areaSqm: sqm, use: "res", corner: plot.corner });
    return { value: Math.round(r.value), raw: r.value, rate: r.rate, how: `गाइडलाइन क्र. ${entry.sno} ₹${r.baseRate}/वर्गमीटर${plot.corner ? " + कॉर्नर 10%" : ""}` };
  }
  if (project.guidelineRatePerSqm) {
    const rate = project.guidelineRatePerSqm * (plot.corner ? 1.1 : 1);
    const raw = sqft * SQM_PER_SQFT_CALC * rate;
    return { value: Math.round(raw), raw, rate, how: `₹${project.guidelineRatePerSqm}/वर्गमीटर${plot.corner ? " + कॉर्नर 10%" : ""}` };
  }
  return null;
}

/**
 * Stamp duty and registration fee of a sale by the office calculator (fee 1%
 * when every buyer is a woman). null without a guideline row: the row says
 * whether the place is municipal.
 */
export function colonyDuty(
  project: { kind: string; guidelineSno: number | null; guidelineRatePerSqm: number | null },
  plot: { areaSqft: number | null; ewFt: number | null; nsFt: number | null; corner: boolean },
  consideration: number,
  buyers: { relation: string }[],
  data: GuidelineEntry[] = GUIDELINE_DATA,
): ColonyDeedPreview["duty"] {
  const g = colonyGuideline(project, plot, data);
  const entry = project.guidelineSno ? data.find((e) => e.sno === project.guidelineSno) : undefined;
  if (!g || !entry) return null;
  const allWomen = buyers.length > 0 && buyers.every((b) => b.relation === "पत्नी" || b.relation === "पुत्री");
  const st = stampDuty(g.raw, entry, consideration)[allWomen ? "female" : "male"];
  return { guideline: rupees(g.raw), how: g.how, stampDuty: st.stampDuty, registration: st.registration, total: st.total, allWomen };
}
