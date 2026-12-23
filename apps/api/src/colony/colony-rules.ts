import { inflateRawSync } from "node:zlib";
import {
  BLANK,
  type ColonyBuyer,
  type ColonyCheck,
  COLONY_BLOCK_PARTS,
  COLONY_BUYER_MARKERS,
  COLONY_MARKERS,
  COLONY_OPTIONAL_MARKERS,
  COLONY_PAYMENT_MARKERS,
  COLONY_VALUE_MARKERS,
  type ColonyWording,
  formatParty,
  formatPartyBlock,
  honorificFor,
  type Instalment,
  missingSampadaFields,
  numberToHindiRupees,
  numberToHindiWords,
  stripHonorific,
} from "@sampada/shared";

/**
 * Pure rules for colony auto-drafts: the template from an old project deed
 * (4 blocks marked), the 4 blocks for a new sale, the checks, and readers for
 * the plot master (CSV / XLSX) and the company's WhatsApp text.
 */

const SQM_PER_SQFT = 0.09290304;
const M_PER_FT = 0.3048;
const r2 = (n: number) => Math.round(n * 100) / 100;
export const CASH_LIMIT = 200_000;

// ---------- template ----------
/**
 * Suggests the colony template from an old deed of the project: the buyer
 * paragraph, the "ब्लॉक / प्लाट क्रमांक / क्षेत्रफल" lines, the चतुःसीमा
 * lines and the payment paragraph become {{BUYER}} {{PLOT}} {{BOUNDARY}}
 * {{PAYMENT}}. The owner checks / edits it before saving.
 */
export function suggestTemplate(content: string): { template: string; found: string[] } {
  const lines = content.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  const found = new Set<string>();
  let i = 0;
  const put = (marker: string) => {
    if (!found.has(marker)) out.push(marker);
    found.add(marker);
  };
  while (i < lines.length) {
    const l = lines[i]!;
    if (/^\s*क्रेता\s*पक्ष/.test(l)) {
      // The buyer block runs until a blank line.
      while (i < lines.length && lines[i]!.trim()) i++;
      put("{{BUYER}}");
      continue;
    }
    if (/^\s*(ब्लॉक|ब्लाक)\s*[-:]/.test(l) || /^\s*प्ला(ट|ॅट)\s*(क्रमांक|नं)/.test(l)) {
      while (i < lines.length && /^\s*(ब्लॉक|ब्लाक|प्ला(ट|ॅट)\s*(क्रमांक|नं)|क्षेत्रफल)/.test(lines[i]!)) i++;
      put("{{PLOT}}");
      continue;
    }
    if (/चतुःसीमा|चतुर्सीमा|चौहद्दी/.test(l) || /^\s*(पूर्व|पश्चिम|उत्तर|दक्षिण)\s*(में|दिशा में)?\s*[-:]/.test(l)) {
      while (i < lines.length && (/चतुःसीमा|चतुर्सीमा|चौहद्दी/.test(lines[i]!) || /^\s*(पूर्व|पश्चिम|उत्तर|दक्षिण)\s*(में|दिशा में)?\s*[-:]/.test(lines[i]!))) i++;
      put("{{BOUNDARY}}");
      continue;
    }
    if (/प्रतिफल|(रु|रू)\.?\s*[\d०-९]/.test(l) && /(प्राप्त|भुगतान|अदा|नकद|चेक|चैक)/.test(l)) {
      while (i < lines.length && lines[i]!.trim()) i++;
      put("{{PAYMENT}}");
      continue;
    }
    // The old deed's dates (closing "इति ..., दिनांक ...") are for staff to fill in each deed.
    out.push(l.replace(/(दिनांक|दि\.)\s*[\d०-९]{1,2}[./-][\d०-९]{1,2}[./-][\d०-९]{2,4}/g, "$1 ____"));
    i++;
  }
  return { template: out.join("\n"), found: [...found] };
}

/** The blocks a standard text lacks: neither the block's marker nor the value markers that stand for it. */
export function missingMarkers(template: string): string[] {
  return COLONY_MARKERS.filter((m) => !template.includes(m) && !COLONY_BLOCK_PARTS[m].every((x) => template.includes(x)));
}

