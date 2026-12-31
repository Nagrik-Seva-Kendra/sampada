/**
 * Faithful port of the office's own guideline calculator
 * ("MP_Guideline_Calculator_2026-27.html", function calc()).
 *
 * Every formula, constant and rounding step below mirrors that file. Behaviour is
 * locked by golden tests (calculator.spec.ts) whose expected values were produced
 * by running the original HTML calculator. If the office changes the calculator,
 * change it here and regenerate the golden values — never "improve" a formula here.
 */
import { GWALIOR_2026_27_RAW, type GuidelineRow } from "./gwalior-2026-27.data.js";

export interface GuidelineEntry {
  sno: number;
  hi: string;
  en: string;
  ward: string;
  teh: string;
  pr: number; // भूखण्ड आवासीय / sqm
  pc: number; // भूखण्ड व्यावसायिक / sqm
  pi: number; // भूखण्ड औद्योगिक / sqm
  brt: number;
  bbt: number;
  btt: number;
  ktt: number;
  shop: number;
  office: number;
  godown: number;
  multi_res: number;
  multi_com: number;
  agri_irr: number; // per hectare
  agri_unirr: number; // per hectare
  subcl_res: number;
  subcl_com: number;
  /** Other districts' rows (guideline/districts.ts) carry their area type, town and district; Gwalior's derive them. */
  zone?: ZoneType;
  urban?: boolean;
  town?: string;
  district?: string;
  /** A ward that has only a name in the register ("भगत सिंह वार्ड"); `ward` is then "0" (Gwalior's cantonment and Mohana keep a number). */
  wardName?: string;
}

/** The ward as it is told to a customer: its name when it has no number of its own; null for a village. */
export function wardSay(e: Pick<GuidelineEntry, "ward" | "wardName">): string | null {
  if (e.wardName) return e.wardName;
  const w = e.ward.trim();
  return /^\d+$/.test(w) && Number(w) > 0 ? `वार्ड ${Number(w)}` : null;
}

/** The small towns of Gwalior district: each has wards of its own ("मोहना वार्ड 5"). */
const TOWNS: Record<string, string> = { Dabra: "डबरा", Mohana: "मोहना", Chinour: "चीनोर", Bhitarwar: "भितरवार", Bilaua: "बिलौआ", Pichhore: "पिछोर" };

const toEntry = (r: GuidelineRow): GuidelineEntry => {
  const n = r as unknown as (string | number)[];
  const num = (i: number) => Number(n[i]) || 0;
  return {
    sno: num(0),
    hi: String(n[1] ?? ""),
    en: String(n[2] ?? ""),
    ward: String(n[3] ?? ""),
    teh: String(n[4] ?? ""),
    pr: num(5), pc: num(6), pi: num(7),
    brt: num(8), bbt: num(9), btt: num(10), ktt: num(11),
    shop: num(12), office: num(13), godown: num(14),
    multi_res: num(15), multi_com: num(16),
    agri_irr: num(17), agri_unirr: num(18),
    subcl_res: num(19), subcl_com: num(20),
    town: /^\d+$/.test(String(n[3] ?? "").trim()) ? TOWNS[String(n[4] ?? "")] : undefined,
    wardName: String(n[21] ?? "") || undefined,
  };
};

/**
 * Every row with a rate. The office calculator dropped rows under ₹500/sqm plot rate, which left out
 * 72 real villages (Ikhara, Bhangarh, Karora… in Bhitarwar); the other districts never had that filter.
 */
export const GUIDELINE_DATA: GuidelineEntry[] = GWALIOR_2026_27_RAW.filter((r) => {
  const n = r as unknown as number[];
  return n[0] && (Number(n[5]) > 0 || Number(n[17]) > 0 || Number(n[18]) > 0);
}
).map(toEntry);

// ---------------------------------------------------------------- units
/** Sampada's own factor (verified by the office against sampada.mpigr.gov.in). */
export const SQFT_TO_SQM = 0.092903;

export type AreaUnit = "sqm" | "sqft" | "hect" | "acre" | "bigha_p" | "bigha_k";

/** Plot/flat inputs: sqft is converted and rounded to 6 decimals (calculator toSqm()). */
export function plotAreaToSqm(value: number, unit: "sqm" | "sqft"): number {
  if (unit === "sqft") return Math.round(value * SQFT_TO_SQM * 1e6) / 1e6;
  return value;
}

