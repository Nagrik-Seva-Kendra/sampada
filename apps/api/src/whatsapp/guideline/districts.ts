/**
 * Guideline rows for every district of Madhya Pradesh (2026-27).
 *
 * Gwalior keeps the office calculator's own table (gwalior-2026-27.data.ts).
 * The other 51 districts come from the department's registers (English and
 * Hindi PDFs, all 16 rates of every row cross-checked), one gzip file per
 * district under ./data, read only when a customer asks about that district
 * and then kept in memory.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { GUIDELINE_DATA, type GuidelineEntry, normalizeHindiSpelling, planningAreaZone, type ZoneType } from "./calculator.js";
import { type DistrictInfo, MP_DISTRICTS } from "./district-list.js";

export type { DistrictInfo };
export const GWALIOR: DistrictInfo = { key: "gwalior", en: "Gwalior", hi: "ग्वालियर", rows: GUIDELINE_DATA.length };
export const ALL_DISTRICTS: DistrictInfo[] = [...MP_DISTRICTS, GWALIOR].sort((a, b) => a.en.localeCompare(b.en));
const BY_KEY = new Map(ALL_DISTRICTS.map((d) => [d.key, d]));

export const districtByKey = (key: string | null | undefined): DistrictInfo | null => (key ? (BY_KEY.get(key) ?? null) : null);

/** Where the data files are: next to this module (src, or dist when nest copied the assets), else from the repo root. */
function dataDir(): string | null {
  const candidates = [
    join(__dirname, "data"),
    join(process.cwd(), "src/whatsapp/guideline/data"),
    join(process.cwd(), "apps/api/src/whatsapp/guideline/data"),
    join(process.cwd(), "dist/whatsapp/guideline/data"),
    join(process.cwd(), "apps/api/dist/whatsapp/guideline/data"),
  ];
  return candidates.find((d) => existsSync(join(d, "bhopal.json.gz"))) ?? null;
}

const ZONES = new Set<ZoneType>(["nigam1", "nigam2", "nagar", "parishad", "gramin"]);

/** Row file layout: [sno, hi, en, ward, tehsil, zone, town (Hindi), 16 rates in register order], and for a ward that has no
 *  number (ward "0") its name in Hindi and in English. The names are the same as in the app (repo gdl-calc-mob-app, saathi/names). */
export function rowToEntry(r: (string | number)[], district: string): GuidelineEntry {
  const num = (i: number) => Number(r[i]) || 0;
  // A village is Rural on SAMPADA: tagged (1.2) / (1.3) it takes the 500 sq.m slabs, Planning Area or not
  // (Chhapdi, Semri Bazyaft, Bhopal; Hansai Mevada, Morena; 14-12-2026), otherwise the gramin ones.
  const zone = (
    /^(NON-)?PLANNING AREA$/.test(String(r[3] ?? "").trim().toUpperCase()) ? planningAreaZone(String(r[2] ?? ""), String(r[1] ?? "")) : String(r[5])
  ) as ZoneType;
  return {
    sno: num(0),
    hi: String(r[1] ?? ""),
    en: String(r[2] ?? ""),
    ward: String(r[3] ?? ""),
    teh: String(r[4] ?? ""),
    pr: num(7), pc: num(8), pi: num(9),
    brt: num(10), bbt: num(11), btt: num(12), ktt: num(13),
    shop: num(14), office: num(15), godown: num(16),
    multi_res: num(17), multi_com: num(18),
    agri_irr: num(19), agri_unirr: num(20),
    subcl_res: num(21), subcl_com: num(22),
    zone: ZONES.has(zone) ? zone : undefined,
    urban: zone !== "gramin" && /^\d+$/.test(String(r[3] ?? "")),
    town: String(r[6] ?? "") || undefined,
    district,
    wardName: String(r[23] ?? "") || undefined,
  };
}

const cache = new Map<string, GuidelineEntry[]>();

/** Reads a district's file (no cache): rows with no rate at all say nothing. */
function readRows(key: string): GuidelineEntry[] {
  const info = BY_KEY.get(key);
  const dir = dataDir();
  if (!info || !dir) return [];
  const file = join(dir, `${key}.json.gz`);
  if (!existsSync(file)) return [];
  const raw = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as (string | number)[][];
  return raw.map((r) => rowToEntry(r, info.en)).filter((e) => e.sno > 0 && (e.pr > 0 || e.agri_irr > 0 || e.agri_unirr > 0));
}

/** The district's rows (Gwalior: the office calculator's table). Empty when the file is missing. */
export function districtRows(key: string | null | undefined): GuidelineEntry[] {
  if (!key || key === "gwalior") return GUIDELINE_DATA;
  const hit = cache.get(key);
  if (hit) return hit;
  const rows = readRows(key);
  if (rows.length) cache.set(key, rows);
  return rows;
}

/** Every district's place names (Hindi + English, upper case) and wards, for the search across districts. */
let names: Map<string, { ward: string; text: string }[]> | null = null;
function nameIndex(): Map<string, { ward: string; text: string }[]> {
  if (names) return names;
  const m = new Map<string, { ward: string; text: string }[]>();
  for (const d of ALL_DISTRICTS) {
    const rows = cache.get(d.key) ?? (d.key === "gwalior" ? GUIDELINE_DATA : readRows(d.key));
    m.set(d.key, rows.map((e) => ({ ward: e.ward.trim(), text: `${e.hi} ${e.en}`.toUpperCase().replace(/\./g, "") })));
  }
  names = m;
  return m;
}