const markersOf = (text: string): string[] => text.match(/\{\{[^{}]*\}\}/g) ?? [];
/** "{{…}}" nobody fills (a typing mistake would be printed in the deed): of the standard text and the colony's own lines. */
export function unknownMarkers(template: string, wording?: Partial<ColonyWording> | null): string[] {
  const known: readonly string[] = [...COLONY_MARKERS, ...COLONY_OPTIONAL_MARKERS, ...COLONY_VALUE_MARKERS];
  const out = [
    ...markersOf(template).filter((m) => !known.includes(m)),
    ...markersOf(wording?.buyer ?? "").filter((m) => !(COLONY_BUYER_MARKERS as readonly string[]).includes(m)),
    ...Object.values(wording?.payments ?? {}).flatMap((x) => markersOf(x ?? "").filter((m) => !(COLONY_PAYMENT_MARKERS as readonly string[]).includes(m))),
  ];
  return [...new Set(out)];
}

// ---------- the 4 blocks ----------
/** "ब्लॉक E - प्लाट 47"; without a block "प्लाट 95" in a plotted colony, "यूनिट TF-16" in a building. */
export function plotLabel(block: string, plotNo: string, kind: string = "SHOP"): string {
  return block ? `ब्लॉक ${block} - प्लाट ${plotNo}` : `${kind === "PLOT" ? "प्लाट" : "यूनिट"} ${plotNo}`;
}

export function buyerBlock(buyers: (ColonyBuyer & { aadhaarText?: string; panText?: string })[]): string {
  const parties = buyers.map((b) =>
    formatParty({ name: b.name, relation: b.relation, guardian: b.guardian, aadhaar: b.aadhaarText ?? (b.aadhaar || null), pan: b.panText ?? (b.pan || null) }),
  );
  return formatPartyBlock("क्रेता पक्ष", parties);
}

export function plotBlock(
  p: { block: string; plotNo: string; ewFt: number | null; nsFt: number | null; areaSqft: number | null; floor?: string | null },
  kind: string = "PLOT",
): string {
  const sqft = p.areaSqft ?? (p.ewFt && p.nsFt ? p.ewFt * p.nsFt : null);
  const dims = p.ewFt && p.nsFt ? `${r2(p.ewFt)} फुट x ${r2(p.nsFt)} फुट होकर ` : "";
  if (kind === "SHOP") {
    // The wording of the office's shop deeds ("प्रकोष्‍ठ/SHOP क्रमांक - TF - 21", "फ्‍लोर - Third", "एरिया - …").
    return [
      `प्रकोष्ठ/SHOP क्रमांक - ${p.plotNo.replace(/\s*-\s*/g, " - ")}`,
      `फ्लोर - ${floorEn(p.floor) || "____"}`,
      sqft ? `एरिया - ${r2(sqft)} वर्गफुट यानि ${r2(sqft * SQM_PER_SQFT)} वर्गमीटर है।` : "एरिया - ____",
    ].join("\n");
  }
  return [
    ...(p.block ? [`ब्लॉक - ${p.block}`] : []),
    `प्लाट क्रमांक - ${p.plotNo}`,
    sqft ? `क्षेत्रफल - ${dims}${r2(sqft)} वर्गफुट यानी ${r2(sqft * SQM_PER_SQFT)} वर्गमीटर है` : "क्षेत्रफल - ____",
  ].join("\n");
}

/** "तृतीय तल" → "Third" (shop deeds write the floor in English). */
export function floorEn(floor: string | null | undefined): string {
  const f = (floor ?? "").trim();
  const map: [RegExp, string][] = [[/लोअर\s*ग्राउंड/, "Lower Ground"], [/अपर\s*ग्राउंड/, "Upper Ground"], [/भूतल|ग्राउंड/, "Ground"], [/प्रथम/, "First"], [/द्वितीय/, "Second"], [/तृतीय/, "Third"], [/चतुर्थ/, "Fourth"], [/पंचम/, "Fifth"]];
  return map.find(([re]) => re.test(f))?.[1] ?? f.replace(/\s*floor$/i, "").replace(/^\w/, (c) => c.toUpperCase());
}

export function boundaryBlock(p: { east: string | null; west: string | null; north: string | null; south: string | null }, kind: string = "PLOT"): string {
  const v = (x: string | null) => (x?.trim() ? x.trim() : "____");
  if (kind === "SHOP") return [`पूरब दिशा में : ${v(p.east)}`, `पश्चिम दिशा में : ${v(p.west)}`, `उत्तर दिशा में : ${v(p.north)}`, `दक्षिण दिशा में : ${v(p.south)}`].join("\n");
  return ["जिसकी चतुःसीमा निम्न प्रकार है -", `पूर्व - ${v(p.east)}`, `पश्चिम - ${v(p.west)}`, `उत्तर - ${v(p.north)}`, `दक्षिण - ${v(p.south)}`].join("\n");
}