/** Agricultural inputs (calculator agri section — plain multiplication, no rounding). */
export function agriAreaToSqm(value: number, unit: Exclude<AreaUnit, "sqft">): number {
  if (unit === "hect") return value * 10000;
  if (unit === "acre") return value * 4046.86;
  if (unit === "bigha_p") return value * 2529.0;
  if (unit === "bigha_k") return value * 843.0;
  return value;
}

// ---------------------------------------------------------------- search helpers
export function normalizeHindiSpelling(s: string): string {
  let t = s.normalize ? s.normalize("NFC") : s;
  t = t.replace(/[\u200B-\u200F\uFEFF]/g, "");
  t = t.replace(/औ/g, "ओ");
  t = t
    .replace(/ड़/g, "ड").replace(/ढ़/g, "ढ").replace(/फ़/g, "फ")
    .replace(/ज़/g, "ज").replace(/ऩ/g, "न").replace(/ऱ/g, "र").replace(/य़/g, "य");
  return t;
}

// ---------------------------------------------------------------- zone
export type ZoneType = "nigam1" | "nigam2" | "nagar" | "parishad" | "gramin";
const NIGAM_TEHSILS = ["gird", "murar", "citycenter", "gwalior"];
/** Gwalior district: the numbered wards of Dabra tehsil are Nagar Palika Dabra (wards 1-30).
 *  SAMPADA values agri land there with the 500 sq.m slabs (checked 14-12-2026, ward 01: 0.05 ha = Rs 20,50,000). */
const PALIKA_TEHSILS = ["dabra"];
// Rows 1284-1313 (the Mohana wards, Mohana bypass / Patai road) were printed under Dabra ward 30; on SAMPADA they are
// Nagar Parishad Mohana (SRO Gwalior 1), tagged (1.4): Ambedkar ward bypass road 0.05 ha = Rs 31,02,000 (300 sqm),
// 14-12-2026. The data now says "Mohana", so they fall to parishad below.

/** A village (Planning Area or not) by its guideline tag: "(1.1)" → the 1000 sq.m slabs (Angel Park, Kalod Hala,
 *  Indore, 0.05 ha = Rs 45,60,001 on SAMPADA, a rupee of float rounding), "(1.2)" / "(1.3)" → the 500 sq.m slabs, else gramin
 *  (SAMPADA 14-12-2026: Hansai Mevada (1.2) Non-Planning, Morena, also on 500; Karua (1.4), Morena, on 300). */
export function planningAreaZone(en?: string, hi?: string): ZoneType {
  const tagged = `${en ?? ""} ${hi ?? ""}`;
  if (/\(1\.1\)/.test(tagged)) return "nigam1";
  return /\(1\.[23]\)/.test(tagged) ? "nagar" : "gramin";
}

/** calculator detectZoneType(); null = undetermined. */
export function detectZoneType(d: GuidelineEntry): ZoneType | null {
  if (d.zone) return d.zone;
  const ward = String(d.ward ?? "").trim().toUpperCase();
  const teh = String(d.teh ?? "").trim().toLowerCase();
  // A Planning Area village tagged (1.2) / (1.3) is valued on the 500 sq.m slabs (SAMPADA 14-12-2026:
  // Siroli and Addupura Jageer, Gwalior; Chhapdi (1.2) and Semri Bazyaft (1.3), Bhopal). Tagged (1.4) / (1.5)
  // it stays on the gramin rule (Beragarh (1.4), Dabra, 07-12-2026; Luharpura (1.5), Gwalior, 14-12-2026).
  if (ward === "PLANNING AREA") return planningAreaZone(d.en, d.hi);
  if (ward === "NON-PLANNING AREA") return planningAreaZone(d.en, d.hi);
  if (/^\d+$/.test(ward)) {
    if (NIGAM_TEHSILS.includes(teh)) return "nigam1";
    if (PALIKA_TEHSILS.includes(teh)) return "nagar";
    return "parishad";
  }
  return null;
}

/** calculator stamp-duty block: isNigam = numeric ward of up to 3 chars. */
export function isNigamArea(d: GuidelineEntry): boolean {
  // Other districts: any municipal ward (nagar nigam / palika / parishad) is urban.
  if (d.urban !== undefined) return d.urban;
  if (!d.ward) return false;
  const wardNum = parseInt(d.ward, 10);
  return !isNaN(wardNum) && wardNum > 0 && d.ward.length <= 3;
}

