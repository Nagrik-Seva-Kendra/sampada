/**
 * The WhatsApp guideline question ("Ganga vihar ward 60 ... 2770 sqft ka
 * guideline bata do"): what the customer's words say, the guideline rows they
 * may mean, the next question, and the answer. Pure (guideline-chat.spec.ts).
 *
 * The value always comes from the office calculator (guideline/calculator.ts:
 * plotValue + stampDuty) on the same guideline table (rows matched by Hindi
 * or English name, by sound) -- nothing is copied, so the bot and the office
 * tools agree. Nothing
 * is guessed: a missing locality / row / type / area / corner / boundary is asked, more
 * than one row is listed for the customer to choose.
 */
import { underValueWarning } from "./under-value.js";
import { soundKey, soundsIn } from "./name-sound.js";
import { officeFeeFor, type WaOfficeFees } from "@sampada/shared";
import {
  agriAreaToSqm,
  agriValue,
  type BreakdownLine,
  detectZoneType,
  divertedValue,
  buildingValue,
  COMMERCIAL_FLAT_FACTORS,
  type ConstructionKind,
  depr,
  flatValue,
  netRates,
  zoneThreshold,
  type GuidelineEntry,
  plotAreaToSqm,
  plotValue,
  stampDuty,
} from "./guideline/calculator.js";
import { rupees } from "./guideline/calculator.js";
import { GUIDELINE_YEAR } from "./guideline/gwalior-2026-27.data.js";
import { ALL_DISTRICTS, detectDistrict, districtByKey, districtRows, scanDistricts } from "./guideline/districts.js";
import { inr, normDigits } from "./intake-rules.js";
import { parseMoney } from "./wa-smart.js";

export type GuideType = "plotRes" | "plotCom" | "plotInd" | "house" | "shop" | "flat" | "agri";
export type GuideStep =
  | "NAME" | "DISTRICT" | "WARD" | "PICK" | "TYPE" | "AREA" | "CORNER" | "BOUNDARY"
  | "AGRI_AREA" | "DIVERTED" | "IRRIGATED" | "PARTIES"
  | "FLAT_USE" | "FLOOR" | "LIFT"
  | "BUILD_KIND" | "FLOORS" | "AGE"
  | "AMOUNT";
export type AgriUnit = "hect" | "acre" | "bigha_p" | "bigha_k" | "sqm";
export type AgriArea = { value: number; unit: AgriUnit };
/** Agricultural land: not diverted, or diverted for homes / shops (calculator isDiv + use). */
export type Diverted = "no" | "res" | "com" | "ind";

export interface GuideState {
  mode: "guide";
  step: GuideStep;
  amount: number | null;
  /** District key (guideline/districts.ts); none = Gwalior, the office's own district. */
  district?: string | null;
  /** The districts offered to tap (step DISTRICT), in the listed order. */
  districtOptions?: string[] | null;
  name?: string | null;
  ward?: string | null;
  options?: number[];
  sno?: number | null;
  type?: GuideType | null;
  area?: { value: number; unit: "sqft" | "sqm" } | null;
  corner?: boolean | null;
  /** Boundary wall / नींव भरा (calculator "foundation", +10%). */
  boundary?: boolean | null;
  /** Agricultural land (type agri): area, diversion, irrigation. */
  agriArea?: AgriArea | null;
  diverted?: Diverted | null;
  irrigated?: boolean | null;
  /** Separate-khata sellers / non-family buyers (calculator party multiplier). */
  parties?: { sellers: number; buyers: number } | null;
  /** Flat: commercial (office / shop in a complex), floor (0 = ground), lift. */
  flatCom?: boolean | null;
  floor?: number | null;
  lift?: boolean | null;
  /** House / shop building: construction kind, built-up area per floor (sqm, ground first), age in years. */
  buildKind?: ConstructionKind | null;
  floorAreas?: number[] | null;
  age?: number | null;
  /** Started from a registry-cost question: the deal amount is asked before the answer (like the calculator's amount box). */
  forCost?: boolean | null;
  /** The deal amount was asked (answered with an amount, or "नहीं" = registry on the guideline value). */
  amountAsked?: boolean | null;
  /** "2 बीघा" said without पक्का / कच्चा: the number, kept while that is asked. */
  bighaPending?: number | null;
  /** Road premium % the customer stated (calculator road input; else 0). */
  roadPct?: number | null;
}

export interface GuideFacts {
  district: string | null;
  name: string | null;
  ward: string | null;
  type: GuideType | null;
  area: { value: number; unit: "sqft" | "sqm" } | null;
  corner: boolean | null;
  boundary: boolean | null;
  agriArea: AgriArea | null;
  diverted: Diverted | null;
  irrigated: boolean | null;
  roadPct: number | null;
}