const MODE_HI: Record<string, string> = { cash: "नकद", cheque: "चैक", upi: "यू.पी.आई.", rtgs: "आर.टी.जी.एस./एन.ई.एफ.टी.", dd: "डिमांड ड्राफ्ट", loan: "बैंक ऋण" };
const dmy = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const inr = (n: number) => n.toLocaleString("en-IN");

const paymentLine = (x: Instalment) => `दिनांक ${dmy(x.date)} को रूपये ${inr(x.amount)}/- ${MODE_HI[x.mode] ?? x.mode}${x.ref ? ` (${x.ref})` : ""} द्वारा`;

export function paymentBlock(consideration: number, inst: Instalment[]): string {
  const lines = [
    `उक्त विक्रीत प्लाट का प्रतिफल रूपये ${inr(consideration)}/- (${numberToHindiRupees(consideration)}) विक्रेता ने क्रेता से निम्नानुसार प्राप्त कर लिया है -`,
    ...inst.map((x, i) => `${i + 1}. ${paymentLine(x)}`),
    "अब भविष्य में कुछ भी लेना देना शेष नहीं रहा है।",
  ];
  return lines.join("\n");
}

/** The template with every marker filled (one pass: a value is never read as a marker). */
export function fillTemplate(template: string, v: Record<string, string>): string {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (m, k: string) => v[k] ?? m);
}

export function deedTitle(project: string, block: string, plotNo: string, buyer: string, kind: string = "PLOT"): string {
  const where = block ? `ब्लॉक ${block} प्लाट ${plotNo}` : plotLabel("", plotNo, kind);
  return `विक्रय पत्र — ${project} ${where} — ${buyer}`.slice(0, 200);
}

// ---------- the colony's own wording ----------
/**
 * The plot's size as printed: sides in metres (two decimals) and feet, area in
 * sq m and sq ft. When the sides make up the area, the sq m is the product of
 * the printed metres, so the line adds up (9.14 x 15.24 = 139.29); a plot of
 * another shape gets it from the sq ft.
 */
export function plotMeasures(p: { ewFt: number | null; nsFt: number | null; areaSqft: number | null }) {
  const sides = p.ewFt && p.nsFt ? p.ewFt * p.nsFt : null;
  const sqft = p.areaSqft ?? sides;
  const metres = (ft: number | null) => (ft ? (ft * M_PER_FT).toFixed(2) : null);
  const ewM = metres(p.ewFt);
  const nsM = metres(p.nsFt);
  const square = sides && sqft && Math.abs(sides - sqft) / sqft <= 0.01;
  return {
    ewM,
    nsM,
    ewFt: p.ewFt ? String(r2(p.ewFt)) : null,
    nsFt: p.nsFt ? String(r2(p.nsFt)) : null,
    sqm: square ? (Number(ewM) * Number(nsM)).toFixed(2) : sqft ? (sqft * SQM_PER_SQFT).toFixed(2) : null,
    sqft: sqft ? String(r2(sqft)) : null,
  };
}

/** "स्व. …" before a name: the person is no more. */
export const LATE = /^\s*(?:स्व\.\s*|स्व\s+|स्वर्गीय\s+|late\.?\s+)/i;
/** "मोहन लाल" → "श्री मोहन लाल"; "स्व. श्री मोहन लाल" keeps its "स्व."; empty stays empty. */
const withShri = (name: string) => (name.trim() ? `${LATE.test(name) ? "स्व. " : ""}श्री ${stripHonorific(name.replace(LATE, ""))}` : "");

export type DeedBuyer = Pick<ColonyBuyer, "name" | "relation" | "guardian" | "address"> & {
  /** Last four digits of the Aadhaar: all that the colony's own wording ever prints. */
  aadhaarLast4: string | null;
  /** Read from a card that says only C/O: the relation is still to be chosen. */
  relationUnsure?: boolean;
};
/** Label of a blank deed date (the only blank a deed made by itself may have). */
export const DEED_DATE_LABEL = "विलेख दिनांक";
/** The office party line, for a colony without its own buyer line. */
const OFFICE_BUYER = "{{TITLE}} {{NAME}} {{RELATION}} {{GUARDIAN}} (आधार नं. {{AADHAAR}})";