// ---------------------------------------------------------------- plot
export interface PlotInput {
  entry: GuidelineEntry;
  areaSqm: number;
  use: "res" | "com" | "ind";
  roadPct?: number;
  corner?: boolean;
  foundation?: boolean;
}
export function plotValue(p: PlotInput) {
  const baseR = p.use === "res" ? p.entry.pr : p.use === "com" ? p.entry.pc : p.entry.pi;
  const rMul = 1 + (p.roadPct ?? 0) / 100;
  const cMul = p.corner && p.foundation ? 1.2 : p.corner || p.foundation ? 1.1 : 1.0;
  const rate = baseR * rMul * cMul;
  return { baseRate: baseR, rate, value: rate * p.areaSqm };
}

// ---------------------------------------------------------------- agriculture
interface Slab { from: number; to: number; pct: number }
function slabsFor(zone: ZoneType): { threshold: number; slabs: Slab[] } {
  if (zone === "nigam1")
    return { threshold: 1000, slabs: [{ from: 0, to: 400, pct: 1 }, { from: 400, to: 700, pct: 0.8 }, { from: 700, to: 1000, pct: 0.6 }] };
  if (zone === "nigam2" || zone === "nagar")
    return { threshold: 500, slabs: [{ from: 0, to: 200, pct: 1 }, { from: 200, to: 350, pct: 0.8 }, { from: 350, to: 500, pct: 0.6 }] };
  // Gramin uses the same 300 sqm slabs (checked on SAMPADA 07-12-2026: Urhana, Morena and Gadajar, Gwalior).
  if (zone === "parishad" || zone === "gramin")
    return { threshold: 300, slabs: [{ from: 0, to: 120, pct: 1 }, { from: 120, to: 210, pct: 0.8 }, { from: 210, to: 300, pct: 0.6 }] };
  return { threshold: 0, slabs: [] };
}

/** "URHANA * (1.4)": a starred gramin location keeps its first 300 sqm at plot slabs whatever the area. */
export const isStarred = (e: GuidelineEntry): boolean => /\*/.test(`${e.en ?? ""} ${e.hi ?? ""}`);

/** A gramin village keeps its first 300 sqm on the plot slabs, whatever the area, when tagged (1.4); tagged (1.5)
 *  it is all agricultural above 300 sqm. The tag decides, not the * (SAMPADA 14-12-2026: Umri (1.4), Balaghat, no * :
 *  0.05 ha = Rs 4,03,960 on the slabs; Nunavaaha * (1.5), Datia: 0.05 ha = Rs 60,000 all agri). No tag: the * decides. */
export const keepsPlotSlabs = (e: GuidelineEntry): boolean => {
  const m = /\(1\.(\d)\)/.exec(`${e.en ?? ""} ${e.hi ?? ""}`);
  return m ? Number(m[1]) <= 4 : isStarred(e);
};

/** The zone's plot-rate part of agricultural land, in sqm, for one seller and one buyer (0 = none). */
export const zoneThreshold = (zone: ZoneType): number => slabsFor(zone).threshold;

export interface BreakdownLine {
  kind: "plot" | "agri" | "agri15";
  sqm: number;
  hect?: number;
  rate: number; // per sqm for plot, per hectare for agri
  value: number;
  pct?: number;
}