// ---------- reading the customer's words ----------
const WARD_RE = /(?:ward|वार्ड)\s*(?:no\.?|number|नं\.?|नंबर|क्र(?:मांक)?\.?)?\s*[-:#.]?\s*(\d{1,3})(?!\d)/i;
const SQFT = String.raw`sq\.?\s*f(?:ee|oo)?t|sq\.?\s*ft|sqft|square\s*f(?:ee|oo)t|वर्ग\s*फ़?ुट|वर्ग\s*फीट|फ़?ुट|फीट|feet|ft`;
const SQM = String.raw`sq\.?\s*m(?:tr|eter|etre|t)?s?|sqm|square\s*met(?:er|re)s?|वर्ग\s*मीटर|वर्गमीटर`;
const AREA_RE = new RegExp(String.raw`(\d+(?:\.\d+)?)\s*(${SQFT}|${SQM})(?![a-z])`, "i");
const DIMS_RE = /(\d+(?:\.\d+)?)\s*(?:x|×|\*|by|बाय)\s*(\d+(?:\.\d+)?)/i;
const AGRI_UNIT = /(\d+(?:\.\d+)?)\s*(हेक्टेयर|हेक्टर|hect|hectare|एकड़|एकड|acre|बीघा|bigha)/i;
/** "0.209 हेक्टेयर", "2 बीघा पक्का", "1.5 acre" (a bigha without पक्का / कच्चा is asked again). */
function readAgriArea(s: string): AgriArea | null {
  const m = new RegExp(String.raw`(\d+(?:\.\d+)?)\s*(हेक्टेयर|हेक्टर|hectares?|hect|ha(?![a-z])|एकड़|एकड|acres?|बीघा|bigha)`, "i").exec(s);
  if (!m) return null;
  const v = parseFloat(m[1]!);
  const u = m[2]!.toLowerCase();
  if (/हेक्ट|hect|^ha$/.test(u)) return { value: v, unit: "hect" };
  if (/एकड|acre/.test(u)) return { value: v, unit: "acre" };
  if (/कच्च|kach|kacch/i.test(s)) return { value: v, unit: "bigha_k" };
  if (/पक्क|pakk|paka/i.test(s)) return { value: v, unit: "bigha_p" };
  return null;
}
const DIVERT_WORD = String.raw`डायवर्सन|डायवर्जन|डायवर्टेड|डायवर्ट|व्यपवर्तन|व्यपवर्तित|diversion|diverted|divert|divarsan|diversan`;
const NOT_DIVERTED = new RegExp(String.raw`(${DIVERT_WORD})\s*(nahi|nahin|nhi|नहीं|नही|not|no)(?![a-z])|(बिना|bina|without|undiverted|non)[\s-]*(${DIVERT_WORD})|not\s+diverted|undiverted`, "i");
const DIVERTED_RE = new RegExp(DIVERT_WORD, "i");
const UNIRRIGATED = /असिंचित|asinchit|asichit|unirrigated|non[\s-]*irrigated|बारानी|barani|सूखी|sukhi/i;
const IRRIGATED = /सिंचित|sinchit|sichit|irrigated|सिंचाई वाली|sinchai wali/i;
const INDUSTRIAL = /औद्योगिक|audyogik|industrial|industry|फैक्ट्री|factory|उद्योग/i;
const ROAD_PCT = /(?:प्रीमियम|premium|सड़क|sadak|road)\s*(?:प्रीमियम|premium)?\s*[:\-]?\s*(\d{1,3})\s*(?:%|प्रतिशत|percent)/i;

const HOUSE = /makan|मकान|house|\bghar\b|घर|kothi|कोठी|bana\s*hua|बना\s*हुआ|construction|निर्माण|duplex|डुप्लेक्स/i;
const SHOP = /dukan|दुकान|\bshop|showroom|शोरूम|office|ऑफिस|godown|गोदाम/i;
const FLAT = /\bflat|फ्लैट|फ़्लैट|apartment|अपार्टमेंट/i;
const AGRI = /kheti|खेती|कृषि|krishi|agri|\bkhet\b|खेत|zameen|ज़मीन|जमीन/i;
const PLOT = /plot|प्लॉट|प्लाट|भूखंड|भूखण्ड|khali|खाली/i;
const COMMERCIAL = /vyavsayik|vyavasayik|व्यावसायिक|व्यवसायिक|commercial|कमर्शियल/i;
const CORNER = /corner|कॉर्नर|कोर्नर|कार्नर/i;
const BOUNDARY = String.raw`boundary|baundri|boundry|bondri|बाउंड्री|बाउन्ड्री|बॉउंड्री|बाउंड्रीवाल|चारदीवारी|char\s*diwari|नींव|नीव|neev|neenv|foundation`;
const BOUNDARY_RE = new RegExp(BOUNDARY, "i");
const NOT_BOUNDARY = new RegExp(String.raw`(${BOUNDARY})(\s*(wall|wal|वॉल|वाल|भरी|भरा|bhari|bhara))?\s*(nahi|nahin|nhi|नहीं|नही|not|no)(?![a-z])|(nahi|नहीं|not|non|no|bina|बिना)[\s-]*(${BOUNDARY})`, "i");
const NOT_CORNER = /(corner|कॉर्नर|कोर्नर|कार्नर)\s*(nahi|nahin|nhi|नहीं|नही|not|no)(?![a-z])|(nahi|नहीं|not|non|no)[\s-]*(corner|कॉर्नर|कोर्नर|कार्नर)/i;

/** Words that are never part of a locality name. */
const STOP = new Set(
  (
    "pe par hogi hoga ki ka ke k se m me mei mein main mai ma rate rates hisaab hisab guideline guide bata batao batado do dijiye " +
    "kya hai h the tha aur or and of in the registry ragistry plot makan dukan flat sqft sq ft feet ward no number colony area paas pass near samne piche gram gaon village mauja " +
    "पे पर होगी होगा की का के से में रेट हिसाब गाइडलाइन बता बताओ दो दीजिए क्या है और रजिस्ट्री प्लॉट मकान दुकान वार्ड नंबर पास सामने पीछे ग्राम गांव गाँव मौजा " +
    "वर्गफुट वर्ग फुट फीट क्षेत्र एरिया मुझे mujhe hame hume please plz pls ji जी " +
    "sqm sqmt sqyd mtr meter metre gaj yard bigha beegha hectare acre biswa वर्गमीटर मीटर गज बीघा हेक्टेयर एकड़ " +
    "kharch kharcha kharche kitna kitni kitne lagega lagegi lgega value price cost stamp duty fee fees chahiye chaiye " +
    "karni karna karwani karwana hai hain wala wali wale sale deed vikray patra lena leni bechna bechni kharidna " +
    "lakh lac hazar hajar rupaye rupay rs inr kahan kaha jagah location property sampatti zameen jameen ghar mera meri hamara hamari " +
    "खर्च खर्चा कितना कितनी लगेगा लगेगी स्टांप ड्यूटी फीस चाहिए करनी करना कराना है हैं वाला वाली विक्रय पत्र लेना बेचना खरीदना " +
    "लाख हज़ार हजार रुपये रुपए कहाँ कहां जगह संपत्ति जमीन ज़मीन घर मेरा मेरी हमारा हमारी " +
    "corner kornar boundary baundri bondri wall wal nahi nahin nhi not no non bina x " +
    "कॉर्नर कोर्नर कार्नर बाउंड्री बाउन्ड्री वॉल वाल नहीं नही बिना खाली"
  ).split(" "),
);
const PLACE_WORD = /^(ward|वार्ड|mohalla|मोहल्ला|vihar|विहार|nagar|नगर|colony|कॉलोनी|कालोनी|puram|पुरम|enclave|इन्क्लेव|एन्क्लेव|एनक्लेव|park|पार्क|city|सिटी|kunj|कुंज|dham|धाम|bagh|बाग|ganj|गंज|pura|पुरा|road|रोड|marg|मार्ग|gram|ग्राम|gaon|गांव|गाँव|vihar\d*)$/i;

const words = (s: string) => s.split(/[\s,;:!?।()"']+/).map((w) => w.replace(/^[.\-]+|[.\-]+$/g, "")).filter(Boolean);
const keep = (w: string) => !STOP.has(w.toLowerCase()) && !/\d/.test(w);

/** "Ganga vihar ward 60 ..." → "Ganga vihar": the words right before the ward, else around a place word. */
export function localityOf(text: string): string | null {
  const s = normDigits(text);
  const ward = WARD_RE.exec(s);
  const pick = (ws: string[]) => {
    const out: string[] = [];
    for (let i = ws.length - 1; i >= 0 && out.length < 5; i--) {
      if (!keep(ws[i]!)) {
        if (out.length) break;
        continue;
      }
      out.unshift(ws[i]!);
    }
    return out.length ? out.join(" ") : null;
  };
  if (ward) {
    const before = pick(words(s.slice(0, ward.index)));
    if (before) return before;
    // "ward 26 murar m 1000 sqft": the name written after the ward number.
    const after: string[] = [];
    for (const w of words(s.slice(ward.index + ward[0].length))) {
      if (!keep(w)) {
        if (after.length) break;
        continue;
      }
      if (after.length >= 5) break;
      after.push(w);
    }
    if (after.length) return after.join(" ");
  }
  const ws = words(s);
  const i = ws.findIndex((w) => PLACE_WORD.test(w));
  if (i >= 0) {
    const tail: string[] = [];
    for (const w of ws.slice(i + 1)) {
      if (!keep(w) || tail.length >= 2) break;
      tail.push(w);
    }
    const head = pick(ws.slice(0, i + 1));
    const all = [head, ...tail].filter(Boolean).join(" ");
    return all || null;
  }
  return null;
}

/** Everything the text says (null = not said). */
export function guideFacts(text: string): GuideFacts {
  const dist = detectDistrict(text);
  const s = normDigits(dist ? dist.rest : text).replace(/(\d),(?=\d)/g, "$1");
  const ward = WARD_RE.exec(s)?.[1] ?? null;
  let area: GuideFacts["area"] = null;
  const a = AREA_RE.exec(s);
  // A bare "feet / फुट" under 100 is a road width or a side, not an area.
  const bareFeet = a && /^(फ़?ुट|फीट|feet|ft)$/i.test(a[2]!.trim()) && parseFloat(a[1]!) < 100;
  if (a && !bareFeet) area = { value: parseFloat(a[1]!), unit: new RegExp(`^(${SQM})$`, "i").test(a[2]!.trim()) ? "sqm" : "sqft" };
  else {
    const d = DIMS_RE.exec(s);
    if (d && parseFloat(d[1]!) <= 1000 && parseFloat(d[2]!) <= 1000) area = { value: parseFloat(d[1]!) * parseFloat(d[2]!), unit: "sqft" };
  }
  let type: GuideType | null = null;
  if (HOUSE.test(s)) type = "house";
  else if (SHOP.test(s)) type = "shop";
  else if (FLAT.test(s)) type = "flat";
  else if (AGRI.test(s) || AGRI_UNIT.test(s)) type = "agri";
  else if (PLOT.test(s)) type = INDUSTRIAL.test(s) ? "plotInd" : COMMERCIAL.test(s) ? "plotCom" : "plotRes";
  const corner = NOT_CORNER.test(s) ? false : CORNER.test(s) ? true : null;
  const boundary = NOT_BOUNDARY.test(s) ? false : BOUNDARY_RE.test(s) ? true : null;
  let agriArea = readAgriArea(s);
  // Farm land measured in square feet / metres.
  if (!agriArea && type === "agri" && area) agriArea = { value: plotAreaToSqm(area.value, area.unit), unit: "sqm" };
  const diverted: Diverted | null = NOT_DIVERTED.test(s) ? "no" : DIVERTED_RE.test(s) ? (INDUSTRIAL.test(s) ? "ind" : COMMERCIAL.test(s) || SHOP.test(s) ? "com" : "res") : null;
  const irrigated = UNIRRIGATED.test(s) ? false : IRRIGATED.test(s) ? true : null;
  const road = ROAD_PCT.exec(s);
  const roadPct = road && Number(road[1]) <= 100 ? Number(road[1]) : null;
  let name = localityOf(s);
  // "Thatipur gwalior 1000 sqft plot", "morena urhana": no place word, but clearly a place -- the other words are its name.
  if (!name && (dist || ward || area || type || agriArea)) name = words(s).filter(keep).slice(0, 5).join(" ") || null;
  return { district: dist?.key ?? null, name, ward: ward ? String(Number(ward)) : null, type, area: type === "agri" ? null : area, corner, boundary, agriArea, diverted, irrigated, roadPct };
}

// ---------- rows ----------
const wardOf = (e: { ward: string }) => (/^\d+$/.test(e.ward.trim()) ? String(Number(e.ward.trim())) : null);

/**
 * Guideline rows for a locality: every word of the name must be in the row's
 * Hindi or English name -- as written, or by sound ("Scindia" = "SHINDIYA",
 * "सिटी सेंटर" = "CITY CENTER", "gangavihar" = "GANGA VIHAR"); only the ward's
 * rows if one is given. Never picks one itself.
 */
export function guideRows(name: string, ward: string | null, data: GuidelineEntry[] = districtRows(null)): GuidelineEntry[] {
  name = name.replace(/(^|\s)(d\.?\s?d\.?|डी\.?\s?डी\.?)\s*(nagar|नगर)/i, "$1दीनदयाल नगर");
  const all = words(normDigits(name).toUpperCase().replace(/\./g, ""));
  let tokens = all.filter((t) => t.length >= 3);
  // "gohad rampura": a tehsil / town named with the village narrows the rows to that town.
  let town: string | null = null;
  if (tokens.length >= 2) {
    const towns = [...new Set(data.map((e) => e.town).filter((t): t is string => !!t))];
    for (const t of tokens) {
      const k = soundKey(t);
      if (GENERIC.test(k)) continue;
      const hit = towns.find((tw) => words(tw).some((w) => soundKey(w) === k && !GENERIC.test(soundKey(w))));
      if (hit) {
        town = k;
        tokens = tokens.filter((x) => x !== t);
        break;
      }
    }
  }
  // Initials ("DD नगर", "AB रोड") are compared as whole words.
  const initials = all.filter((t) => t.length === 2 && /^[A-Z]+$/.test(t));
  // Only common words ("नगर", "colony") say nothing about the place: not found rather than hundreds of rows.
  if (![...tokens, ...initials].some((t) => !GENERIC.test(soundKey(t)))) return [];
  const rows = data.filter((e) => {
    if (ward && wardOf(e) !== ward) return false;
    if (town && !(e.town && words(e.town).some((w) => soundKey(w) === town))) return false;
    const hay = `${e.hi} ${e.en}`;
    const up = hay.toUpperCase().replace(/\./g, "");
    if (!initials.every((t) => new RegExp(`(^|[^A-Z])${t}([^A-Z]|$)`).test(up))) return false;
    return !tokens.length || tokens.every((t) => up.includes(t)) || soundsIn(tokens.join(" "), hay);
  });
  // The row named after the place first (its name starts with it, then the shorter names), then by number.
  const first = soundKey(tokens[0] ?? initials[0] ?? "");
  const leads = (e: GuidelineEntry) => (soundKey(words(e.en)[0] ?? "") === first || soundKey(words(e.hi)[0] ?? "") === first ? 0 : 1);
  // Rows that have the words as written come before rows found only by sound ("civil" ≠ "छेवला").
  const literal = (e: GuidelineEntry) => {
    const up = `${e.hi} ${e.en}`.toUpperCase().replace(/\./g, "");
    if (!tokens.length || tokens.every((t) => up.includes(t))) return 0;
    const keys = new Set(words(up).map(soundKey));
    return tokens.every((t) => keys.has(soundKey(t))) ? 0 : 1;
  };
  // Then the closest spelling ("urhana" → उरहाना / URHANA before अर्रोन / ARRON).
  const near = (e: GuidelineEntry) => {
    const ws = words(`${e.hi} ${e.en}`.toUpperCase().replace(/\./g, ""));
    return tokens.reduce((sum, t) => sum + Math.min(...ws.map((w) => editDistance(t, w))), 0);
  };
  const nearOf = new Map(rows.map((e) => [e.sno, near(e)]));
  return rows.sort((a, b) => literal(a) - literal(b) || nearOf.get(a.sno)! - nearOf.get(b.sno)! || leads(a) - leads(b) || a.en.length - b.en.length || a.sno - b.sno);
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 4) return Math.max(a.length, b.length);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/** Sound keys of words found in many place names: nagar, vihar, colony, road, puram ... */
const GENERIC = /^(ngr|vr|klny|kln|rd|mrg|prm|pr|nklv|ntklv|prk|sktr|vrd|grm|mhl|bst|bjr|mrkt|ck|mn|st|nv|ky|kj|gl|tk|s|k|ks|r|p|pk|dr)$/;

const rowLabel = (e: GuidelineEntry) => {
  const name = e.hi.length > 90 ? `${e.hi.slice(0, 90)}…` : e.hi;
  const where = [e.town, wardOf(e) ? `वार्ड ${wardOf(e)}` : null].filter(Boolean).join(", ");
  return `क्र. ${e.sno} — ${name}${where ? ` (${where})` : ""} — भूखण्ड ₹${inr(e.pr)}/वर्गमीटर`;
};

// ---------- questions ----------
export const GUIDE_ASK_NAME =
  "गाइडलाइन के लिए कॉलोनी / मोहल्ले / गाँव का नाम, वार्ड नंबर और ज़िला लिखें (जैसे: गंगा विहार वार्ड 60 ग्वालियर, या सिविल लाइन सागर)। मध्य प्रदेश के सभी 52 ज़िलों की गाइडलाइन उपलब्ध है।";
export const GUIDE_ASK_DISTRICT = "संपत्ति किस ज़िले में है? ज़िले का नाम लिखें (जैसे: सागर, भिंड, इंदौर)।";
/** The districts the place was found in, to tap; 0 = another district (typed). */
export function districtPickText(name: string, hits: { info: { hi: string }; count: number }[], more: number): string {
  return [
    `"${name}" ग्वालियर ज़िले में नहीं मिला, पर इन ज़िलों की गाइडलाइन में मिला। संपत्ति किस ज़िले में है? नंबर लिखें:`,
    ...hits.map((h, i) => `${i + 1}. ${h.info.hi} (${h.count} ${h.count === 1 ? "जगह" : "जगहें"})`),
    `0. कोई दूसरा ज़िला${more ? ` (${more} और ज़िलों में भी मिला)` : ""}`,
  ].join("\n");
}
/** Hindi district name of the conversation (none = Gwalior). */
export const districtHi = (key: string | null | undefined) => districtByKey(key ?? "gwalior")?.hi ?? "ग्वालियर";
/** The district a row belongs to, in Hindi (Gwalior's own rows carry none). */
const entryDistrictHi = (e: GuidelineEntry) => (e.district ? (ALL_DISTRICTS.find((d) => d.en === e.district)?.hi ?? e.district) : "ग्वालियर");
export const GUIDE_ASK_WARD = "इस नाम की कई पंक्तियाँ हैं। वार्ड नंबर लिखें (जैसे: वार्ड 60)।";
const DONT_KNOW = /pata\s*(nahi|nhi|nahin|na)|nahi\s*pata|पता\s*नहीं|नहीं\s*पता|मालूम\s*नहीं|malum\s*nahi|don'?t\s*know|^\s*(nahi|नहीं|no|na)\s*$/i;
/** The ward question, with the wards the name is in. */
function wardAskText(rows: GuidelineEntry[]): string {
  const wards = [...new Set(rows.map((e) => wardOf(e)).filter((w): w is string => !!w))].sort((a, b) => Number(a) - Number(b));
  const list = wards.length && wards.length <= 15 ? ` यह नाम इन वार्डों में है: ${wards.join(", ")}।` : "";
  return `इस नाम की कई पंक्तियाँ हैं।${list} वार्ड नंबर लिखें (जैसे: वार्ड ${wards[0] ?? 60}) — पता न हो तो "पता नहीं" लिखें।`;
}
export const GUIDE_ASK_TYPE =
  "संपत्ति किस प्रकार की है? नंबर लिखें:\n1. खाली प्लॉट (आवासीय)\n2. खाली प्लॉट (व्यावसायिक)\n3. मकान (निर्माण सहित)\n4. दुकान / ऑफिस / गोदाम (ज़मीन सहित भवन)\n5. फ़्लैट, या कॉम्प्लेक्स में दुकान / ऑफिस\n6. खेती की ज़मीन\n7. खाली प्लॉट (औद्योगिक)";
export const GUIDE_ASK_AREA = "प्लॉट का क्षेत्रफल लिखें (जैसे: 2770 वर्गफुट, 257 वर्गमीटर या 30x40 फुट)।";
export const GUIDE_ASK_CORNER = "क्या प्लॉट कॉर्नर (दो तरफ़ सड़क) का है? नंबर लिखें:\n1. हाँ\n2. नहीं";
export const GUIDE_ASK_BOUNDARY = "क्या प्लॉट पर बाउंड्री वॉल बनी है या नींव भरी है? नंबर लिखें:\n1. हाँ\n2. नहीं";
export const GUIDE_PDF_HINT = "सही गाइडलाइन के लिए उसी संपत्ति की पुरानी रजिस्ट्री की PDF या सभी पन्नों की फ़ोटो यहीं भेजें।";
export const GUIDE_ASK_AGRI_AREA = "ज़मीन का रकबा (क्षेत्रफल) लिखें — जैसे: 0.209 हेक्टेयर, 1.5 एकड़, 2 बीघा पक्का / कच्चा, या वर्गमीटर में।";
export const GUIDE_ASK_DIVERTED =
  "क्या ज़मीन का डायवर्सन हो चुका है? नंबर लिखें:\n1. नहीं — खेती की ज़मीन\n2. हाँ — आवासीय डायवर्सन\n3. हाँ — व्यावसायिक डायवर्सन\n4. हाँ — औद्योगिक डायवर्सन";
export const GUIDE_ASK_PARTIES =
  "ज़मीन बेचने वाले (अलग-अलग खाते वाले) और खरीदने वाले (परिवार से बाहर के) कितने हैं?\nजैसे: 2 विक्रेता 1 क्रेता। दोनों 1-1 हों तो 1 लिखें।";
export const GUIDE_ASK_FLAT_AREA = "फ़्लैट का क्षेत्रफल लिखें (जैसे: 1200 वर्गफुट या 110 वर्गमीटर)।";
export const GUIDE_ASK_FLAT_USE = "फ़्लैट किस काम का है? नंबर लिखें:\n1. रहने के लिए (आवासीय)\n2. ऑफिस / दुकान (व्यावसायिक)";
export const GUIDE_ASK_FLOOR = "फ़्लैट किस मंज़िल पर है? नंबर लिखें: 0 = भूतल (ग्राउंड), 1, 2, या 3 (तीसरी या ऊपर)।";
export const GUIDE_ASK_FLOOR_COM =
  "ऑफिस / दुकान किस मंज़िल पर है? लिखें: 0 = भूतल (ग्राउंड), M = मेज़ानाइन / लोअर-अपर ग्राउंड, 1, 2, या 3 (तीसरी या ऊपर)।";
export const GUIDE_ASK_HOUSE_PLOT = "जिस प्लॉट (ज़मीन) पर निर्माण है उसका क्षेत्रफल लिखें (जैसे: 1500 वर्गफुट, 140 वर्गमीटर या 30x50 फुट)।";
export const GUIDE_ASK_HOUSE_KIND = "निर्माण किस प्रकार का है? नंबर लिखें:\n1. RCC (पक्की छत)\n2. RBC\n3. टिनशेड\n4. कच्चा / कवेलू";
export const GUIDE_ASK_SHOP_KIND = "निर्माण किस काम का है? नंबर लिखें:\n1. दुकान\n2. ऑफिस\n3. गोदाम";
export const GUIDE_ASK_FLOORS =
  "हर मंज़िल पर कितना निर्माण है? भूतल से क्रम में लिखें — जैसे: 1000 वर्गफुट (सिर्फ़ भूतल) या 1000, 800 वर्गफुट (भूतल, पहली मंज़िल)।\nहर मंज़िल बराबर हो तो: 2 मंज़िल, हर मंज़िल 900 वर्गफुट।";
export const GUIDE_ASK_AGE = "निर्माण कितने साल पुराना है? साल लिखें (जैसे: 12) — नया हो तो 0।";
export const GUIDE_ASK_LIFT = "क्या बिल्डिंग में लिफ्ट है? नंबर लिखें:\n1. हाँ\n2. नहीं";
export const GUIDE_ASK_IRRIGATED = "ज़मीन सिंचित है या असिंचित? नंबर लिखें:\n1. सिंचित\n2. असिंचित";
export const GUIDE_DISCLAIMER = "⚠️ यह अनुमान है; अंतिम गणना संपदा पोर्टल पर होगी।";

export function pickText(rows: GuidelineEntry[]): string {
  const where = rows[0] ? `${entryDistrictHi(rows[0])} ज़िले की ` : "";
  const head = rows.length === 1 ? `${where}गाइडलाइन तालिका (2026-27) में यह पंक्ति मिली — सही है तो 1 लिखें:` : `${where}गाइडलाइन तालिका (2026-27) में ये पंक्तियाँ मिलीं — आपकी संपत्ति वाली का नंबर लिखें:`;
  return [head, ...rows.map((e, i) => `${i + 1}. ${rowLabel(e)}`), "0. इनमें से कोई नहीं", "(संपत्ति किसी और ज़िले में हो तो ज़िले का नाम लिखें।)"].join("\n");
}

export const notFoundText = (name: string, ward: string | null, district?: string | null) =>
  `${district === "all" ? "मध्य प्रदेश के किसी भी ज़िले" : `${districtHi(district)} ज़िले`} की गाइडलाइन तालिका में "${name}"${ward ? ` (वार्ड ${ward})` : ""} की पंक्ति नहीं मिली, इसलिए गाइडलाइन मूल्य अंदाज़े से नहीं बताया जा रहा। नाम की दूसरी स्पेलिंग या ज़िले का नाम लिखकर फिर पूछ सकते हैं। ${GUIDE_PDF_HINT}`;

const TYPE_LABEL: Record<GuideType, string> = { plotRes: "आवासीय प्लॉट", plotCom: "व्यावसायिक प्लॉट", plotInd: "औद्योगिक प्लॉट", house: "मकान", shop: "दुकान / ऑफिस", flat: "फ़्लैट", agri: "खेती की ज़मीन" };
export const unsupportedTypeText = (t: GuideType) =>
  `${TYPE_LABEL[t]} का गाइडलाइन मूल्य मंज़िल / निर्माण / सिंचाई जैसी बातों पर निर्भर है, इसलिए बॉट इसका अनुमान नहीं लगाता। ${GUIDE_PDF_HINT}`;

// ---------- answers to a question ----------
const bare = (s: string) => normDigits(s).trim().replace(/[.)।]$/, "");
export function readType(text: string): GuideType | null {
  const n = bare(text);
  const byNo: Record<string, GuideType> = { "1": "plotRes", "2": "plotCom", "3": "house", "4": "shop", "5": "flat", "6": "agri", "7": "plotInd" };
  return byNo[n] ?? guideFacts(text).type;
}
const yesNo = (text: string): boolean | null => {
  const n = bare(text).toLowerCase();
  if (/^(1|haan|han|ha|hn|yes|y|हाँ|हां|हा|जी हाँ)$/.test(n)) return true;
  if (/^(2|nahi|nahin|nhi|na|no|n|नहीं|नही|ना)$/.test(n)) return false;
  return null;
};
export const readCorner = (text: string): boolean | null => yesNo(text) ?? guideFacts(text).corner;
export const readBoundary = (text: string): boolean | null => yesNo(text) ?? guideFacts(text).boundary;
export function readDiverted(text: string): Diverted | null {
  const n = bare(text).toLowerCase();
  if (/^(1|nahi|nahin|nhi|no|नहीं|नही)$/.test(n)) return "no";
  if (n === "2") return "res";
  if (n === "3") return "com";
  if (n === "4") return "ind";
  return guideFacts(text).diverted;
}
/** "1" (both one), "2 1", "2 विक्रेता 3 क्रेता", "sellers 2 buyers 1". */
export function readParties(text: string): { sellers: number; buyers: number } | null {
  const t = normDigits(text).toLowerCase();
  const sell = /(\d{1,2})\s*(?:विक्रेता|vikreta|seller|sellers|बेचने)|(?:विक्रेता|vikreta|sellers?|बेचने वाले)\s*[:\-]?\s*(\d{1,2})/i.exec(t);
  const buy = /(\d{1,2})\s*(?:क्रेता|kreta|buyer|buyers|खरीदने)|(?:क्रेता|kreta|buyers?|खरीदने वाले)\s*[:\-]?\s*(\d{1,2})/i.exec(t);
  if (sell || buy) {
    const n = (m: RegExpExecArray | null) => (m ? Number(m[1] ?? m[2]) : 1);
    return { sellers: Math.max(1, n(sell)), buyers: Math.max(1, n(buy)) };
  }
  const nums = t.match(/\d{1,2}/g)?.map(Number) ?? [];
  if (nums.length === 1 && /^\s*\d{1,2}\s*[.।]?\s*$/.test(t)) return { sellers: Math.max(1, nums[0]!), buyers: Math.max(1, nums[0]!) };
  if (nums.length === 2) return { sellers: Math.max(1, nums[0]!), buyers: Math.max(1, nums[1]!) };
  return null;
}
export function readFlatUse(text: string): boolean | null {
  const n = bare(text);
  if (n === "1") return false;
  if (n === "2") return true;
  if (COMMERCIAL.test(text) || SHOP.test(text)) return true;
  if (/आवासीय|awasiy|aawasiy|residential|रहने|rehne|rahne/i.test(text)) return false;
  return null;
}
/** Floor: 0 = ground; -1 = mezzanine / lower-upper ground (commercial flats only). */
export function readFloor(text: string): number | null {
  const n = bare(text).toLowerCase();
  if (/^m$/.test(n) || /मेज़ानाइन|मेजानाइन|mezz|lower\s*ground|upper\s*ground|लोअर|अपर\s*ग्राउंड/i.test(text)) return -1;
  if (/^(0|g|ground|भूतल|ग्राउंड|ground floor)$/.test(n) || /भूतल|ग्राउंड|ground/i.test(text)) return 0;
  const m = /^(\d{1,2})(?:st|nd|rd|th)?(?:\s*(?:floor|मंज़िल|मंजिल|manzil|manjil|वीं|वी|री|ी))?$/.exec(n) ?? /(\d{1,2})\s*(?:st|nd|rd|th)?\s*(?:floor|मंज़िल|मंजिल|manzil|manjil)/i.exec(text);
  return m ? Math.min(3, Number(m[1])) : null;
}
const KIND_WORDS: [RegExp, ConstructionKind][] = [
  [/rcc|आरसीसी|आर\.?सी\.?सी|पक्की\s*छत|pakki\s*chhat|lintel|लिंटर|लेंटर/i, "rcc"],
  [/rbc|आरबीसी|आर\.?बी\.?सी/i, "rbc"],
  [/टिन|tin|shed|शेड/i, "tin"],
  [/कच्च|kachch|kacch|kacha|कवेलू|kavelu|खपरैल/i, "kac"],
  [/गोदाम|godown|godam|warehouse/i, "godown"],
  [/ऑफिस|ऑफ़िस|office/i, "office"],
  [/दुकान|dukan|shop|शोरूम|showroom/i, "shop"],
];
/** House: 1 RCC, 2 RBC, 3 tin shed, 4 kachcha; shop: 1 shop, 2 office, 3 godown; or the words. */
export function readBuildKind(text: string, shop: boolean): ConstructionKind | null {
  const n = bare(text);
  const byNo: Record<string, ConstructionKind> = shop ? { "1": "shop", "2": "office", "3": "godown" } : { "1": "rcc", "2": "rbc", "3": "tin", "4": "kac" };
  if (byNo[n]) return byNo[n]!;
  const allowed: ConstructionKind[] = shop ? ["shop", "office", "godown"] : ["rcc", "rbc", "tin", "kac"];
  return KIND_WORDS.find(([re, k]) => allowed.includes(k) && re.test(text))?.[1] ?? null;
}
/**
 * Built-up area per floor in sqm, ground first: "1000, 800 sqft", "1000 वर्गफुट",
 * "2 मंज़िल, हर मंज़िल 900 वर्गफुट". Without a unit the plot's unit is meant.
 */
export function readFloors(text: string, defaultUnit: "sqft" | "sqm"): number[] | null {
  const s = normDigits(text).replace(/(\d),(?=\d{2,3}\b)/g, "$1");
  const unit: "sqft" | "sqm" = new RegExp(SQM, "i").test(s) ? "sqm" : new RegExp(SQFT, "i").test(s) ? "sqft" : defaultUnit;
  const toSqm = (v: number) => plotAreaToSqm(v, unit);
  const count = /(\d{1,2})\s*(?:मंज़िल|मंजिल|मंज़िला|मंजिला|manzil|manjil|floors?|storey|storeys)/i.exec(s);
  const each = /(हर|प्रत्येक|सब|sab|har|each|per|every)/i.test(s);
  const nums = (t: string) => (t.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (count && each) {
    const rest = nums(s.replace(count[0], " ")).filter((v) => v >= 20);
    const n = Number(count[1]);
    if (rest.length === 1 && n >= 1 && n <= 10) return Array.from({ length: n }, () => toSqm(rest[0]!));
  }
  // "1st floor 800" / "पहली मंज़िल": ordinals are not areas.
  const areas = nums(s.replace(/\d+\s*(?:st|nd|rd|th)\b/gi, " ").replace(/\d{1,2}\s*(?:वीं|वी|री|ी)?\s*(?:मंज़िल|मंजिल|manzil|manjil|floor)/gi, " ")).filter((v) => v >= 20);
  if (!areas.length || areas.length > 10) return null;
  return areas.map(toSqm);
}
export function readAge(text: string): number | null {
  if (/^(नया|naya|new|नई|nayi)\b/i.test(text.trim()) || /नया|naya|new construction/i.test(text)) return 0;
  const m = /(\d{1,3})/.exec(normDigits(text));
  return m && Number(m[1]) <= 150 ? Number(m[1]) : null;
}
export function readIrrigated(text: string): boolean | null {
  const n = bare(text);
  if (n === "1") return true;
  if (n === "2") return false;
  return guideFacts(text).irrigated;
}
export function readPick(text: string, n: number): number | "none" | null {
  const s = bare(text).toLowerCase();
  if (/^(0|koi nahi|koi nahin|none|कोई नहीं)$/.test(s)) return "none";
  const k = /^\d{1,2}$/.test(s) ? Number(s) : NaN;
  if (k >= 1 && k <= n) return k - 1;
  if (n === 1 && /^(haan|han|ha|yes|हाँ|हां|sahi|सही|ok|okay)$/.test(s)) return 0;
  return null;
}

// ---------- the answer ----------
/**
 * Guideline value of a plot by the office calculator (plotValue: road premium
 * 0; corner +10% and boundary wall / नींव भरा +10%, both +20%) and the duties by its stampDuty() with
 * the registry amount as the consideration; the office fee slab is on the
 * higher of amount and guideline value.
 */
export function guideAnswer(
  input: {
    entry: GuidelineEntry;
    type: "plotRes" | "plotCom" | "plotInd";
    area: { value: number; unit: "sqft" | "sqm" };
    corner: boolean;
    boundary: boolean;
    amount: number | null;
    roadPct?: number | null;
  },
  fees: WaOfficeFees,
): { text: string; value: number; stamp: ReturnType<typeof stampDuty> } {
  const { entry, area, corner, boundary, amount } = input;
  const use = input.type === "plotCom" ? "com" : input.type === "plotInd" ? "ind" : "res";
  const roadPct = input.roadPct ?? 0;
  const sqm = plotAreaToSqm(area.value, area.unit);
  const r = plotValue({ entry, areaSqm: sqm, use, corner, foundation: boundary, roadPct });
  const value = rupees(r.value);
  const st = stampDuty(r.value, entry, amount ?? 0);
  const base = Math.max(amount ?? 0, value);
  const pct = (x: number) => `${+(x * 100).toFixed(1)}%`;
  const lines = [
    `📋 गाइडलाइन से रजिस्ट्री खर्च का अनुमान (${entryDistrictHi(entry)} · ${GUIDELINE_YEAR})`,
    `पंक्ति: ${rowLabel(entry).replace(/ — भूखण्ड.*$/, "")}`,
    `दर: ₹${inr(r.baseRate)} प्रति वर्गमीटर (${use === "com" ? "व्यावसायिक" : use === "ind" ? "औद्योगिक" : "आवासीय"} भूखण्ड)${roadPct ? ` + सड़क प्रीमियम ${roadPct}%` : ""}${corner ? " + कॉर्नर 10%" : ""}${boundary ? " + बाउंड्री वॉल/नींव 10%" : ""}${corner || boundary || roadPct ? ` = ₹${inr(Math.round(r.rate))}` : ""}`,
    `क्षेत्रफल: ${area.value} ${area.unit === "sqft" ? "वर्गफुट" : "वर्गमीटर"}${area.unit === "sqft" ? ` = ${+sqm.toFixed(2)} वर्गमीटर` : ""}`,
    `गाइडलाइन मूल्य: ₹${inr(value)}`,
  ];
  if (amount) {
    lines.push(`रजिस्ट्री राशि: ₹${inr(amount)}${amount > value ? ` (गाइडलाइन से ₹${inr(amount - value)} ज़्यादा)` : amount < value ? " (गाइडलाइन से कम — शुल्क गाइडलाइन पर)" : ""}`);
  }
  lines.push(
    `स्टाम्प शुल्क: ₹${inr(st.male.stampDuty)} (${st.isNigam ? "नगर निगम क्षेत्र" : "अन्य क्षेत्र"} — गाइडलाइन पर ${pct(st.sdPct)}${st.excessAmt > 0 ? ` + ऊपर की राशि ₹${inr(Math.round(st.excessAmt))} पर ${st.isNigam ? "5.1%" : "2.1%"} = ₹${inr(st.excessDuty)}` : ""})`,
    `पंजीयन शुल्क: पुरुष / संयुक्त क्रेता 3% = ₹${inr(st.male.registration)}, केवल महिला क्रेता 1% = ₹${inr(st.female.registration)}`,
  );
  const fee = officeFeeFor("registry", base, fees);
  lines.push(fee == null ? "कार्यालय शुल्क: कार्यालय बताएगा" : `कार्यालय शुल्क: ₹${inr(fee)} (लेखन शुल्क सहित, ₹${inr(base)} पर — जो ज़्यादा हो)`);
  const warn = underValueWarning(amount, value);
  if (warn) lines.push("", warn);
  lines.push(
    "",
    `मान्यता: सड़क प्रीमियम ${roadPct}%${corner ? "" : "; कॉर्नर नहीं"}${boundary ? "" : "; बाउंड्री वॉल / नींव नहीं"}।`,
    GUIDE_DISCLAIMER,
    'नया ड्राफ्ट बनवाना हो तो "1" लिखें।',
  );
  return { text: lines.join("\n"), value, stamp: st };
}

const UNIT_HI: Record<AgriUnit, string> = { hect: "हेक्टेयर", acre: "एकड़", bigha_p: "बीघा (पक्का)", bigha_k: "बीघा (कच्चा)", sqm: "वर्गमीटर" };

/** Stamp, registration and office-fee lines on a guideline value (same as for a plot). */
function dutyLines(entry: GuidelineEntry, valueRaw: number, amount: number | null, fees: WaOfficeFees): { lines: string[]; stamp: ReturnType<typeof stampDuty> } {
  const value = rupees(valueRaw);
  const st = stampDuty(valueRaw, entry, amount ?? 0);
  const base = Math.max(amount ?? 0, value);
  const pct = (x: number) => `${+(x * 100).toFixed(1)}%`;
  const lines: string[] = [];
  if (amount) {
    lines.push(`रजिस्ट्री राशि: ₹${inr(amount)}${amount > value ? ` (गाइडलाइन से ₹${inr(amount - value)} ज़्यादा)` : amount < value ? " (गाइडलाइन से कम — शुल्क गाइडलाइन पर)" : ""}`);
  }
  lines.push(
    `स्टाम्प शुल्क: ₹${inr(st.male.stampDuty)} (${st.isNigam ? "नगर निगम क्षेत्र" : "अन्य क्षेत्र"} — गाइडलाइन पर ${pct(st.sdPct)}${st.excessAmt > 0 ? ` + ऊपर की राशि ₹${inr(Math.round(st.excessAmt))} पर ${st.isNigam ? "5.1%" : "2.1%"} = ₹${inr(st.excessDuty)}` : ""})`,
    `पंजीयन शुल्क: पुरुष / संयुक्त क्रेता 3% = ₹${inr(st.male.registration)}, केवल महिला क्रेता 1% = ₹${inr(st.female.registration)}`,
  );
  const fee = officeFeeFor("registry", base, fees);
  lines.push(fee == null ? "कार्यालय शुल्क: कार्यालय बताएगा" : `कार्यालय शुल्क: ₹${inr(fee)} (लेखन शुल्क सहित, ₹${inr(base)} पर — जो ज़्यादा हो)`);
  const warn = underValueWarning(amount, value);
  if (warn) lines.push("", warn);
  return { lines, stamp: st };
}

const breakdownLine = (l: BreakdownLine): string => {
  if (l.kind === "plot") return `• ${+l.sqm.toFixed(2)} वर्गमीटर × ₹${inr(Math.round(l.rate))} (भूखण्ड दर${l.pct != null && l.pct < 1 ? ` का ${l.pct * 100}%` : ""}) = ₹${inr(Math.round(l.value))}`;
  const what = l.kind === "agri15" ? "कृषि दर का 1.5 गुना" : "कृषि दर";
  return `• ${+(l.hect ?? 0).toFixed(4)} हेक्टेयर × ₹${inr(Math.round(l.rate))} प्रति हेक्टेयर (${what}) = ₹${inr(Math.round(l.value))}`;
};

/**
 * Agricultural land by the office calculator: agriValue (not diverted: the
 * first part at the plot rate in slabs by zone, the rest per hectare,
 * irrigated / unirrigated) or divertedValue (diverted: plot rate in slabs,
 * the rest at 1.5× the irrigated rate). One seller and one buyer, road premium 0.
 */
export function agriAnswer(
  input: {
    entry: GuidelineEntry;
    area: AgriArea;
    diverted: Diverted;
    irrigated: boolean;
    amount: number | null;
    parties?: { sellers: number; buyers: number } | null;
    roadPct?: number | null;
  },
  fees: WaOfficeFees,
): { text: string; value: number } | null {
  const { entry, area, diverted, irrigated, amount } = input;
  const zone = detectZoneType(entry);
  if (!zone) return null;
  const sellers = input.parties?.sellers ?? 1;
  const buyers = input.parties?.buyers ?? 1;
  const roadPct = input.roadPct ?? 0;
  const sqm = area.unit === "sqm" ? area.value : agriAreaToSqm(area.value, area.unit);
  const r =
    diverted === "no"
      ? agriValue({ entry, areaSqm: sqm, irrigated, zone, roadPct, sellers, buyers })
      : divertedValue({ entry, areaSqm: sqm, use: diverted, zone, roadPct, sellers, buyers });
  const value = rupees(r.total);
  const d = dutyLines(entry, r.total, amount, fees);
  const sameRate = (entry.agri_irr || 0) === (entry.agri_unirr || 0);
  const kind =
    diverted === "no"
      ? `खेती की ज़मीन (${sameRate ? "इस पंक्ति में सिंचित / असिंचित की दर एक ही है" : irrigated ? "सिंचित" : "असिंचित"})`
      : `डायवर्टेड ज़मीन (${diverted === "com" ? "व्यावसायिक" : diverted === "ind" ? "औद्योगिक" : "आवासीय"})`;
  const lines = [
    `📋 गाइडलाइन से रजिस्ट्री खर्च का अनुमान (${entryDistrictHi(entry)} · ${GUIDELINE_YEAR})`,
    `पंक्ति: ${rowLabel(entry).replace(/ — भूखण्ड.*$/, "")}`,
    `प्रकार: ${kind}`,
    `रकबा: ${area.value} ${UNIT_HI[area.unit]}${area.unit === "sqm" ? "" : ` = ${+sqm.toFixed(2)} वर्गमीटर`}`,
    "गणना:",
    ...r.lines.map(breakdownLine),
    `गाइडलाइन मूल्य: ₹${inr(value)}`,
    ...d.lines,
    "",
    `मान्यता: विक्रेता ${sellers} और क्रेता ${buyers}${input.parties ? "" : " (अलग-अलग खाते वाले ज़्यादा विक्रेता / परिवार से बाहर के ज़्यादा क्रेता हों तो गणना बदलेगी)"}; सड़क प्रीमियम ${roadPct}%।`,
    GUIDE_DISCLAIMER,
    'नया ड्राफ्ट बनवाना हो तो "1" लिखें।',
  ];
  return { text: lines.join("\n"), value };
}

/** Agricultural land: area, diversion, irrigation (only when the row's two rates differ), then the answer. */
function agriNext(g: GuideState, fees: WaOfficeFees, data: GuidelineEntry[]): GuideTurn {
  const entry = data.find((e) => e.sno === g.sno)!;
  if (!g.agriArea) return { state: { ...g, step: "AGRI_AREA" }, replies: [GUIDE_ASK_AGRI_AREA] };
  if (!g.diverted) return { state: { ...g, step: "DIVERTED" }, replies: [GUIDE_ASK_DIVERTED] };
  const sameRate = (entry.agri_irr || 0) === (entry.agri_unirr || 0);
  if (g.diverted === "no" && g.irrigated == null && !sameRate) return { state: { ...g, step: "IRRIGATED" }, replies: [GUIDE_ASK_IRRIGATED] };
  // Sellers / buyers change the plot-rate part only when the land is bigger than it.
  const zone = detectZoneType(entry);
  const sqm = g.agriArea.unit === "sqm" ? g.agriArea.value : agriAreaToSqm(g.agriArea.value, g.agriArea.unit);
  if (!g.parties && zone && zoneThreshold(zone) > 0 && sqm > zoneThreshold(zone)) return { state: { ...g, step: "PARTIES" }, replies: [GUIDE_ASK_PARTIES] };
  const ask = askAmount(g);
  if (ask) return ask;
  const a = agriAnswer({ entry, area: g.agriArea, diverted: g.diverted, irrigated: g.irrigated ?? true, amount: g.amount, parties: g.parties, roadPct: g.roadPct }, fees);
  if (!a) return { state: null, replies: [`इस पंक्ति का क्षेत्र (नगर निगम / ग्रामीण) तालिका से तय नहीं हो पाया, इसलिए अनुमान नहीं दिया जा रहा। ${GUIDE_PDF_HINT}`], outcome: "unsupported-type" };
  return { state: null, replies: [a.text], outcome: "answered" };
}

/**
 * A flat by flatValue: residential at the multi-storey rate, less 5 / 10 / 15% on the
 * 1st / 2nd / 3rd+ floor without a lift; where the row has no flat rate, the RCC building
 * rate × 80 / 75 / 70 / 65% (उपबंध 2.1(4)); commercial (office / shop in a complex) at the
 * commercial multi-storey rate on the ground floor.
 */
export function flatAnswer(
  input: { entry: GuidelineEntry; area: { value: number; unit: "sqft" | "sqm" }; commercial: boolean; floor: number; lift: boolean; amount: number | null },
  fees: WaOfficeFees,
): { text: string; value: number } | null {
  const { entry, area, commercial, floor, lift, amount } = input;
  const sqm = plotAreaToSqm(area.value, area.unit);
  const comFactor =
    floor === -1 ? COMMERCIAL_FLAT_FACTORS.mezzanine : floor === 0 ? COMMERCIAL_FLAT_FACTORS.ground : floor === 1 ? COMMERCIAL_FLAT_FACTORS.first : floor === 2 ? COMMERCIAL_FLAT_FACTORS.second : COMMERCIAL_FLAT_FACTORS.thirdUp;
  const r = flatValue({ entry, areaSqm: sqm, commercial, floorIdx: Math.max(0, floor), lift, commercialFloorFactor: commercial ? comFactor : undefined });
  if (!r.baseRate) return null;
  const value = rupees(r.value);
  const d = dutyLines(entry, r.value, amount, fees);
  const floorHi = floor === -1 ? "मेज़ानाइन / लोअर-अपर ग्राउंड" : floor === 0 ? "भूतल" : floor >= 3 ? "तीसरी या ऊपर की मंज़िल" : `${floor} मंज़िल`;
  const lines = [
    `📋 गाइडलाइन से रजिस्ट्री खर्च का अनुमान (${entryDistrictHi(entry)} · ${GUIDELINE_YEAR})`,
    `पंक्ति: ${rowLabel(entry).replace(/ — भूखण्ड.*$/, "")}`,
    `प्रकार: फ़्लैट (${commercial ? "व्यावसायिक" : "आवासीय"}), ${floorHi}${commercial ? "" : lift ? ", लिफ्ट है" : ", लिफ्ट नहीं"}`,
    `दर: ₹${inr(r.baseRate)} प्रति वर्गमीटर${!commercial && !(entry.multi_res > 0) ? " (फ़्लैट की अलग दर नहीं, RCC भवन दर)" : ""}${r.floorFactor !== 1 ? ` × ${r.floorFactor} (${!commercial && !(entry.multi_res > 0) ? "उपबंध 2.1(4)" : "मंज़िल"}) = ₹${inr(Math.round(r.rate))}` : ""}`,
    `क्षेत्रफल: ${area.value} ${area.unit === "sqft" ? "वर्गफुट" : "वर्गमीटर"}${area.unit === "sqft" ? ` = ${+sqm.toFixed(2)} वर्गमीटर` : ""}`,
    `गाइडलाइन मूल्य: ₹${inr(value)}`,
    ...d.lines,
    "",
    GUIDE_DISCLAIMER,
    'नया ड्राफ्ट बनवाना हो तो "1" लिखें।',
  ];
  return { text: lines.join("\n"), value };
}

const KIND_HI: Record<ConstructionKind, string> = { rcc: "RCC", rbc: "RBC", tin: "टिनशेड", kac: "कच्चा / कवेलू", shop: "दुकान", office: "ऑफिस", godown: "गोदाम" };
const FLOOR_HI = (i: number) => (i === 0 ? "भूतल" : i === 1 ? "पहली मंज़िल" : i === 2 ? "दूसरी मंज़िल" : i === 3 ? "तीसरी मंज़िल" : `${i}वीं मंज़िल`);

/**
 * A house / shop building by the office calculator's buildingValue ("bldg"):
 * the plot at the residential (shop: commercial) plot rate, corner +10%, plus
 * each floor's construction at the row's net building rate × floor factor ×
 * (1 − depreciation by age). The whole building is taken as one kind.
 */
export function buildingAnswer(
  input: { entry: GuidelineEntry; shop: boolean; plot: { value: number; unit: "sqft" | "sqm" }; corner: boolean; kind: ConstructionKind; floorAreas: number[]; age: number; amount: number | null; roadPct?: number | null },
  fees: WaOfficeFees,
): { text: string; value: number } | null {
  const { entry, shop, plot, corner, kind, floorAreas, age, amount } = input;
  const roadPct = input.roadPct ?? 0;
  if (!netRates(entry)[kind]) return null;
  const plotSqm = plotAreaToSqm(plot.value, plot.unit);
  const r = buildingValue({ entry, plotSqm, corner, roadPct, rescom: shop, floors: floorAreas.map((a) => ({ age, parts: { [kind]: a } })) });
  const value = rupees(r.total);
  const d = dutyLines(entry, r.total, amount, fees);
  const dp = depr(age);
  const lines = [
    `📋 गाइडलाइन से रजिस्ट्री खर्च का अनुमान (${entryDistrictHi(entry)} · ${GUIDELINE_YEAR})`,
    `पंक्ति: ${rowLabel(entry).replace(/ — भूखण्ड.*$/, "")}`,
    `प्रकार: ${shop ? "व्यावसायिक भवन" : "मकान / डुप्लेक्स"} — ${KIND_HI[kind]}, ${age} साल पुराना${dp ? ` (अवक्षयण ${dp}%)` : ""}`,
    "गणना:",
    `• भूखण्ड: ${plot.value} ${plot.unit === "sqft" ? `वर्गफुट (${+plotSqm.toFixed(2)} वर्गमीटर)` : "वर्गमीटर"} × ₹${inr(Math.round(r.plotRate))} (${shop ? "व्यावसायिक" : "आवासीय"} भूखण्ड दर${roadPct ? ` + सड़क प्रीमियम ${roadPct}%` : ""}${corner ? " + कॉर्नर 10%" : ""}) = ₹${inr(Math.round(r.plotValue))}`,
    ...r.floors.map((f) => {
      const p = f.parts[0]!;
      return `• ${FLOOR_HI(f.idx)}: ${+p.area.toFixed(2)} वर्गमीटर × ₹${inr(Math.round(p.rate))} (निर्माण दर × ${Math.round(p.ff * 100)}%${dp ? ` − ${dp}%` : ""}) = ₹${inr(Math.round(p.value))}`;
    }),
    `गाइडलाइन मूल्य: ₹${inr(value)}`,
    ...d.lines,
    "",
    "मान्यता: पूरा निर्माण एक ही प्रकार का और सब मंज़िलें एक ही उम्र की मानी हैं (अलग-अलग हों तो स्टाफ सही गणना बताएगा)।",
    GUIDE_DISCLAIMER,
    'नया ड्राफ्ट बनवाना हो तो "1" लिखें।',
  ];
  return { text: lines.join("\n"), value };
}

/** House / shop: plot area, corner, construction kind, floors, age. */
function buildingNext(g: GuideState, fees: WaOfficeFees, data: GuidelineEntry[]): GuideTurn {
  const entry = data.find((e) => e.sno === g.sno)!;
  const shop = g.type === "shop";
  if (!g.area) return { state: { ...g, step: "AREA" }, replies: [GUIDE_ASK_HOUSE_PLOT] };
  if (g.corner == null) return { state: { ...g, step: "CORNER" }, replies: [GUIDE_ASK_CORNER] };
  if (!g.buildKind) return { state: { ...g, step: "BUILD_KIND" }, replies: [shop ? GUIDE_ASK_SHOP_KIND : GUIDE_ASK_HOUSE_KIND] };
  if (!g.floorAreas?.length) return { state: { ...g, step: "FLOORS" }, replies: [GUIDE_ASK_FLOORS] };
  if (g.age == null) return { state: { ...g, step: "AGE" }, replies: [GUIDE_ASK_AGE] };
  const ask = askAmount(g);
  if (ask) return ask;
  const a = buildingAnswer({ entry, shop, plot: g.area, corner: g.corner, kind: g.buildKind, floorAreas: g.floorAreas, age: g.age, amount: g.amount, roadPct: g.roadPct }, fees);
  if (!a) return { state: null, replies: [`इस पंक्ति में ${KIND_HI[g.buildKind]} निर्माण की दर नहीं है, इसलिए अनुमान नहीं दिया जा रहा। ${GUIDE_PDF_HINT}`], outcome: "not-found" };
  return { state: null, replies: [a.text], outcome: "answered" };
}

/** Flat: area, residential / commercial, floor, lift (residential above the ground floor). */
function flatNext(g: GuideState, fees: WaOfficeFees, data: GuidelineEntry[]): GuideTurn {
  const entry = data.find((e) => e.sno === g.sno)!;
  if (!g.area) return { state: { ...g, step: "AREA" }, replies: [GUIDE_ASK_FLAT_AREA] };
  if (g.flatCom == null) return { state: { ...g, step: "FLAT_USE" }, replies: [GUIDE_ASK_FLAT_USE] };
  if (g.floor == null || (g.floor === -1 && !g.flatCom)) return { state: { ...g, step: "FLOOR", floor: null }, replies: [g.flatCom ? GUIDE_ASK_FLOOR_COM : GUIDE_ASK_FLOOR] };
  if (!g.flatCom && g.floor > 0 && g.lift == null) return { state: { ...g, step: "LIFT" }, replies: [GUIDE_ASK_LIFT] };
  const ask = askAmount(g);
  if (ask) return ask;
  const a = flatAnswer({ entry, area: g.area, commercial: !!g.flatCom, floor: g.floor, lift: !!g.lift, amount: g.amount }, fees);
  if (!a) return { state: null, replies: [`इस पंक्ति में ${g.flatCom ? "व्यावसायिक" : "आवासीय"} फ़्लैट की दर नहीं है, इसलिए अनुमान नहीं दिया जा रहा। ${GUIDE_PDF_HINT}`], outcome: "not-found" };
  return { state: null, replies: [a.text], outcome: "answered" };
}

// ---------- the conversation ----------
export interface GuideTurn {
  /** null = the guideline conversation is over. */
  state: GuideState | null;
  replies: string[];
  /** Why it ended without a value (for the log). */
  outcome?: "answered" | "not-found" | "unsupported-type";
}

export const GUIDE_ASK_AMOUNT =
  'सौदा (रजिस्ट्री) कितनी राशि में हो रहा है? जैसे "25 लाख"।\nपता न हो, या रजिस्ट्री गाइडलाइन पर ही होनी है, तो "नहीं" लिखें।';

/** Like the office calculator's "registry amount" box: asked once, after the property is fully described. */
const askAmount = (g: GuideState): GuideTurn | null =>
  g.forCost && g.amount == null && !g.amountAsked ? { state: { ...g, step: "AMOUNT" }, replies: [GUIDE_ASK_AMOUNT] } : null;

const NO_AMOUNT = /^(नहीं|नही|no|n|nahi|nahin|पता नहीं|पता नही|pata nahi|गाइडलाइन पर|guideline par|guideline pe|-)[\s!.।]*$/i;

/** Fill the state from what the text says, without overwriting answers already given. */
export function mergeFacts(g: GuideState, f: GuideFacts): GuideState {
  return {
    ...g,
    district: g.district ?? f.district,
    name: g.name ?? f.name,
    ward: g.ward ?? f.ward,
    type: g.type ?? f.type,
    area: g.area ?? f.area,
    corner: g.corner ?? f.corner,
    boundary: g.boundary ?? f.boundary,
    agriArea: g.agriArea ?? f.agriArea,
    diverted: g.diverted ?? f.diverted,
    irrigated: g.irrigated ?? f.irrigated,
    roadPct: g.roadPct ?? f.roadPct,
  };
}

/** The next question, or the answer when everything is known. */
export function guideNext(g: GuideState, fees: WaOfficeFees, given?: GuidelineEntry[]): GuideTurn {
  const data = given ?? districtRows(g.district);
  if (!g.sno) {
    if (!g.name) {
      // Only the ward said: its rows to pick from when they are few, else the colony asked.
      const inWard = g.ward ? data.filter((e) => wardOf(e) === g.ward) : [];
      if (inWard.length && inWard.length <= 9) return { state: { ...g, step: "PICK", options: inWard.map((e) => e.sno) }, replies: [pickText(inWard)] };
      const ask =
        g.ward && inWard.length
          ? `वार्ड ${g.ward} में कई कॉलोनियाँ हैं — कॉलोनी / मोहल्ले का नाम लिखें (जैसे: मुरार, गंगा विहार)।`
          : g.district
            ? `${districtHi(g.district)} ज़िले में संपत्ति किस कॉलोनी / मोहल्ले / गाँव में है? नाम लिखें (वार्ड नंबर पता हो तो वो भी)।`
            : GUIDE_ASK_NAME;
      return { state: { ...g, step: "NAME" }, replies: [ask] };
    }
    let rows = guideRows(g.name, g.ward ?? null, data);
    // A wrong ward ("kampoo ward 44"): the name's rows in its own wards, said so.
    if (!rows.length && g.ward) {
      const any = guideRows(g.name, null, data);
      if (any.length) {
        const t = guideNext({ ...g, ward: null }, fees, given);
        return { ...t, replies: [`वार्ड ${g.ward} में "${g.name}" नहीं मिला; दूसरे वार्डों में मिला।\n${t.replies[0]}`, ...t.replies.slice(1)] };
      }
    }
    if (!rows.length) {
      // Not in Gwalior and no district said: the districts it is in, to tap (just one: that one).
      if (!given && !g.district) {
        const hits = scanDistricts(words(normDigits(g.name)), g.ward ?? null, ["gwalior"]);
        if (hits.length === 1) return guideNext({ ...g, district: hits[0]!.info.key }, fees);
        if (hits.length > 1) {
          const shown = hits.slice(0, 9);
          return {
            state: { ...g, step: "DISTRICT", districtOptions: shown.map((h) => h.info.key) },
            replies: [districtPickText(g.name, shown, hits.length - shown.length)],
          };
        }
        return { state: null, replies: [notFoundText(g.name, g.ward ?? null, "all")], outcome: "not-found" };
      }
      return { state: null, replies: [notFoundText(g.name, g.ward ?? null, g.district)], outcome: "not-found" };
    }
    // Too many to list: ask the ward. But when a village (no ward) is among 10-15 rows, list the best 9
    // instead -- a ward question can never reach the village (07-12: "dongarpur" after 72 villages were added).
    const village = rows.slice(0, 3).some((e) => !wardOf(e)); // a best match, not a far sound-alike
    if (!g.ward && rows.length > (village ? 15 : 9)) return { state: { ...g, step: "WARD" }, replies: [wardAskText(rows)] };
    const shown = rows.slice(0, 9);
    const more = rows.length > 9 ? `\n(${rows.length - 9} और पंक्तियाँ हैं — आपकी वाली न दिखे तो वार्ड नंबर लिखें, जैसे: वार्ड ${wardOf(rows[9]!) ?? 60})` : "";
    return { state: { ...g, step: "PICK", options: shown.map((e) => e.sno) }, replies: [pickText(shown) + more] };
  }
  if (!g.type) return { state: { ...g, step: "TYPE" }, replies: [GUIDE_ASK_TYPE] };
  if (g.type === "agri") return agriNext(g, fees, data);
  if (g.type === "flat") return flatNext(g, fees, data);
  if (g.type === "house" || g.type === "shop") return buildingNext(g, fees, data);
  if (!g.area) return { state: { ...g, step: "AREA" }, replies: [GUIDE_ASK_AREA] };
  if (g.corner == null) return { state: { ...g, step: "CORNER" }, replies: [GUIDE_ASK_CORNER] };
  if (g.boundary == null) return { state: { ...g, step: "BOUNDARY" }, replies: [GUIDE_ASK_BOUNDARY] };
  const ask = askAmount(g);
  if (ask) return ask;
  const entry = data.find((e) => e.sno === g.sno)!;
  const a = guideAnswer({ entry, type: g.type as "plotRes" | "plotCom" | "plotInd", area: g.area, corner: g.corner, boundary: g.boundary, amount: g.amount, roadPct: g.roadPct }, fees);
  return { state: null, replies: [a.text], outcome: "answered" };
}

/** The customer's answer to the current question; an unclear answer repeats the question with a hint. */
export function guideReply(g: GuideState, text: string, fees: WaOfficeFees, given?: GuidelineEntry[]): GuideTurn {
  const f = guideFacts(text);
  // A cost question: the deal amount may come with any answer ("33 लाख में, गंगा विहार ...") -- kept, not asked again.
  const said = g.forCost && g.amount == null && g.step !== "AMOUNT" ? parseMoney(text) : null;
  if (said) {
    g = { ...g, amount: said, amountAsked: true };
    // Only the amount, while the place is asked: noted, and the place asked again.
    if (g.step === "NAME" && !f.name && !f.ward && !f.area && !f.district) return { state: g, replies: [`✅ राशि ₹${inr(said)} नोट कर ली। ${GUIDE_ASK_NAME}`] };
  }
  // A district named while choosing the row (or before it): look again in that district.
  if (!given && f.district && f.district !== (g.district ?? "gwalior") && (g.step === "NAME" || g.step === "WARD" || g.step === "PICK" || g.step === "DISTRICT")) {
    return guideNext(mergeFacts({ ...g, district: f.district, step: "NAME", options: undefined, sno: null, ward: g.step === "DISTRICT" ? g.ward : null, name: f.name ?? g.name }, f), fees);
  }
  const data = given ?? districtRows(g.district);
  let next: GuideState = g;
  let unclear: string | null = null;
  let lakhNote: string | null = null;
  switch (g.step) {
    case "DISTRICT": {
      const opts = g.districtOptions ?? [];
      const k = opts.length ? readPick(text, opts.length) : null;
      if (k === "none") return { state: { ...g, districtOptions: null }, replies: [GUIDE_ASK_DISTRICT] };
      const picked = typeof k === "number" ? opts[k]! : f.district;
      if (!picked) unclear = opts.length ? `कृपया सूची में से नंबर या ज़िले का नाम लिखें। ${GUIDE_ASK_DISTRICT}` : GUIDE_ASK_DISTRICT;
      next = { ...g, district: picked, districtOptions: null };
      break;
    }
    case "NAME": {
      // The district's own name ("Gwalior") is not part of the locality.
      const name = f.name ?? (words(normDigits(detectDistrict(text)?.rest ?? text)).filter(keep).join(" ") || null);
      if (!name && !(g.ward ?? f.ward) && !f.district) unclear = GUIDE_ASK_NAME;
      next = { ...g, name, ward: g.ward ?? f.ward, district: f.district ?? g.district };
      break;
    }
    case "WARD": {
      const w = f.ward ?? (/^\d{1,3}$/.test(bare(text)) ? String(Number(bare(text))) : null);
      // Ward not known: the closest rows to pick from.
      if (!w && DONT_KNOW.test(text) && g.name) {
        const shown = guideRows(g.name, null, data).slice(0, 9);
        if (shown.length) return { state: { ...g, step: "PICK", options: shown.map((e) => e.sno) }, replies: [pickText(shown)] };
      }
      if (!w) unclear = g.name ? wardAskText(guideRows(g.name, null, data)) : GUIDE_ASK_WARD;
      next = { ...g, ward: w };
      break;
    }
    case "PICK": {
      const opts = g.options ?? [];
      const k = readPick(text, opts.length);
      if (k === "none") {
        return { state: null, replies: [`ठीक है, अंदाज़े से गाइडलाइन नहीं बताई जा रही। ${GUIDE_PDF_HINT}`], outcome: "not-found" };
      }
      // A ward number instead of a row number ("60"), or "ward 60": the rows of that ward.
      const w = f.ward ?? (k == null && /^\d{1,3}$/.test(bare(text)) && Number(bare(text)) > opts.length ? String(Number(bare(text))) : null);
      if (w && g.name && !g.ward && guideRows(g.name, w, data).length) return guideNext({ ...g, ward: w, options: undefined, step: "NAME" }, fees, given);
      if (k == null) {
        const shown = opts.map((sno) => data.find((e) => e.sno === sno)!).filter(Boolean);
        return { state: g, replies: [`कृपया सूची में से नंबर लिखें।\n${pickText(shown)}`] };
      }
      next = { ...g, sno: opts[k]! };
      break;
    }
    case "TYPE": {
      const t = readType(text);
      if (!t) unclear = GUIDE_ASK_TYPE;
      next = { ...g, type: t };
      break;
    }
    case "AREA": {
      if (!f.area) unclear = /^\d+(\.\d+)?$/.test(bare(text)) ? "इकाई भी लिखें — वर्गफुट या वर्गमीटर (जैसे: 2770 वर्गफुट)।" : g.type === "flat" ? GUIDE_ASK_FLAT_AREA : g.type === "house" || g.type === "shop" ? GUIDE_ASK_HOUSE_PLOT : GUIDE_ASK_AREA;
      next = { ...g, area: f.area };
      break;
    }
    case "CORNER": {
      let c = readCorner(text);
      if (c == null && DONT_KNOW.test(text)) {
        c = false;
        lakhNote = "(पता नहीं — कॉर्नर नहीं माना है)";
      }
      if (c == null) unclear = GUIDE_ASK_CORNER;
      next = { ...g, corner: c };
      break;
    }
    case "BOUNDARY": {
      let b = readBoundary(text);
      if (b == null && DONT_KNOW.test(text)) {
        b = false;
        lakhNote = "(पता नहीं — बाउंड्री वॉल नहीं मानी है)";
      }
      if (b == null) unclear = GUIDE_ASK_BOUNDARY;
      next = { ...g, boundary: b };
      break;
    }
    case "AGRI_AREA": {
      // "2 बीघा", then "1" / "पक्का": the bigha kind answered.
      if (!f.agriArea && g.bighaPending) {
        const k = normDigits(text).trim();
        const kind = /^1\b|पक्क|pakk|pak+a/i.test(k) ? "bigha_p" : /^2\b|कच्च|kach|kachh|kacha/i.test(k) ? "bigha_k" : null;
        if (kind) {
          next = { ...g, agriArea: { value: g.bighaPending, unit: kind }, bighaPending: null };
          break;
        }
      }
      const bighaN = !f.agriArea && /बीघा|bigha|beegha/i.test(text) ? normDigits(text).match(/(\d+(?:\.\d+)?)/) : null;
      if (bighaN) return { state: { ...g, bighaPending: Number(bighaN[1]) }, replies: [`${bighaN[1]} बीघा — पक्का या कच्चा? नंबर लिखें:\n1. पक्का बीघा\n2. कच्चा बीघा`] };
      if (!f.agriArea) {
        unclear = /बीघा|bigha/i.test(text)
          ? "बीघा पक्का है या कच्चा? जैसे: 2 बीघा पक्का — या हेक्टेयर में लिखें।"
          : /^\d+(\.\d+)?$/.test(bare(text))
            ? "इकाई भी लिखें — हेक्टेयर, एकड़, बीघा या वर्गमीटर (जैसे: 0.209 हेक्टेयर)।"
            : GUIDE_ASK_AGRI_AREA;
      }
      next = { ...g, agriArea: f.agriArea };
      break;
    }
    case "DIVERTED": {
      const d = readDiverted(text);
      if (d == null) unclear = GUIDE_ASK_DIVERTED;
      next = { ...g, diverted: d };
      break;
    }
    case "PARTIES": {
      const p = readParties(text);
      if (!p) unclear = GUIDE_ASK_PARTIES;
      next = { ...g, parties: p };
      break;
    }
    case "FLAT_USE": {
      const c = readFlatUse(text);
      if (c == null) unclear = GUIDE_ASK_FLAT_USE;
      next = { ...g, flatCom: c };
      break;
    }
    case "FLOOR": {
      const fl = readFloor(text);
      if (fl == null) unclear = g.flatCom ? GUIDE_ASK_FLOOR_COM : GUIDE_ASK_FLOOR;
      next = { ...g, floor: fl };
      break;
    }
    case "BUILD_KIND": {
      const k = readBuildKind(text, g.type === "shop");
      if (!k) unclear = g.type === "shop" ? GUIDE_ASK_SHOP_KIND : GUIDE_ASK_HOUSE_KIND;
      next = { ...g, buildKind: k };
      break;
    }
    case "FLOORS": {
      const fs = readFloors(text, g.area?.unit ?? "sqft");
      if (!fs) unclear = GUIDE_ASK_FLOORS;
      next = { ...g, floorAreas: fs };
      break;
    }
    case "AGE": {
      const a = readAge(text);
      if (a == null) unclear = GUIDE_ASK_AGE;
      next = { ...g, age: a };
      break;
    }
    case "LIFT": {
      const l = yesNo(text);
      if (l == null) unclear = GUIDE_ASK_LIFT;
      next = { ...g, lift: l };
      break;
    }
    case "AMOUNT": {
      // "नहीं", "pata nahi", "abhi tay nahi hua", "guideline par hi": everything on the guideline value.
      const bareN = /^\s*\d/.test(normDigits(text));
      if (NO_AMOUNT.test(text.trim()) || (!bareN && parseMoney(text) == null && /नहीं|नही|nahi|nhi|nahin|तय|tay|pata|पता|malum|मालूम|guideline|गाइडलाइन|no\b/i.test(text))) {
        next = { ...g, amountAsked: true };
        break;
      }
      const bareLakh = normDigits(text).trim().match(/^(\d{1,3}(?:\.\d+)?)\s*[.)।]?$/);
      const money = parseMoney(text);
      const m = money ?? (bareLakh && Number(bareLakh[1]) > 0 ? Math.round(Number(bareLakh[1]) * 1e5) : null);
      if (!money && m) lakhNote = `(₹${Number(bareLakh![1])} लाख माना है — अलग राशि हो तो पूरी लिखें, जैसे 20,50,000)`;
      if (!m) unclear = GUIDE_ASK_AMOUNT;
      next = { ...g, amount: m, amountAsked: true };
      break;
    }
    case "IRRIGATED": {
      const i = readIrrigated(text);
      if (i == null) unclear = GUIDE_ASK_IRRIGATED;
      next = { ...g, irrigated: i };
      break;
    }
  }
  if (unclear) return { state: g, replies: [g.step === "AREA" || g.step === "NAME" || g.step === "DISTRICT" || g.step === "AGRI_AREA" || g.step === "FLOORS" ? unclear : `समझ नहीं आया। ${unclear}`] };
  // Anything else the answer also says (e.g. the area together with the type).
  const turn = guideNext(mergeFacts(next, f), fees, given);
  return lakhNote ? { ...turn, replies: [lakhNote, ...turn.replies] } : turn;
}