/**
 * The values of a standard text in the colony's own wording (COLONY_VALUE_MARKERS)
 * and the labels of what stays blank in it. Several buyers are numbered; every
 * payment is a line of its own.
 */
export function ownWordingValues(i: {
  template: string;
  wording: Partial<ColonyWording> | null | undefined;
  plot: { block: string; plotNo: string; ewFt: number | null; nsFt: number | null; areaSqft: number | null; east: string | null; west: string | null; north: string | null; south: string | null };
  buyers: DeedBuyer[];
  consideration: number;
  instalments: Instalment[];
  expenseBy: string | null | undefined;
  deedDate: string | null | undefined;
}): { values: Record<string, string>; blanks: string[] } {
  const values: Record<string, string> = {};
  const blanks = new Set<string>();
  const uses = (marker: string) => i.template.includes(`{{${marker}}}`);
  const put = (marker: string, value: string | null | undefined, label: string) => {
    const v = (value ?? "").trim();
    values[marker] = v || BLANK;
    if (!v && uses(marker)) blanks.add(label);
  };
  /** One of the colony's own lines: [value, its label when empty]. */
  const line = (pattern: string, v: Record<string, [string, string]>) =>
    pattern.replace(/\{\{([A-Z_]+)\}\}/g, (m, k: string) => {
      const x = v[k];
      if (x && !x[0]) blanks.add(x[1]);
      return x ? x[0] || BLANK : m;
    });

  if (uses("BUYER_LINES")) {
    const many = i.buyers.length > 1;
    const lines = i.buyers.map((b, n) => {
      const who = many ? `क्रेता ${n + 1}` : "क्रेता";
      const text = line(i.wording?.buyer || OFFICE_BUYER, {
        TITLE: [honorificFor(b.relation), ""],
        NAME: [stripHonorific(b.name), `${who} का नाम`],
        RELATION: [b.relationUnsure ? "" : b.relation, `${who} का संबंध (पुत्र / पुत्री / पत्नी)`],
        GUARDIAN: [withShri(b.guardian), `${who} के पिता / पति का नाम`],
        AADHAAR: [b.aadhaarLast4 ? `XXXX XXXX ${b.aadhaarLast4}` : "", `${who} का आधार`],
        ADDRESS: [b.address.replace(/[।\s]+$/, "").trim(), `${who} का पता`],
      });
      return many ? `${n + 1}. ${text}` : text;
    });
    put("BUYER_LINES", lines.join("\n"), "क्रेता");
  }
  if (uses("PAYMENT_LINES")) {
    const lines = i.instalments.map((x, n) => {
      const which = i.instalments.length > 1 ? `भुगतान ${n + 1}` : "भुगतान";
      const own = i.wording?.payments?.[x.mode];
      return own
        ? line(own, { AMOUNT: [inr(x.amount), ""], BANK: [(x.bank ?? "").trim(), `${which} का बैंक`], REF: [x.ref.trim(), `${which} का नंबर`], DATE: [dmy(x.date), ""] })
        : `${paymentLine(x)}।`;
    });
    put("PAYMENT_LINES", lines.join("\n"), "भुगतान का विवरण");
  }
  const m = plotMeasures(i.plot);
  put("PLOT_NO", i.plot.plotNo, "प्लाट क्रमांक");
  put("BLOCK", i.plot.block, "ब्लॉक");
  put("EW_M", m.ewM, "पूर्व-पश्चिम की नाप");
  put("NS_M", m.nsM, "उत्तर-दक्षिण की नाप");
  put("EW_FT", m.ewFt, "पूर्व-पश्चिम की नाप");
  put("NS_FT", m.nsFt, "उत्तर-दक्षिण की नाप");
  put("SQM", m.sqm, "क्षेत्रफल");
  put("SQFT", m.sqft, "क्षेत्रफल");
  put("EAST", i.plot.east, "पूर्व की सीमा");
  put("WEST", i.plot.west, "पश्चिम की सीमा");
  put("NORTH", i.plot.north, "उत्तर की सीमा");
  put("SOUTH", i.plot.south, "दक्षिण की सीमा");
  put("AMOUNT", i.consideration ? inr(i.consideration) : "", "प्रतिफल राशि");
  put("AMOUNT_WORDS", i.consideration ? numberToHindiWords(i.consideration) : "", "प्रतिफल राशि");
  put("EXPENSE_BY", i.expenseBy === "BUYER" ? "क्रेता पक्ष" : i.expenseBy === "SELLER" ? "विक्रेता पक्ष" : "", "पंजीयन खर्च कौन देगा");
  put("DEED_DATE", i.deedDate ? dmy(i.deedDate) : "", DEED_DATE_LABEL);
  return { values, blanks: [...blanks] };
}