export interface AgriInput {
  entry: GuidelineEntry;
  areaSqm: number;
  irrigated: boolean;
  zone: ZoneType;
  roadPct?: number;
  sellers?: number; // separate-khata sellers
  buyers?: number; // non-family buyers
}
/** Undiverted agricultural land (calculator: isDiv === false). */
export function agriValue(a: AgriInput) {
  const roadMul = 1 + (a.roadPct ?? 0) / 100;
  const perHect = (a.irrigated ? a.entry.agri_irr || 0 : a.entry.agri_unirr || 0) * roadMul;
  const plotR = a.entry.pr * roadMul;
  const partyMul = Math.max(Math.max(1, a.sellers ?? 1), Math.max(1, a.buyers ?? 1));
  const base = slabsFor(a.zone);
  const threshold = base.threshold * partyMul;
  const slabs = base.slabs.map((s) => ({ from: s.from * partyMul, to: s.to * partyMul, pct: s.pct }));
  const areaHect = a.areaSqm / 10000;
  // Gramin, not starred: slabs only while the land is within 0.03 ha (per party); larger land is all agricultural.
  const graminAllAgri = a.zone === "gramin" && !keepsPlotSlabs(a.entry) && a.areaSqm > threshold;

  let total = 0;
  const lines: BreakdownLine[] = [];
  const plotPortion = Math.min(a.areaSqm, threshold);
  const agriPortion = Math.max(0, a.areaSqm - threshold);
  const agriPortionH = agriPortion / 10000;

  if (threshold > 0 && slabs.length > 0 && !graminAllAgri) {
    for (const s of slabs) {
      const portion = Math.min(Math.max(0, plotPortion - s.from), s.to - s.from);
      if (portion > 0) {
        const rate = plotR * s.pct;
        const v = portion * rate;
        total += v;
        lines.push({ kind: "plot", sqm: portion, rate, value: v, pct: s.pct });
      }
    }
    if (agriPortion > 0) {
      const v = agriPortionH * perHect;
      total += v;
      lines.push({ kind: "agri", sqm: agriPortion, hect: agriPortionH, rate: perHect, value: v });
    }
  } else {
    const v = areaHect * perHect;
    total = v;
    lines.push({ kind: "agri", sqm: a.areaSqm, hect: areaHect, rate: perHect, value: v });
  }
  return { total, lines, threshold, partyMul };
}

export interface DivertedInput {
  entry: GuidelineEntry;
  areaSqm: number;
  use: "res" | "com" | "ind";
  zone: ZoneType;
  roadPct?: number;
  sellers?: number;
  buyers?: number;
}
/** Diverted agricultural land (calculator: isDiv === true). */
export function divertedValue(d: DivertedInput) {
  const baseDiv = d.use === "com" ? d.entry.pc || 0 : d.use === "ind" ? d.entry.pi || 0 : d.entry.pr || 0;
  const roadMul = 1 + (d.roadPct ?? 0) / 100;
  const plotR = baseDiv * roadMul;
  const partyMul = Math.max(Math.max(1, d.sellers ?? 1), Math.max(1, d.buyers ?? 1));
  const base = slabsFor(d.zone);
  const threshold = base.threshold * partyMul;
  const slabs = base.slabs.map((s) => ({ from: s.from * partyMul, to: s.to * partyMul, pct: s.pct }));

  let total = 0;
  const lines: BreakdownLine[] = [];
  // Gramin, not starred (SAMPADA 07-12-2026, Berkheda, Dabra): below 0.03 ha the slabs; from 0.03 ha the whole
  // area at 1.5 × the irrigated agricultural rate. Starred gramin goes on as the other zones (slabs + 1.5 × agri).
  if (d.zone === "gramin" && !keepsPlotSlabs(d.entry) && d.areaSqm >= threshold) {
    const hect = d.areaSqm / 10000;
    const rate15 = (d.entry.agri_irr || 0) * roadMul * 1.5;
    const v = hect * rate15;
    lines.push({ kind: "agri15", sqm: d.areaSqm, hect, rate: rate15, value: v });
    return { total: v, lines, threshold, partyMul, baseRate: baseDiv };
  }
  const plotPortion = Math.min(d.areaSqm, threshold > 0 ? threshold : d.areaSqm);
  const excess = Math.max(0, d.areaSqm - threshold);
  if (threshold > 0 && slabs.length > 0) {
    for (const s of slabs) {
      const portion = Math.min(Math.max(0, plotPortion - s.from), s.to - s.from);
      if (portion > 0) {
        const rate = plotR * s.pct;
        const v = portion * rate;
        total += v;
        lines.push({ kind: "plot", sqm: portion, rate, value: v, pct: s.pct });
      }
    }
    if (excess > 0) {
      const hect = excess / 10000;
      const rate15 = (d.entry.agri_irr || 0) * roadMul * 1.5;
      const v = hect * rate15;
      total += v;
      lines.push({ kind: "agri15", sqm: excess, hect, rate: rate15, value: v });
    }
  } else {
    const v = d.areaSqm * plotR;
    total = v;
    lines.push({ kind: "plot", sqm: d.areaSqm, rate: plotR, value: v, pct: 1 });
  }
  return { total, lines, threshold, partyMul, baseRate: baseDiv };
}