/**
 * In how many rows of each district every word of a locality appears (a quick
 * test on the names only; the chosen district is then searched in full, by sound
 * too). Most rows first, then by name.
 */
export function scanDistricts(words: string[], ward: string | null, exclude: string[] = []): { info: DistrictInfo; count: number }[] {
  const ws = words.map((w) => w.toUpperCase().replace(/\./g, "")).filter((w) => w.length >= 3);
  if (!ws.length) return [];
  const out: { info: DistrictInfo; count: number }[] = [];
  for (const [key, rows] of nameIndex()) {
    if (exclude.includes(key)) continue;
    let n = 0;
    for (const r of rows) {
      if (ward && (!/^\d+$/.test(r.ward) || String(Number(r.ward)) !== ward)) continue;
      if (ws.every((w) => r.text.includes(w))) n++;
    }
    if (n > 0) out.push({ info: BY_KEY.get(key)!, count: n });
  }
  return out.sort((a, b) => b.count - a.count || a.info.en.localeCompare(b.info.en));
}

// ---------- naming the district in a message ----------
/** Other spellings and the three new districts whose rows are still in the parent district's register. */
const ALIASES: Record<string, string[]> = {
  gwalior: ["gwalior", "gwaliar", "ग्वालियर", "ग्वालियार"],
  narmadapuram: ["hoshangabad", "होशंगाबाद", "narmadapuram", "नर्मदापुरम"],
  singroli: ["singrauli", "singroli", "सिंगरौली", "सिंगरोली"],
  khargone: ["khargone", "khargon", "खरगोन", "खरगौन"],
  rewa: ["mauganj", "मऊगंज"],
  satna: ["maihar", "मैहर"],
  chhindwara: ["pandhurna", "पांढुर्णा", "पांढुरना", "chindwara", "छिंदवाड़ा", "छिन्दवाड़ा"],
  ashoknagar: ["ashoknagar", "ashok nagar", "अशोकनगर", "अशोक नगर"],
  agarmalwa: ["agar malwa", "agarmalwa", "आगर मालवा", "आगर"],
  narsinghpur: ["narsinghpur", "narsingpur", "नरसिंहपुर", "नरसिंगपुर"],
  indore: ["indore", "indour", "इंदौर", "इन्दौर"],
  sehore: ["sehore", "सीहोर", "सिहोर"],
  barwani: ["barwani", "badwani", "बड़वानी", "बडवानी"],
  dindori: ["dindori", "डिंडोरी", "डिंडौरी"],
  tikamgarh: ["tikamgarh", "टीकमगढ़", "टीकमगढ"],
  rajgarh: ["rajgarh", "राजगढ़", "राजगढ"],
};

const norm = (s: string) =>
  normalizeHindiSpelling(s.toLowerCase())
    .replace(/[.,()\-–—/:;'"`!?।]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const NAMES: { key: string; name: string }[] = ALL_DISTRICTS.flatMap((d) =>
  [d.en, d.hi, ...(ALIASES[d.key] ?? [])].map((n) => ({ key: d.key, name: norm(n) })),
).sort((a, b) => b.name.length - a.name.length);

/**
 * The district a message names ("ganga vihar ward 60 gwalior", "सागर में मकान"),
 * with the name taken out of the text so it is not read as part of the locality.
 * A district written in front of a place word ("Datia Road", "इंदौर रोड") is a street, not the district.
 */
export function detectDistrict(text: string): { key: string; rest: string } | null {
  const t = ` ${norm(text)} `;
  for (const { key, name } of NAMES) {
    const re = new RegExp(`(^|\\s)${esc(name)}(?=\\s)`, "u");
    const m = re.exec(t);
    if (!m) continue;
    const after = t.slice(m.index + m[0].length).trim().split(" ")[0] ?? "";
    // "Datia Road", "सागर ताल", "Indore wala": a street or place named after the district.
    if (PLACE_AFTER.test(after)) continue;
    return { key, rest: withoutName(text, name) };
  }
  return null;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PLACE_AFTER =
  /^(road|rd|रोड|link|लिंक|marg|मार्ग|bypass|बायपास|chauraha|चौराहा|naka|नाका|gate|गेट|wala|वाला|wali|वाली|colony|कॉलोनी|कालोनी|nagar|नगर|vihar|विहार|taal|tal|ताल|tiraha|तिराहा|house|हाउस|bus|बस|stand|स्टैंड)$/;

/** The text without the district's name (and a "जिला" / "district" next to it), as the customer wrote it. */
function withoutName(text: string, name: string): string {
  const words = name.split(" ").map(esc).join("[\\s.\\-]+");
  const re = new RegExp(`(जिला|ज़िला|jila|zila|district|dist\\.?)?\\s*${words}\\s*(जिला|ज़िला|jila|zila|district|dist\\.?|m|me|mei|mein|mai|ma|में|मे)?(?=[\\s,.।!?]|$)`, "iu");
  const out = normalizeHindiSpelling(text).replace(re, " ");
  return out === normalizeHindiSpelling(text) ? text : out.replace(/\s+/g, " ").trim();
}

/** Districts in which a locality is found (by the caller's matcher), in the order of ALL_DISTRICTS. */
export function districtsWith(find: (rows: GuidelineEntry[]) => GuidelineEntry[], keys: string[] = ALL_DISTRICTS.map((d) => d.key)) {
  const out: { info: DistrictInfo; rows: GuidelineEntry[] }[] = [];
  for (const k of keys) {
    const rows = find(districtRows(k));
    if (rows.length) out.push({ info: BY_KEY.get(k)!, rows });
  }
  return out;
}