const MODE_SHORT: Record<string, string> = { cash: "नकद", cheque: "चैक", upi: "UPI", rtgs: "RTGS/NEFT", dd: "DD", loan: "बैंक ऋण" };
/** What a sale now says, line by line, for the sender to compare with the papers (of an Aadhaar only the last four digits). */
export function saleLines(buyers: DeedBuyer[], inst: Instalment[]): string[] {
  const people = buyers.map((b, i) =>
    [
      `${buyers.length > 1 ? `क्रेता ${i + 1}` : "क्रेता"}: ${b.name ? `${honorificFor(b.relation)} ${stripHonorific(b.name)}` : BLANK}${b.guardian ? ` ${b.relationUnsure ? "C/O" : b.relation} ${withShri(b.guardian)}` : ""}`,
      ...(b.aadhaarLast4 ? [`आधार XXXX ${b.aadhaarLast4}`] : []),
      ...(b.address ? [`निवासी ${b.address}`] : []),
    ].join(", "),
  );
  const paid = inst.map((x) => `भुगतान: ₹${inr(x.amount)} ${MODE_SHORT[x.mode] ?? x.mode}${x.ref ? ` ${x.ref}` : ""}${x.bank ? `, ${x.bank}` : ""}, ${dmy(x.date)}`);
  return [...people, ...paid];
}

// ---------- checks ----------
export function saleChecks(input: {
  consideration: number;
  instalments: Instalment[];
  buyers: (ColonyBuyer & { relationUnsure?: boolean })[];
  plot: { areaSqft: number | null; ewFt: number | null; nsFt: number | null };
  /** From the office guideline calculator (colonyGuideline). */
  guideline: { value: number; how: string } | null;
  otherSaleOfPlot: boolean;
  plotSold: boolean;
}): ColonyCheck[] {
  const out: ColonyCheck[] = [];
  if (input.plotSold || input.otherSaleOfPlot) out.push({ level: "error", code: "doubleSale", message: "यह प्लाट पहले ही बिक चुका है / इसकी दूसरी बिक्री दर्ज है।" });
  // A draft read from photos may still lack the very things a deed is about.
  const lacks = [...(input.buyers.length && input.buyers.every((b) => b.name.trim().length >= 2) ? [] : ["क्रेता का नाम"]), ...(input.consideration ? [] : ["कुल राशि (प्रतिफल)"])];
  if (lacks.length) out.push({ level: "error", code: "incomplete", message: `अभी भरना बाकी है: ${lacks.join(", ")}।` });
  input.buyers.forEach((b, i) => {
    if (b.relationUnsure) out.push({ level: "error", code: "relation", message: `क्रेता ${i + 1}: पुत्र / पुत्री / पत्नी चुनें (आधार पर नहीं लिखा)।` });
  });
  const total = input.instalments.reduce((a, x) => a + x.amount, 0);
  if (input.consideration && total !== input.consideration) {
    out.push({ level: "error", code: "paymentTotal", message: `किश्तों का जोड़ ₹${inr(total)} प्रतिफल ₹${inr(input.consideration)} के बराबर नहीं है।` });
  }
  const cash = input.instalments.filter((x) => x.mode === "cash");
  if (cash.some((x) => x.amount >= CASH_LIMIT) || cash.reduce((a, x) => a + x.amount, 0) >= CASH_LIMIT) {
    out.push({ level: "warning", code: "cashLimit", message: "नकद भुगतान ₹2 लाख या अधिक है (आयकर अधिनियम 2025 धारा 186, पहले 269ST) — जाँचें।" });
  }
  const { areaSqft, ewFt, nsFt } = input.plot;
  if (areaSqft && ewFt && nsFt && Math.abs(ewFt * nsFt - areaSqft) / areaSqft > 0.01) {
    out.push({ level: "warning", code: "areaMismatch", message: `नाप (${ewFt} x ${nsFt} = ${r2(ewFt * nsFt)} वर्गफुट) और क्षेत्रफल (${areaSqft} वर्गफुट) मेल नहीं खाते।` });
  }
  if (input.guideline && input.consideration && input.consideration < input.guideline.value) {
    out.push({
      level: "warning",
      code: "belowGuideline",
      message: `प्रतिफल गाइडलाइन मूल्य (₹${inr(input.guideline.value)}; ${input.guideline.how}) से कम है — स्टाम्प शुल्क गाइडलाइन पर लगेगा।`,
    });
  }
  input.buyers.forEach((b, i) => {
    const miss = missingSampadaFields({
      name: b.name,
      guardian: b.guardian,
      motherName: b.motherName,
      aadhaar: b.aadhaar,
      mobile: b.mobile,
      email: b.email,
      address: b.address,
    } as any);
    if (miss.length) out.push({ level: "warning", code: "sampadaFields", message: `क्रेता ${i + 1}: संपदा 2.0 के लिए अधूरा (${miss.length} जानकारी बाकी)।` });
  });
  return out;
}