// ---------------------------------------------------------------- building / duplex
/** calculator depr(): depreciation % by age in years. */
export const depr = (a: number): number =>
  a <= 10 ? 0 : a <= 20 ? 10 : a <= 25 ? 15 : a <= 30 ? 20 : a <= 35 ? 25 : a <= 40 ? 30 : a <= 45 ? 36 : a <= 50 ? 40 : a <= 55 ? 45 : 50;
/** calculator floorFactor(): residential construction, ground 100%, 1st 95%, 2nd 90%, 3rd+ 85%. */
export const floorFactor = (i: number): number => (i === 0 ? 1.0 : i === 1 ? 0.95 : i === 2 ? 0.9 : 0.85);
/** calculator floorFactorCommercial(): shop / office / godown, ground 100%, 1st 80%, 2nd 70%, 3rd+ 60%. */
export const floorFactorCommercial = (i: number): number => (i === 0 ? 1.0 : i === 1 ? 0.8 : i === 2 ? 0.7 : 0.6);

/** calculator getNetRates(): construction rate = the row's building rate less the plot rate (never below 0). */
export function netRates(e: GuidelineEntry) {
  return {
    rcc: Math.max(0, e.brt - e.pr),
    rbc: Math.max(0, e.bbt - e.pr),
    tin: Math.max(0, e.btt - e.pr),
    kac: Math.max(0, e.ktt - e.pr),
    shop: Math.max(0, e.shop - e.pc),
    office: Math.max(0, e.office - e.pc),
    godown: Math.max(0, e.godown - e.pc),
  };
}
export type ConstructionKind = keyof ReturnType<typeof netRates>;
const COMMERCIAL_KINDS: ConstructionKind[] = ["shop", "office", "godown"];

export interface BuildingFloor {
  /** Age in years (whole floor). */
  age: number;
  /** Built-up area (sqm) by construction kind. */
  parts: Partial<Record<ConstructionKind, number>>;
}
export interface BuildingInput {
  entry: GuidelineEntry;
  /** Plot area (sqm) under the building; 0 = construction only. */
  plotSqm: number;
  corner: boolean;
  /** Road premium in percent on the plot rate, the same way as for an open plot (0 = none). */
  roadPct?: number;
  /** Residential-cum-commercial: plot at the commercial rate. */
  rescom: boolean;
  /** Index 0 = ground floor. */
  floors: BuildingFloor[];
}
/** calculator calc(), mode "bldg": plot (pr / pc, road %, corner +10%) + each floor's construction (net rate × floor factor × (1 − depreciation)). */
export function buildingValue(b: BuildingInput) {
  const plotRate = (b.rescom ? b.entry.pc : b.entry.pr) * (1 + (b.roadPct ?? 0) / 100) * (b.corner ? 1.1 : 1.0);
  const plotValue = b.plotSqm * plotRate;
  const nr = netRates(b.entry);
  const floors = b.floors.map((f, idx) => {
    const dp = depr(f.age);
    const parts = (Object.keys(f.parts) as ConstructionKind[])
      .map((k) => {
        const area = f.parts[k] ?? 0;
        const ff = COMMERCIAL_KINDS.includes(k) ? floorFactorCommercial(idx) : floorFactor(idx);
        const rate = nr[k] * ff * (1 - dp / 100);
        return { kind: k, area, rate, value: rate * area, ff };
      })
      .filter((p) => p.area > 0);
    return { idx, dp, parts, area: parts.reduce((s, p) => s + p.area, 0), value: parts.reduce((s, p) => s + p.value, 0) };
  });
  const constructionValue = floors.reduce((s, f) => s + f.value, 0);
  return { plotRate, plotValue, floors, constructionValue, total: plotValue + constructionValue };
}

/** calculator select flatFloorCom: ground 100%, mezzanine / lower-upper ground 90%, 1st 80%, 2nd 70%, 3rd+ 60%. */
export const COMMERCIAL_FLAT_FACTORS = { ground: 1.0, mezzanine: 0.9, first: 0.8, second: 0.7, thirdUp: 0.6 } as const;