// ---------- plot master import ----------
/** CSV (comma / semicolon / tab) or XLSX (first sheet) → rows of strings. */
export function readTable(buf: Buffer, fileName: string): string[][] {
  if (/\.xlsx$/i.test(fileName) || buf.subarray(0, 2).toString() === "PK") return readXlsx(buf);
  const text = buf.toString("utf8").replace(/^﻿/, "");
  const sep = (text.split("\n")[0]!.match(/[;\t]/) ?? [","])[0]!;
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => splitCsv(l, sep));
}

function splitCsv(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q) {
      if (c === '"' && line[i + 1] === '"') (cur += '"'), i++;
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) out.push(cur.trim()), (cur = "");
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** Minimal XLSX reader: zip central directory → sharedStrings + first worksheet. */
export function readXlsx(buf: Buffer): string[][] {
  const files = unzip(buf);
  const xmlText = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const shared = [...(files.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    xmlText([...m[1]!.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")),
  );
  const sheetName = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  const sheet = sheetName ? files.get(sheetName)! : "";
  const rows: string[][] = [];
  for (const rm of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const cm of rm[1]!.matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1]!;
      const ref = attrs.match(/r="([A-Z]+)\d+"/)?.[1] ?? "";
      const col = ref ? [...ref].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
      const type = attrs.match(/t="(\w+)"/)?.[1];
      const inner = cm[2] ?? "";
      let v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "";
      if (type === "s") v = shared[Number(v)] ?? "";
      else if (type === "inlineStr") v = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("");
      while (row.length < col) row.push("");
      row[col] = xmlText(v).trim();
    }
    if (row.some((c) => c)) rows.push(row);
  }
  return rows;
}

function unzip(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(start, start + csize);
    if (/\.xml$/.test(name)) out.set(name, (method === 8 ? inflateRawSync(data) : data).toString("utf8"));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export interface PlotRow {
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
  /** Only when the file says "बिका" / "sold". */
  status?: "SOLD";
}

const HEADERS: Record<Exclude<keyof PlotRow, "status">, RegExp> = {
  block: /^(ब्लॉक|ब्लाक|block)$/i,
  plotNo: /^(प्ला(ट|ॅट)\s*(क्रमांक|नं\.?|नंबर)?|plot\s*(no\.?|number)?)$/i,
  ewFt: /^(पूर्व.?पश्चिम|ew|e-w|east.?west|चौड़ाई|width)(\s*\(.*\))?$/i,
  nsFt: /^(उत्तर.?दक्षिण|ns|n-s|north.?south|लंबाई|length)(\s*\(.*\))?$/i,
  areaSqft: /^(क्षेत्रफल|area)(\s*\(.*\))?$/i,
  east: /^(पूर्व|east)$/i,
  west: /^(पश्चिम|west)$/i,
  north: /^(उत्तर|north)$/i,
  south: /^(दक्षिण|south)$/i,
  corner: /^(कॉर्नर|कोर्नर|कोना|corner)(\s*\(.*\))?$/i,
  floor: /^(तल|मंजिल|मंज़िल|floor)$/i,
};
const num = (s: string | undefined) => {
  const v = (s ?? "").replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d))).replace(/[^\d.]/g, "");
  return v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null;
};

/** A side in metres → feet; the whole foot when that is what the metres were rounded from (9.14 m → 30 ft). */
export function metresToFeet(m: number): number {
  const whole = Math.round(m / M_PER_FT);
  return whole > 0 && Number((whole * M_PER_FT).toFixed(2)) === m ? whole : Math.round((m / M_PER_FT) * 1e4) / 1e4;
}
/** Sq m → sq ft; the product of the sides in feet when it is the same area up to the rounding of the metres. */
export function sqmToSqft(sqm: number, ewFt: number | null, nsFt: number | null): number {
  const sides = ewFt && nsFt ? ewFt * nsFt : null;
  return r2(sides && Math.abs(sides * SQM_PER_SQFT - sqm) / sqm < 0.002 ? sides : sqm / SQM_PER_SQFT);
}
/** "क्षेत्रफल वर्गमीटर" → "क्षेत्रफल (वर्गमीटर)": the unit always in brackets, as HEADERS expects it. */
const unitInBrackets = (h: string) =>
  h.replace(/^([^()]*[^()\s])\s+((?:वर्ग\s*)?(?:मीटर|फुट|फीट)|sq\.?\s*(?:m|mtr|met(?:er|re)s?|ft|feet)\.?|met(?:er|re)s?|mtr|feet|ft)\.?$/i, "$1 ($2)");
const IN_METRES = /\(\s*(?:(?:वर्ग\s*)?(?:मीटर|मी\.?)|(?:sq\.?\s*)?(?:m|mt|mtr|met(?:er|re)s?)\.?)\s*\)$/i;

/**
 * Header row → plot rows; errors per row (Hindi). Sizes may be in feet or in
 * metres ("पूर्व-पश्चिम (मीटर)", "क्षेत्रफल (वर्गमीटर)"); with both, feet are taken.
 */
export function parsePlots(rows: string[][], hasBlocks = true): { plots: (PlotRow & { row: number })[]; errors: { row: number; reason: string }[] } {
  const errors: { row: number; reason: string }[] = [];
  if (!rows.length) return { plots: [], errors: [{ row: 1, reason: "फ़ाइल खाली है।" }] };
  const head = rows[0]!.map((h) => unitInBrackets(h.trim()));
  type Col = keyof typeof HEADERS;
  const col = {} as Record<Col, number>;
  for (const k of Object.keys(HEADERS) as Col[]) col[k] = head.findIndex((h) => HEADERS[k].test(h) && !IN_METRES.test(h));
  const metre = (k: Col) => head.findIndex((h) => HEADERS[k].test(h) && IN_METRES.test(h));
  const inMetres = { ewFt: metre("ewFt"), nsFt: metre("nsFt"), areaSqft: metre("areaSqft") };
  const statusCol = head.findIndex((h) => /^(स्थिति|status)$/i.test(h));
  // A colony without blocks: a (say empty) "ब्लॉक" column is not read.
  if (!hasBlocks) col.block = -1;
  // Shop / unit projects may have no "ब्लॉक" column ("यूनिट" / "दुकान" in the plot column).
  if (col.plotNo < 0) col.plotNo = head.findIndex((h) => /^(यूनिट|दुकान|unit|shop)\s*(क्रमांक|नं\.?|नंबर|no\.?)?$/i.test(h));
  if (col.plotNo < 0) return { plots: [], errors: [{ row: 1, reason: 'पहली पंक्ति में "ब्लॉक" और "प्लाट क्रमांक" (या "यूनिट क्रमांक") कॉलम चाहिए।' }] };
  const plots: (PlotRow & { row: number })[] = [];
  const seen = new Set<string>();
  rows.slice(1).forEach((r, i) => {
    const row = i + 2;
    const get = (k: Col) => (col[k] >= 0 ? (r[col[k]] ?? "").trim() : "");
    const m = (k: keyof typeof inMetres) => (inMetres[k] >= 0 ? num(r[inMetres[k]]) : null);
    const side = (k: "ewFt" | "nsFt") => num(get(k)) ?? (m(k) ? metresToFeet(m(k)!) : null);
    const block = get("block").toUpperCase();
    const plotNo = col.block < 0 ? get("plotNo").replace(/\s+/g, "").toUpperCase() : get("plotNo");
    if ((col.block >= 0 && !block) || !plotNo) return errors.push({ row, reason: "ब्लॉक या प्लाट क्रमांक खाली है।" });
    const key = `${block}|${plotNo}`;
    if (seen.has(key)) return errors.push({ row, reason: `${block ? `ब्लॉक ${block} ` : ""}प्लाट ${plotNo} दो बार है।` });
    seen.add(key);
    const ewFt = side("ewFt");
    const nsFt = side("nsFt");
    plots.push({
      row,
      block,
      plotNo,
      ewFt,
      nsFt,
      areaSqft: num(get("areaSqft")) ?? (m("areaSqft") ? sqmToSqft(m("areaSqft")!, ewFt, nsFt) : null),
      east: get("east") || null,
      west: get("west") || null,
      north: get("north") || null,
      south: get("south") || null,
      corner: /^(हाँ|हां|हा|yes|y|1|true|कॉर्नर|corner)$/i.test(get("corner")),
      floor: get("floor") || null,
      ...(statusCol >= 0 && /^(बिक|विक्रीत|रजिस्ट्री|sold|registered)/i.test((r[statusCol] ?? "").trim()) ? { status: "SOLD" as const } : {}),
    });
  });
  return { plots, errors };
}