// ---------------------------------------------------------------- flat
export function flatValue(f: {
  entry: GuidelineEntry;
  areaSqm: number;
  commercial: boolean;
  floorIdx?: number; // residential: 0..3 (3 = third and above)
  lift?: boolean;
  commercialFloorFactor?: number; // commercial: value of the calculator's flatFloorCom select
}) {
  let baseR: number;
  let ff: number;
  if (!f.commercial) {
    const i = Math.min(3, Math.max(0, f.floorIdx ?? 0));
    if (f.entry.multi_res && f.entry.multi_res > 0) {
      // उपबंध 2.1(2)/(3): no lift 100/95/90/85%, with lift every floor 100%.
      baseR = f.entry.multi_res;
      ff = f.lift ? 1.0 : [1.0, 0.95, 0.9, 0.85][i]!;
    } else {
      // उपबंध 2.1(4): no separate flat rate → RCC built-property rate × 80/75/70/65% (lift or not).
      baseR = f.entry.brt;
      ff = [0.8, 0.75, 0.7, 0.65][i]!;
    }
  } else {
    baseR = f.entry.multi_com && f.entry.multi_com > 0 ? f.entry.multi_com : 0;
    ff = f.commercialFloorFactor ?? 1;
  }
  const rate = baseR * ff;
  return { baseRate: baseR, floorFactor: ff, rate, value: rate * f.areaSqm };
}

// ---------------------------------------------------------------- stamp duty
/** The duties SAMPADA adds up into one stamp duty, each rounded up on its own. */
export interface DutyParts {
  govt: number;
  municipal: number;
  janpad: number;
  upkar: number;
}
export const partsTotal = (p: DutyParts) => p.govt + p.municipal + p.janpad + p.upkar;
/**
 * The duty of a conveyance: govt 5% of the guideline value (`govtRate`: half of it for a gift within the
 * family) and 1% of what the deal is above it; municipal 3% (only inside a nagar nigam / nagar palika) and
 * janpad 1% on the higher of the two; upkar 10% of the govt duty.
 * Checked on SAMPADA's own duty page 24-12-2026: sale in a village at Rs 7,77,777 with a guideline value of
 * Rs 4,41,600 = 25,442 + 0 + 7,778 + 2,545 = Rs 35,765 (fee 13,248: 3% of the guideline value only).
 */
export function conveyanceParts(value: number, urban: boolean, consideration = 0, govtRate = 0.05): DutyParts {
  const base = Math.max(value, consideration);
  const govt = rupees(value * govtRate + (base - value) * 0.01);
  return { govt, municipal: urban ? rupees(base * 0.03) : 0, janpad: rupees(base * 0.01), upkar: rupees(govt * 0.1) };
}
/** The registration fee of a sale: on the guideline value only, 1% when every buyer is a woman. */
export const saleFee = (value: number, allWomen: boolean) => rupees(value * (allWomen ? 0.01 : 0.03));

/**
 * calculator stamp-duty block (MP 2026-27, as coded in the office calculator):
 * nigam: SD 9.5%; otherwise 6.5%. Registration: male 3%, female 1%.
 * Joint (male+female) = male calculation. Consideration above guideline value adds
 * extra duty on the excess: nigam 5.1%, otherwise 2.1%. Made of conveyanceParts() above:
 * rounding the 9.5% / 5.1% totals instead came out Rs 1-3 off in most cases.
 */
export function stampDuty(rawTotal: number, entry: GuidelineEntry, consideration = 0) {
  // The guideline value as SAMPADA shows it (rounded up), and everything worked on that.
  const total = rupees(rawTotal);
  const isNigam = isNigamArea(entry);
  const excessAmt = consideration > total ? consideration - total : 0;
  const excessPct = isNigam ? 0.051 : 0.021;
  const sdPct = isNigam ? 0.095 : 0.065;
  const parts = conveyanceParts(total, isNigam, consideration);
  const sd = partsTotal(parts);
  // For the reply text only: the duty the amount above the guideline adds (the total is the sum of parts above).
  const excessDuty = rupees(excessAmt * excessPct);
  const regMale = saleFee(total, false);
  const regFemale = saleFee(total, true);
  return {
    isNigam,
    sdPct,
    excessPct,
    excessAmt,
    excessDuty,
    parts,
    male: { stampDuty: sd, registration: regMale, total: sd + regMale },
    female: { stampDuty: sd, registration: regFemale, total: sd + regFemale },
    joint: { stampDuty: sd, registration: regMale, total: sd + regMale },
  };
}

/** SAMPADA rounds every rupee figure up (₹2,006.40 → ₹2,007). */
export const rupees = (n: number) => Math.ceil(Math.round(n * 100) / 100); // paisa first: 300 × 99,000.00000000001 stays ₹2,97,00,000