// ---------- company mode (WhatsApp) ----------
/** "TF-16" / "दुकान TF 16" → the unit number of a SHOP project. */
export function parseUnitRef(text: string): string | null {
  const s = text.replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
  const m = s.match(/(?:दुकान|शॉप|shop|यूनिट|unit)?\s*(?:क्रमांक|नं\.?|no\.?)?\s*\b([A-Za-z]{1,3})\s*-?\s*(\d{1,4}[A-Za-z]?)\b/i);
  return m ? `${m[1]!.toUpperCase()}-${m[2]!.toUpperCase()}` : null;
}

/** "E-47" / "ब्लॉक E प्लाट 47" → { block, plotNo }; in a colony without blocks "95" / "प्लाट 95" (nothing else in the text). */
export function parsePlotRef(text: string, hasBlocks = true): { block: string; plotNo: string } | null {
  const s = text.replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
  if (!hasBlocks) {
    const n = s.match(/^\s*(?:प्लाट|प्लॉट|plot)?\s*(?:क्रमांक|नंबर|नं\.?|number|no\.?)?\s*[-:]?\s*(\d{1,4}[A-Za-z]?)\s*$/i);
    return n ? { block: "", plotNo: n[1]!.toUpperCase() } : null;
  }
  const m = s.match(/(?:ब्लॉक|ब्लाक|block)?\s*([A-Za-z])\s*[-/ ]\s*(?:प्लाट|प्लॉट|plot)?\s*(\d{1,4}[A-Za-z]?)/i);
  return m ? { block: m[1]!.toUpperCase(), plotNo: m[2]! } : null;
}

/**
 * Company's sale message:
 *   बिक्री E-47
 *   क्रेता: श्याम पुत्र श्री मोहन
 *   पता: ...   मोबाइल: ...   राशि: 1500000   भागीदार: महेश
 * → the fields (Aadhaar is taken on the web form, never over chat).
 */
export function parseCompanySale(text: string, hasBlocks = true): {
  plot: { block: string; plotNo: string } | null;
  buyer: { name: string; relation: "पुत्र" | "पुत्री" | "पत्नी"; guardian: string } | null;
  address: string;
  mobile: string;
  amount: number | null;
  partner: string;
} | null {
  const lines = text.split(/\n/).map((l) => l.trim());
  if (!/^(बिक्री|बिक्रि|sale|bikri)(?=\s|$)/i.test(lines[0] ?? "")) return null;
  const field = (re: RegExp) => lines.find((l) => re.test(l))?.replace(re, "").replace(/^\s*[:：-]\s*/, "").trim() ?? "";
  const who = field(/^(क्रेता|खरीदार|buyer|kreta)/i);
  const rel = who.match(/^(.*?)\s+(पुत्र|पुत्री|पत्नी)\s+(.+)$/);
  const amt = field(/^(राशि|प्रतिफल|amount|rashi)/i).replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
  const lakh = amt.match(/([\d.]+)\s*(लाख|lakh)/i);
  const amount = lakh ? Math.round(Number(lakh[1]) * 100_000) : Number(amt.replace(/[^\d]/g, "")) || null;
  return {
    plot: parsePlotRef(lines[0]!.replace(/^(बिक्री|बिक्रि|sale|bikri)\s*/i, ""), hasBlocks),
    buyer: rel ? { name: stripHonorific(rel[1]!), relation: rel[2] as "पुत्र", guardian: stripHonorific(rel[3]!.replace(/^स्व\.?\s+(?!श्री)/, "")) } : null,
    address: field(/^(पता|address|pata)/i),
    mobile: field(/^(मोबाइल|mobile|फोन)/i).replace(/\D/g, "").slice(-10),
    amount,
    partner: field(/^(भागीदार|partner)/i),
  };
}
