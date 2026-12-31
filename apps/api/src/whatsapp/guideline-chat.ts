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
  type BuildingFloor,
  buildingValue,
  COMMERCIAL_FLAT_FACTORS,
  type ConstructionKind,
  depr,
  flatValue,
  isNigamArea,
  netRates,
  wardSay,
  zoneThreshold,
  type GuidelineEntry,
  plotAreaToSqm,
  plotValue,
  stampDuty,
} from "./guideline/calculator.js";
import { rupees } from "./guideline/calculator.js";
import { FAMILY_HI, kinDeedDuty, leaseDuty, type LeaseTerms } from "./guideline/deed-duty.js";
import { GUIDELINE_YEAR } from "./guideline/gwalior-2026-27.data.js";
import { ALL_DISTRICTS, detectDistrict, districtByKey, districtRows, scanDistricts } from "./guideline/districts.js";
import { canBeName, isEveryday } from "./everyday-words.js";
import { inr, normDigits } from "./intake-rules.js";
import { fourSides, SIDES_ASK } from "./quick-sums.js";
import { advocateFees, parseMoney } from "./wa-smart.js";

export type GuideType = "plotRes" | "plotCom" | "plotInd" | "house" | "shop" | "flat" | "agri";
export type GuideStep =
  | "NAME" | "DISTRICT" | "WARD" | "PICK" | "TYPE" | "AREA" | "CORNER" | "BOUNDARY"
  | "AGRI_AREA" | "DIVERTED" | "IRRIGATED" | "PARTIES"
  | "FLAT_USE" | "FLOOR" | "LIFT"
  | "BUILD_KIND" | "FLOORS" | "AGE"
  | "ROAD" | "KIN" | "LEASE_TIME" | "LEASE_RENT"
  | "AMOUNT";
export type Buyer = "man" | "woman" | "both";
/** A document other than a registry, valued on the same guideline questions. */
export type GuideDeed = "gift" | "release" | "lease";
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
  /** Road premium % the customer typed ("सड़क 50%"). */
  roadPct?: number | null;
  /** "हाईवे पर", "main road par" was said: which road is asked. */
  nearRoad?: boolean | null;
  /** Which road the property is on, as its premium %: 0 normal, 20 district road, 50 SH, 100 NH (asked, or said: "NH पर"). */
  road?: number | null;
  /** A shop on the ground floor and the home above it (buildKind = the floors above). */
  mixed?: boolean | null;
  /** Age of each floor, ground first, when the floors were built at different times. */
  ages?: number[] | null;
  /** Every floor in full, ground first (from the app: a floor can be part RCC, part tin shed). */
  plan?: BuildingFloor[] | null;
  /** Only the place's rates were asked. */
  rates?: boolean | null;
  /** In whose name (from the app): its total is the one shown first. */
  buyer?: Buyer | null;
  /** Gift, release or lease instead of a registry. */
  deed?: GuideDeed | null;
  /** Gift / release: to a member of the family (the Act's list: FAMILY_HI). */
  kin?: boolean | null;
  /** The guideline value read from the customer's old registry: the property is not asked again. */
  paper?: { value: number; urban: boolean } | null;
  /** Lease: the time is asked first, then the rent. */
  lease?: Partial<LeaseTerms> | null;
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
  /** "सड़क 50%": the per cent typed. */
  roadPct: number | null;
  /** "NH पर": the premium % of the road said in words. */
  road: number | null;
  nearRoad: boolean | null;
  mixed: boolean | null;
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

/** "NH पर", "national highway par", "एन.एच.-44 पर": where the plot is, not part of the place's name. */
const ROAD_NO = String.raw`[\s-]*\d{0,4}\s*(?:पर|पे|par\b|pe\b|के\s*किनारे|ke\s*kinare)`;
const ROAD_SAID: [RegExp, number][] = [
  [new RegExp(String.raw`(?:(?<![a-z])n\.?\s?h\.?(?![a-z])|एन\.?\s?एच\.?|national\s*high\s*way|नेशनल\s*हाई?\s*वे|राष्ट्रीय\s*राज\s*मार्ग)${ROAD_NO}`, "i"), 100],
  [new RegExp(String.raw`(?:(?<![a-z])s\.?\s?h\.?(?![a-z])|एस\.?\s?एच\.?|state\s*high\s*way|स्टेट\s*हाई?\s*वे|राज्य\s*(?:राज)?\s*मार्ग)${ROAD_NO}`, "i"), 50],
  [new RegExp(String.raw`(?:(?:zila|jila|zilla|district)\s*(?:marg|road)|(?:ज़िला|जिला)\s*(?:मार्ग|रोड))${ROAD_NO}`, "i"), 20],
];
/** A big road, but not which one. */
const NEAR_ROAD = /हाई\s?वे|हाइवे|high\s?way|hiway|haiwe|मेन\s*(?:रोड|सड़क)|main\s*road|मुख्य\s*(?:मार्ग|सड़क|रोड)|mukhya\s*(?:marg|sadak|road)|बा[यई]पास|by\s?pass|baipas/i;
/** The road said in words, and the text without it. */
function roadSaid(s: string): { pct: number; rest: string } | null {
  for (const [re, pct] of ROAD_SAID) if (re.test(s)) return { pct, rest: s.replace(re, " ") };
  return null;
}
/** "नीचे दुकान ऊपर मकान", "niche dukan upar ghar". */
const MIXED = /(?:नीचे|निचे|niche|neeche|ground|भूतल)\s*(?:की\s*मंज़?िल\s*)?(?:में|पर|me|mein|par)?\s*(?:दुकान|dukan|dukaan|shop)/i;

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
  )
    .normalize("NFC")
    .split(" "),
);
const PLACE_WORD = /^(ward|वार्ड|mohalla|मोहल्ला|vihar|विहार|nagar|नगर|colony|कॉलोनी|कालोनी|puram|पुरम|enclave|इन्क्लेव|एन्क्लेव|एनक्लेव|park|पार्क|city|सिटी|kunj|कुंज|dham|धाम|bagh|बाग|ganj|गंज|pura|पुरा|road|रोड|marg|मार्ग|gram|ग्राम|gaon|गांव|गाँव|vihar\d*)$/i;

const words = (s: string) => s.split(/[\s,;:!?।()"']+/).map((w) => w.replace(/^[.\-]+|[.\-]+$/g, "")).filter(Boolean);
const keep = (w: string) => !STOP.has(w.toLowerCase().normalize("NFC")) && !isEveryday(w) && !/\d/.test(w);

/**
 * Words of a talk, seldom of a place's name: "पिताजी मुझे मकान दान कर रहे हैं, इनकम टैक्स लगेगा?" names no place. Some do stand in one
 * ("TDS Pride" in Indore, "नाना खेड़ी"), so a place is looked for with them first and without them when there is none.
 */
const TALK = new Set(
  (
    "पिताजी पापा मम्मी माताजी दादाजी दादा दादी नाना नानी चाचा चाचाजी मामा बहिन पुत्र पुत्री पोता दान बेचेंगे कटेगा कटता कटेगी बचेगा बचाना बाद पहले साथ न मत या तब जब " +
    "भाव दाम कीमत इनकम आयकर टीडीएस स्टाम्प छूट नामांतरण सवाल " +
    "pitaji papa mummy mataji dadaji dada dadi nana nani chacha mama behen pota daan karein bechenge khareedne gai katega katta kategi bachega bachana kyo baad bad pehle pahle " +
    "saath sath na mat ya tab jab bhav daam kimat keemat taxes income tds shulk chhoot chhut namantaran sawal who pay get giving"
  )
    .normalize("NFC")
    .split(" "),
);
/** The name in the words that are left of a sentence, or null when none of them can be one. */
function nameLeft(all: string[], ward: string | null, district: string | null): string | null {
  const left = all.filter(keep);
  const core = left.filter((w) => !TALK.has(w.toLowerCase().normalize("NFC"))).slice(0, 5).join(" ");
  const whole = left.slice(0, 5).join(" ");
  return core && core !== whole && guideRows(whole, ward, districtRows(district)).length ? whole : core || null;
}

/** "Ganga vihar ward 60 ..." → "Ganga vihar": the words right before the ward, else around a place word. */
export function localityOf(text: string): string | null {
  const s = normDigits(text).replace(TO_RELATIVE, " ");
  const ward = WARD_RE.exec(s);
  const pick = (ws: string[]) => {
    const out: string[] = [];
    for (let i = ws.length - 1; i >= 0 && out.length < 5; i--) {
      if (!keep(ws[i]!)) {
        const named = out.length > 0 && out.every((w) => PLACE_WORD.test(w)) && canBeName(ws[i]!);
        if (out.length && !named) break;
        if (!named) continue;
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

/** A place named with nothing else to tell it by ("सुदामापुरी का रेट"): the leftover words, when a guideline row has them. */
export function placeNamed(text: string): { name: string; district: string | null; ward: string | null } | null {
  const f = guideFacts(text);
  const name = f.name ?? nameLeft(words(normDigits(detectDistrict(text)?.rest ?? text)), f.ward, f.district);
  if (!name) return null;
  const plain = plainPlace(name);
  const found = (n: string) => guideRows(n, f.ward, districtRows(f.district)).length > 0 || (!f.district && scanDistricts(words(normDigits(n)), f.ward, ["gwalior"]).length > 0);
  const hit = found(name) ? name : plain && found(plain) ? plain : null;
  return hit ? { name: hit, district: f.district, ward: f.ward } : null;
}

/** Everything the text says (null = not said). */
export function guideFacts(text: string): GuideFacts {
  const dist = detectDistrict(text);
  const whole = normDigits(dist ? dist.rest : text).replace(TO_RELATIVE, " ").replace(/(\d),(?=\d)/g, "$1");
  const said = roadSaid(whole);
  const sides = fourSides(said ? said.rest : whole);
  const s = sides?.rest ?? said?.rest ?? whole;
  const ward = WARD_RE.exec(s)?.[1] ?? null;
  let area: GuideFacts["area"] = null;
  const a = AREA_RE.exec(s);
  // A bare "feet / फुट" under 100 is a road width or a side, not an area.
  const bareFeet = a && /^(फ़?ुट|फीट|feet|ft)$/i.test(a[2]!.trim()) && parseFloat(a[1]!) < 100;
  if (a && !bareFeet) area = { value: parseFloat(a[1]!), unit: new RegExp(`^(${SQM})$`, "i").test(a[2]!.trim()) ? "sqm" : "sqft" };
  else if (sides) area = { value: sides.value, unit: sides.unit };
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
  if (!name && (dist || ward || area || type || agriArea)) name = nameLeft(words(s), ward ? String(Number(ward)) : null, dist?.key ?? null);
  return { district: dist?.key ?? null, name, ward: ward ? String(Number(ward)) : null, type, area: type === "agri" ? null : area, corner, boundary, agriArea, diverted, irrigated, roadPct, road: said?.pct ?? null, nearRoad: NEAR_ROAD.test(s) ? true : null, mixed: MIXED.test(s) && HOUSE.test(s) ? true : null };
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
  // "गोहद वार्ड 5", "मोहना वार्ड 3": the town and its ward, no colony -- every row of that ward.
  if (ward && tokens.length) {
    const inWard = data.filter((e) => wardOf(e) === ward && e.town && tokens.every((t) => words(e.town!).some((w) => soundKey(w) === soundKey(t))));
    if (inWard.length) return inWard;
  }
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
  // Only common sounds ("नगर", "colony") say nothing about the place: not found rather than hundreds of rows --
  // unless that is the whole name of one ("राई", "बिजौरी", "नगरिया").
  if (![...tokens, ...initials].some((t) => !GENERIC.test(soundKey(t)))) {
    const said = all.join(" ");
    // without the tags "(1.5)" and the numbers that Rewa's register writes around a name ("१.डिहिया-३२५")
    const bare = (s: string) => words(normDigits(s).replace(/\([^)]*\)|\*/g, " ").trim().replace(/^\d+\s*[.-]\s*|[\s-]+\d+$/g, "").toUpperCase().replace(/\./g, "")).join(" ");
    const near = (n: string) => !/\s/.test(said + n) && !PLACE_WORD.test(said) && soundKey(n) === soundKey(said) && editDistance(n, said) <= 1;
    const named = (n: string) => n === said || near(n);
    return data.filter((e) => (!ward || wardOf(e) === ward) && (named(bare(e.hi)) || named(bare(e.en))));
  }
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

export const rowLabel = (e: GuidelineEntry) => {
  const name = e.hi.length > 90 ? `${e.hi.slice(0, 90)}…` : e.hi;
  const where = [e.town, wardSay(e)].filter(Boolean).join(", ");
  return `क्र. ${e.sno} — ${name}${where ? ` (${where})` : ""} — भूखण्ड ₹${inr(e.pr)}/वर्गमीटर`;
};

// ---------- questions ----------
export const GUIDE_ASK_NAME =
  "संपत्ति कहाँ है? कॉलोनी, मोहल्ले या गाँव का नाम और ज़िला लिखें, वार्ड पता हो तो वो भी।\nजैसे: गंगा विहार वार्ड 60 ग्वालियर, या सिविल लाइन सागर (पूरे मध्य प्रदेश के सरकारी रेट हैं)।";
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
  const wards = [...new Set(rows.map((e) => wardOf(e)).filter((w): w is string => !!w && w !== "0"))].sort((a, b) => Number(a) - Number(b));
  const list = wards.length && wards.length <= 15 ? ` यह नाम इन वार्डों में है: ${wards.join(", ")}।` : "";
  return `इस नाम की कई पंक्तियाँ हैं।${list} वार्ड नंबर लिखें (जैसे: वार्ड ${wards[0] ?? 60}) — पता न हो तो "पता नहीं" लिखें।`;
}
export const GUIDE_ASK_TYPE =
  "संपत्ति किस प्रकार की है? नंबर लिखें:\n1. खाली प्लॉट (आवासीय)\n2. खाली प्लॉट (व्यावसायिक)\n3. मकान (निर्माण सहित)\n4. दुकान / ऑफिस / गोदाम (ज़मीन सहित भवन)\n5. फ़्लैट, या कॉम्प्लेक्स में दुकान / ऑफिस\n6. खेती की ज़मीन\n7. खाली प्लॉट (औद्योगिक)";
/** The last option of the type question when only the guideline was asked. */
export const ALL_RATES = "इस जगह के सारे सरकारी रेट";
export const GUIDE_ASK_AREA = `प्लॉट का क्षेत्रफल लिखें (जैसे: 2770 वर्गफुट, 257 वर्गमीटर या 30x40 फुट)।\nप्लॉट टेढ़ा हो तो ${SIDES_ASK}।`;
export const GUIDE_ASK_CORNER = "क्या प्लॉट कॉर्नर (दो तरफ़ सड़क) का है? नंबर लिखें:\n1. हाँ\n2. नहीं";
export const GUIDE_ASK_BOUNDARY = "क्या प्लॉट पर बाउंड्री वॉल बनी है या नींव भरी है? नंबर लिखें:\n1. हाँ\n2. नहीं";
export const GUIDE_ASK_ROAD =
  "संपत्ति किस सड़क पर है? नंबर लिखें:\n1. सामान्य सड़क\n2. ज़िला मार्ग\n3. राज्य मार्ग (SH)\n4. नेशनल हाईवे (NH)\n(SH या NH का बायपास भी उसी में गिना जाता है।)";
const KIN_CHOICES = `नंबर लिखें:\n1. परिवार में\n2. परिवार से बाहर\n(परिवार: ${FAMILY_HI}।)`;
export const GUIDE_ASK_KIN: Record<"gift" | "release", string> = {
  gift: `दान किसे कर रहे हैं? ${KIN_CHOICES}`,
  release: `हक किसके पक्ष में छोड़ रहे हैं? ${KIN_CHOICES}`,
};
export const kinHi = (kin: boolean | null | undefined) => (kin ? "परिवार में" : "परिवार से बाहर");
export const GUIDE_ASK_LEASE_TIME = "पट्टा कितने समय का है? साल या महीने लिखें (जैसे: 11 महीने, 5 साल, 30 साल)।";
export const GUIDE_ASK_LEASE_RENT = "हर महीने का किराया कितना है? (जैसे: 10,000)\nकिराया बीच में बढ़ना हो तो वो भी लिखें (जैसे: 10,000, हर साल 5% बढ़ेगा)।";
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
export const GUIDE_ASK_HOUSE_KIND = "निर्माण किस प्रकार का है? नंबर लिखें:\n1. RCC (पक्की छत)\n2. RBC\n3. टिनशेड\n4. कच्चा / कवेलू\n5. नीचे दुकान, ऊपर मकान";
export const GUIDE_ASK_SHOP_KIND = "निर्माण किस काम का है? नंबर लिखें:\n1. दुकान\n2. ऑफिस\n3. गोदाम";
export const GUIDE_ASK_FLOORS =
  "हर मंज़िल पर कितना निर्माण है? भूतल से क्रम में लिखें — जैसे: 1000 वर्गफुट (सिर्फ़ भूतल) या 1000, 800 वर्गफुट (भूतल, पहली मंज़िल)।\nहर मंज़िल बराबर हो तो: 2 मंज़िल, हर मंज़िल 900 वर्गफुट।";
export const GUIDE_ASK_AGE = "निर्माण कितने साल पुराना है? साल लिखें (जैसे: 12) — नया हो तो 0।";
export const GUIDE_ASK_AGES = "निर्माण कितने साल पुराना है? साल लिखें (जैसे: 12) — नया हो तो 0।\nमंज़िलें अलग-अलग समय की हों तो भूतल से क्रम में लिखें (जैसे: 20, 5)।";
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
const ROAD_NAMED = /(?<![a-z])[ns]\.?\s?h\.?(?![a-z])|एन\.?\s?एच|एस\.?\s?एच|national|नेशनल|राष्ट्रीय|state\s*high|स्टेट|राज्य\s*(?:राज)?\s*मार्ग|(?:ज़िला|जिला|zila|jila|district)\s*(?:मार्ग|रोड|marg|road)/i;
/** 1 normal, 2 district road, 3 state highway, 4 national highway; or the words. */
export function readRoad(text: string): number | null {
  const byNo: Record<string, number> = { "1": 0, "2": 20, "3": 50, "4": 100 };
  const n = bare(text);
  if (n in byNo) return byNo[n]!;
  if (/(?<![a-z])n\.?\s?h(?![a-z])|एन\.?\s?एच|national|नेशनल|राष्ट्रीय/i.test(text)) return 100;
  if (/(?<![a-z])s\.?\s?h(?![a-z])|एस\.?\s?एच|state|स्टेट|राज्य/i.test(text)) return 50;
  if (/ज़िला|जिला|jila|zila|district|main\s*road|मुख्य\s*(?:सड़क|मार्ग)/i.test(text)) return 20;
  if (/सामान्य|samanya|normal|colony|कॉलोनी|कालोनी|gali|गली|mohall|मोहल्ल|gaon|गाँव|गांव|chhoti|छोटी|nahi|नहीं|नही/i.test(text)) return 0;
  return null;
}
/** The row's own name says where its rate is for: 1 = on the road, -1 = away from it, 0 = not said. */
export function rowRoad(e: GuidelineEntry): 1 | -1 | 0 {
  const n = e.hi.replace(/\(1\.\d\)|[*.]/g, " ").replace(/\s+/g, " ").trim();
  const road = String.raw`(?:रोड़?|सड़?क|मार्ग|हाई ?वे|हाइवे|बा[यई]पास|राजमार्ग)`;
  if (new RegExp(`${road} पर ?\\)?$`).test(n)) return 1;
  return new RegExp(`${road} ?(?:से ?(?:अन्दर|अंदर|हटकर|हट कर|दूर)|छोड़? ?कर)[^()]{0,16}\\)?$`).test(n) ? -1 : 0;
}
// ---------- who a gift or release is for ----------
/** Only as whole words: "son" is not in "person", nor "मां" in "मांग". Nukta letters in one form (NFC). */
const whole = (...w: string[]) => String.raw`(?<![a-z\u0900-\u097f])(?:${w.join("|").normalize("NFC")})(?![a-z\u0900-\u097f])`;
const SON = "बेट[ाेों]+|पुत्र|लड़क[ाेों]+|bet(?:a|e|ey|o|on)|putra?|ladk[ae]|son";
const DAUGHTER = "बेट(?:ी|ियों|ियाँ)|बिटिया|पुत्री|लड़की|bet(?:i|iyo|iyon)|bitiya|putri|ladki|daughter";
const WIFE = "पत्नी|बीवी|घरवाली|patni|bi[vw]i|wife|gharwali";
const FAMILY_WORDS = [SON, DAUGHTER, WIFE, "पति|पतिदेव|pati|husband", "माता|पिता|पापा|मम्मी|माँ|मां|बाप|mata|pita|papa|mummy|maa|father|mother|parents?", "भाई(?:यों)?|बहन(?:ों)?|bhai(?:yo|yon)?|bah[ae]n|beh[ae]n|brothers?|sisters?", "बहू|बहु|बहुएँ|bahu|daughter\\s*in\\s*law", "पोत[ाेीों]+|नात[ीि]न?|पोतियों|pot[aei]|nati|naatin?|natin|grand\\s*(?:son|daughter|children|child)", "बच्च[ाेीों]+|bac+h+[aeo]n?|children|kids?"];
const OTHER_RELATIVES = [
  "दामाद|damaa?d|son\\s*in\\s*law", "सास|ससुर|sasu?r|saas|(?:mother|father|brother|sister)\\s*in\\s*law", "भाभी|bhabhi", "जीजा|जिजा|बहनोई|jija|bahnoi", "साल[ाेी]|sal[aei]", "देवर|जेठ|ननद|de[vw]ar|jeth|nanad", "चाच[ाी]|ताऊ|ताई|chach[aiu]|tau|uncle|aunt(?:y|ie)?", "माम[ाी]|मौस[ाी]|बुआ|फूफा|mam[ai]|maus[ai]|bua|phoo?pha", "भतीज[ाेी]|भां?ज[ाेी]|भाँज[ाेी]|bhatij[aei]|bhanj[aei]|nephew|niece", "दाद[ाी]|नान[ाी]|dad[ai]|nan[ai]|grand\\s*(?:father|mother)", "cousin",
];
/** Relations, but not on the Act's list; and "भाई का बेटा", "पत्नी के भाई": one relation of another. */
const NOT_FAMILY = new RegExp(whole(...OTHER_RELATIVES), "i");
/** "मामा को", "damad ji ko": to whom, never a place's name ("मामा का बाजार" is one). */
const TO_RELATIVE = new RegExp(`${whole(...FAMILY_WORDS, ...OTHER_RELATIVES)}(?:\\s*(?:जी|ji))?\\s+(?:को|ko)(?![a-z\\u0900-\\u097f])`, "gi");
const ONE_OF_ANOTHER = new RegExp(`${whole(...FAMILY_WORDS)}\\s*(?:का|के|की|ka|ke|ki)\\s*${whole(...FAMILY_WORDS)}`, "i");
/** ... except a son's or daughter's child (grandchild) and a son's wife (daughter-in-law). */
const STILL_FAMILY = new RegExp(`${whole(SON, DAUGHTER)}\\s*(?:का|के|की|ka|ke|ki)\\s*${whole(SON, DAUGHTER, "बच्च[ाेीों]+|bac+h+[aeo]n?")}|${whole(SON)}\\s*(?:का|के|की|ka|ke|ki)\\s*${whole(WIFE)}`, "i");
const FAMILY = new RegExp(whole(...FAMILY_WORDS), "i");
/** Said of a relative: true = on the Act's list, false = a relation outside it, null = none named. */
function relativeSaid(text: string): boolean | null {
  const s = text.normalize("NFC");
  if (NOT_FAMILY.test(s)) return false;
  if (ONE_OF_ANOTHER.test(s)) return STILL_FAMILY.test(s);
  return FAMILY.test(s) ? true : null;
}
/** Said in words, whatever else the message holds: "पत्नी को", "परिवार से बाहर", "दोस्त को"; null = nothing about whom ("कॉर्नर नहीं है"). */
export function kinSaid(text: string): boolean | null {
  const r = relativeSaid(text);
  if (r === false) return false;
  const family = /खून|khoon|blood|रिश्त|risht|परिवार|pari[vw]ar|family/i.test(text);
  if (/किसी\s*और|दोस्त|(?<![a-z])(?:kisi\s*(?:aur|or)|dost|friend)(?![a-z])/i.test(text) || (family && /बाहर|bahar|नही|नहीं|nahi|nhi|(?<![a-z])not(?![a-z])/i.test(text))) return false;
  return r ?? (family ? true : null);
}
/** The answer to GUIDE_ASK_KIN: 1 / 2 or the words. */
export function readKin(text: string): boolean | null {
  const n = bare(text);
  if (n === "1") return true;
  if (n === "2") return false;
  return kinSaid(text) ?? (/बाहर|और\s*को|दूसर|dusr|doosr|bahar|other|nahi|नहीं|नही/i.test(text) ? false : null);
}
const FAMILY_NAMED = new RegExp(`${whole(...FAMILY_WORDS)}(?:\\s*(?:जी|ji))?\\s+(?:को|के|का|की|ने|से|अपन[ाेी]|ko|ke|ka|ki|ne|se|apn[aei])(?![a-z\\u0900-\\u097f])(?!\\s*(?:मंदिर|मन्दिर|मढ़िया|mandir))`, "i");
/** "बेटे को दान करना है", "patni ko gift", "behan apna hissa chhod rahi hai": who it is for, said with the document ("भाई, ..." alone is only an address). */
export function kinFacts(text: string): boolean | null {
  const s = text.normalize("NFC");
  if (NOT_FAMILY.test(s) || (ONE_OF_ANOTHER.test(s) && !STILL_FAMILY.test(s))) return null; // "चाचा की ज़मीन बेटे को": asked, not guessed
  const family = FAMILY_NAMED.test(s);
  const other = /किसी\s*और|दोस्त|(?<![a-z])(?:kisi\s*(?:aur|or)|dost|friend)(?![a-z])/i.test(s);
  return family === other ? null : family;
}
const COUNT_WORDS: Record<string, number> = {
  एक: 1, ek: 1, दो: 2, do: 2, तीन: 3, teen: 3, tin: 3, चार: 4, char: 4, chaar: 4, पाँच: 5, पांच: 5, panch: 5, paanch: 5, छह: 6, छः: 6, chhe: 6, che: 6,
  सात: 7, saat: 7, आठ: 8, aath: 8, नौ: 9, nau: 9, दस: 10, das: 10, dus: 10, ग्यारह: 11, gyarah: 11, gyara: 11, बारह: 12, barah: 12, पंद्रह: 15, पन्द्रह: 15, pandrah: 15,
  बीस: 20, bees: 20, पच्चीस: 25, pachis: 25, pachees: 25, तीस: 30, tees: 30, पचास: 50, pachas: 50, निन्यानवे: 99, ninyanve: 99,
};
const YEARS = String.raw`साल|वर्ष|सालों|वर्षों|saal|sal|varsh|years?|yrs?`;
const MONTHS = String.raw`महीने|महीना|माह|मास|महीनों|mahine|mahina|maheene|maah|mah|months?`;
/** "11 महीने" → 11, "5 साल" → 60, "3 साल 6 महीने" → 42, "dhai saal" → 30; null without a unit. */
export function readMonths(text: string): number | null {
  const t = normDigits(text)
    .toLowerCase()
    .replace(/(^|[^a-z\u0900-\u097f])(डेढ़|डेढ|dedh)(?![a-z\u0900-\u097f])/g, "$1 1.5")
    .replace(/(^|[^a-z\u0900-\u097f])(ढाई|dhai)(?![a-z\u0900-\u097f])/g, "$1 2.5")
    .replace(/[a-z]+|[\u0900-\u097f]+/g, (w) => (w in COUNT_WORDS ? String(COUNT_WORDS[w]) : w))
    // "हर 2 साल 5% बढ़ेगा" is how the rent goes up, not the time.
    .replace(new RegExp(String.raw`(?:हर|प्रत्येक|har|every)\s*\d{1,2}\s*(?:${YEARS})`, "g"), " ");
  const y = new RegExp(String.raw`(\d+(?:\.\d+)?)\s*(?:${YEARS})(?![a-z\u0900-\u097f])`).exec(t);
  const m = new RegExp(String.raw`(\d+(?:\.\d+)?)\s*(?:${MONTHS})(?![a-z\u0900-\u097f])`).exec(t);
  // "5 साल, 15000 महीना": that is a rent.
  const extra = m && Number(m[1]) <= (y ? 11 : 400) ? Number(m[1]) : 0;
  const n = Math.round((y ? Number(y[1]) * 12 : 0) + extra);
  return n >= 1 && n <= 12 * 999 ? n : null;
}
/** "10,000", "10 हज़ार, हर साल 5% बढ़ेगा", "1.2 लाख साल का": the rent of a month, and how it goes up. */
export function readRent(text: string): { rent: number; risePct: number; riseEvery: number } | null {
  const t = normDigits(text).toLowerCase().replace(/(\d),(?=\d)/g, "$1");
  const up = /(\d+(?:\.\d+)?)\s*(?:%|प्रतिशत|percent|pratishat)/.exec(t);
  const every = new RegExp(String.raw`(?:हर|प्रत्येक|har|every)\s*(\d{1,2})\s*(?:${YEARS})`).exec(t);
  const rest = t.replace(up?.[0] ?? /$^/, " ").replace(every?.[0] ?? /$^/, " ");
  const bareN = /(?<![\d.])(\d{3,8})(?![\d.])/.exec(rest);
  const sum = parseMoney(rest) ?? (bareN ? Number(bareN[1]) : null);
  if (!sum) return null;
  // "1,20,000 सालाना / साल का": of a year; "हर साल 5%" is about the rise, taken out above.
  const yearly = new RegExp(String.raw`सालाना|वार्षिक|salana|saalana|yearly|annual|per\s*year|(?:${YEARS})\s*(?:का|की|ka|ki)(?![a-z\u0900-\u097f])`).test(rest.replace(/(?:हर|har|every)\s*(?:साल|saal|sal|year)/g, " "));
  return { rent: yearly ? sum / 12 : sum, risePct: up ? Number(up[1]) : 0, riseEvery: Math.max(1, Number(every?.[1] ?? 1)) };
}
/** "15000 महीना", "20,000 per month", "हर महीने 10 हज़ार": the rent, said with its month. */
const RENT_SUM = String.raw`\d[\d,]*(?:\.\d+)?\s*(?:हज़ार|हजार|ha[zj]\w*|k(?![a-z])|लाख|lakh|lac)?\s*(?:rs\.?|₹|रु\.?|रुपय[ेा]|रुपए|rupa?ye?e?s?)?`;
const RENT_MONTH = new RegExp(
  String.raw`(${RENT_SUM})\s*(?:\/|per|प्रति|हर|har)?\s*(?:month(?:ly)?|p\.?\s?m\.?|महीन[ाे]|मासिक|माह|mahin[ae]|masik|mah)(?![a-z\u0900-\u097f])|(?:per\s*month|monthly|हर\s*महीने|हर\s*माह|प्रति\s*माह|har\s*mahine|mahine\s*(?:ka|ke|ki)|महीने\s*(?:का|के|की))\s*(?:₹|rs\.?)?\s*(${RENT_SUM})`,
  "gi",
);
/** What a lease message already says: "5 साल का पट्टा, किराया 10,000", "5 years, 20000 per month". */
export function leaseFacts(text: string): Partial<LeaseTerms> {
  const months = readMonths(text);
  const s = normDigits(text);
  const byMonth = [...s.matchAll(RENT_MONTH)].map((m) => (m[1] ?? m[2])!).find((x) => readRent(x));
  const said = byMonth ? s.slice(s.indexOf(byMonth)) : /(?:किराय[ाे]|किराए|kiraya|kiraye|rent)(.*)$/is.exec(s)?.[1];
  const r = said && /\d{3}|\dk(?![a-z])|हज़ार|हजार|haz|haj|लाख|lakh/i.test(said) ? readRent(said) : null;
  return { ...(months ? { months } : {}), ...(r ?? {}) };
}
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
/** House, "5": a shop on the ground floor with the home above it. */
export const readMixed = (text: string, shop: boolean): boolean => !shop && (bare(text) === "5" || MIXED.test(text));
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
/** "20, 5": the age of each floor, ground first (the last one goes on for the floors above); null when only one age is said. */
export function readAges(text: string, floors: number): number[] | null {
  const t = normDigits(text).replace(/नया|naya|new|नई|nayi/gi, " 0 ");
  const nums = (t.match(/\d{1,3}/g) ?? []).map(Number);
  if (floors < 2 || nums.length < 2 || nums.length > floors || nums.some((n) => n > 150)) return null;
  return Array.from({ length: floors }, (_, i) => nums[Math.min(i, nums.length - 1)]!);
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
/** What the answer is for: a registry when nothing is given. */
export interface DeedFor {
  deed?: GuideDeed | null;
  kin?: boolean | null;
  lease?: LeaseTerms | null;
}
export const DEED_HI: Record<GuideDeed, string> = { gift: "दान पत्र", release: "हक त्याग", lease: "पट्टा" };
const headLine = (entry: GuidelineEntry, d?: DeedFor) =>
  `📋 ${d?.deed ? `${d.deed === "lease" ? "पट्टे" : DEED_HI[d.deed]} के खर्च का अनुमान` : "गाइडलाइन से रजिस्ट्री खर्च का अनुमान"} (${entryDistrictHi(entry)} · ${GUIDELINE_YEAR})`;
const closing = (d?: DeedFor, change?: string) => [GUIDE_DISCLAIMER, ...(change ? [`कुछ बदलकर देखना हो तो बस लिखें, जैसे: ${change}।`] : []), `${d?.deed ? `${d.deed === "lease" ? "पट्टे" : DEED_HI[d.deed]} का` : "नया"} ड्राफ्ट बनवाना हो तो "1" लिखें।`];
/** The roads the calculator knows, by their premium. */
export const ROAD_HI: Record<number, string> = { 20: "ज़िला मार्ग", 50: "राज्य मार्ग", 100: "राष्ट्रीय राजमार्ग" };
const roadHi = (pct: number) => `सड़क प्रीमियम ${pct}%${ROAD_HI[pct] ? ` (${ROAD_HI[pct]})` : ""}`;
/** "सामान्य सड़क" (nothing added) / the premium taken / the row's own rate is for its road. */
const roadNote = (entry: GuidelineEntry, pct: number) => (pct ? roadHi(pct) : rowRoad(entry) ? "सड़क का असर इस पंक्ति की दर में ही है" : "सामान्य सड़क");
/** "11 महीने", "9 साल", "4 साल 6 महीने". */
export const monthsHi = (m: number) => [m >= 12 ? `${Math.floor(m / 12)} साल` : "", m % 12 ? `${m % 12} महीने` : ""].filter(Boolean).join(" ");

/** Every government rate of one guideline row, per square metre (and foot); 0 = not given, left out. */
export function ratesText(entry: GuidelineEntry): string {
  const ft = plotAreaToSqm(1, "sqft");
  const line = (name: string, rate: number) => (rate > 0 ? `${name}: ₹${inr(rate)} (₹${inr(Math.round(rate * ft))}/वर्गफुट)` : null);
  const ha = (name: string, rate: number) => (rate > 0 ? `${name}: ₹${inr(rate)} प्रति हेक्टेयर` : null);
  const some = (head: string, rows: (string | null)[]) => (rows.some(Boolean) ? ["", `*${head}*`, ...rows.filter(Boolean)] : []);
  return [
    `📋 सरकारी रेट (${entryDistrictHi(entry)} · ${GUIDELINE_YEAR})`,
    rowLabel(entry).replace(/ — भूखण्ड.*$/, ""),
    ...some("प्लॉट, प्रति वर्गमीटर", [line("आवासीय", entry.pr), line("व्यावसायिक", entry.pc), line("औद्योगिक", entry.pi)]),
    ...some("मकान (ज़मीन सहित), प्रति वर्गमीटर", [line("RCC", entry.brt), line("RBC", entry.bbt), line("टिनशेड", entry.btt), line("कच्चा / कवेलू", entry.ktt)]),
    ...some("व्यावसायिक भवन (ज़मीन सहित), प्रति वर्गमीटर", [line("दुकान", entry.shop), line("ऑफिस", entry.office), line("गोदाम", entry.godown)]),
    ...some("फ़्लैट, प्रति वर्गमीटर", [line("आवासीय", entry.multi_res), line("दुकान / ऑफिस", entry.multi_com)]),
    ...some("खेती की ज़मीन", [ha("सिंचित", entry.agri_irr), ha("असिंचित", entry.agri_unirr)]),
    "",
    'यहाँ की किसी संपत्ति का पूरा खर्च जानना हो तो नाप लिखें, जैसे: "1500 वर्गफुट प्लॉट"।',
  ].join("\n");
}

/** A lease under a year: fixed amounts, whatever the property. */
export function shortLeaseText(months: number, fees: WaOfficeFees): string {
  const x = leaseDuty({ rent: 0, months }, 0);
  return [
    `📋 ${monthsHi(months)} के पट्टे / किरायानामे का खर्च`,
    `स्टाम्प शुल्क: ₹${inr(x.stamp)}`,
    `पंजीयन शुल्क: ₹${inr(x.registration)}`,
    `*कुल सरकारी खर्च: ₹${inr(x.total)}* (1 साल से कम के पट्टे पर तय)`,
    advocateFees(officeFeeFor("other", null, fees)),
    "",
    ...closing({ deed: "lease" }),
  ].join("\n");
}

/** "9 साल, किराया ₹12,000 महीना, हर साल 5% बढ़ेगा". */
export const leaseHi = (l: Partial<LeaseTerms>) =>
  [monthsHi(l.months ?? 0), ...((l.months ?? 0) >= 12 && l.rent ? [`किराया ₹${inr(Math.round(l.rent))} महीना`] : []), ...(l.risePct ? [`हर ${(l.riseEvery ?? 1) > 1 ? `${l.riseEvery} ` : ""}साल ${l.risePct}% बढ़ेगा`] : [])].join(", ");

/** Stamp, registration and Advocate Fees lines of a gift, release or lease. */
function deedDutyLines(urban: boolean, value: number, fees: WaOfficeFees, d: DeedFor): string[] {
  const fee = advocateFees(officeFeeFor("other", null, fees));
  if (d.deed === "lease") {
    const x = leaseDuty(d.lease!, value);
    return [
      `पट्टा: ${leaseHi(d.lease!)}`,
      `एक साल का ${d.lease!.risePct ? "औसत " : ""}किराया: ₹${inr(x.rent)}`,
      `स्टाम्प शुल्क: ₹${inr(x.stamp)} (${x.base === x.rent ? "साल के किराये" : "गाइडलाइन मूल्य"} का ${x.stampPct}%, क्योंकि वह ${x.base === x.rent ? "गाइडलाइन मूल्य" : "साल के किराये"} से ज़्यादा है${x.stamp === 500 ? "; कम से कम ₹500" : ""})`,
      `पंजीयन शुल्क: ₹${inr(x.registration)} (${x.registration === 1000 ? "कम से कम ₹1,000" : x.stampPct === 5.5 ? "सरकारी स्टाम्प 5% का 3/4" : "स्टाम्प का 3/4"})`,
      `*कुल सरकारी खर्च: ₹${inr(x.total)}*`,
      fee,
    ];
  }
  const deed = d.deed as "gift" | "release";
  const x = kinDeedDuty(deed, value, !!d.kin, urban);
  return [
    `स्टाम्प शुल्क: ₹${inr(x.stamp)} (${x.stampPct}%, ${kinHi(d.kin)}${deed === "gift" ? (urban ? ", नगर निगम / पालिका क्षेत्र" : ", गाँव") : ""}${deed === "release" && x.stamp === 1000 ? "; कम से कम ₹1,000" : ""})`,
    `पंजीयन शुल्क: ₹${inr(x.registration)} (${x.regPct}%)`,
    `*कुल सरकारी खर्च: ₹${inr(x.total)}*`,
    fee,
  ];
}

/** The figures of an answer: guideline value, the government's cost (and when only women buy), Advocate Fees. */
export interface Sum {
  value: number;
  total: number;
  woman: number;
  fee: number | null;
}
/** The whole government cost in each kind of name, as the app shows it. */
const totalsLine = (st: ReturnType<typeof stampDuty>) =>
  `*कुल सरकारी खर्च: पुरुष ₹${inr(st.male.total)} · महिला ₹${inr(st.female.total)} · दोनों (संयुक्त) ₹${inr(st.male.total)}*`;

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
    deed?: DeedFor;
  },
  fees: WaOfficeFees,
): { text: string; value: number; stamp: ReturnType<typeof stampDuty>; sum: Sum } {
  const { entry, area, corner, boundary, amount } = input;
  const use = input.type === "plotCom" ? "com" : input.type === "plotInd" ? "ind" : "res";
  const roadPct = input.roadPct ?? 0;
  const sqm = plotAreaToSqm(area.value, area.unit);
  const r = plotValue({ entry, areaSqm: sqm, use, corner, foundation: boundary, roadPct });
  const value = rupees(r.value);
  const d = dutyLines(entry, r.value, amount, fees, input.deed);
  const lines = [
    headLine(entry, input.deed),
    `पंक्ति: ${rowLabel(entry).replace(/ — भूखण्ड.*$/, "")}`,
    `दर: ₹${inr(r.baseRate)} प्रति वर्गमीटर (${use === "com" ? "व्यावसायिक" : use === "ind" ? "औद्योगिक" : "आवासीय"} भूखण्ड)${roadPct ? ` + ${roadHi(roadPct)}` : ""}${corner ? " + कॉर्नर 10%" : ""}${boundary ? " + बाउंड्री वॉल/नींव 10%" : ""}${corner || boundary || roadPct ? ` = ₹${inr(Math.round(r.rate))}` : ""}`,
    `क्षेत्रफल: ${area.value} ${area.unit === "sqft" ? "वर्गफुट" : "वर्गमीटर"}${area.unit === "sqft" ? ` = ${+sqm.toFixed(2)} वर्गमीटर` : ""}`,
    `गाइडलाइन मूल्य: ₹${inr(value)}`,
    ...d.lines,
    "",
    `मान्यता: ${roadNote(entry, roadPct)}${corner ? "" : "; कॉर्नर नहीं"}${boundary ? "" : "; बाउंड्री वॉल / नींव नहीं"}।`,
    ...closing(input.deed, '"कॉर्नर है" या "NH पर है"'),
  ];
  return { text: lines.join("\n"), value, stamp: d.stamp, sum: d.sum };
}

const UNIT_HI: Record<AgriUnit, string> = { hect: "हेक्टेयर", acre: "एकड़", bigha_p: "बीघा (पक्का)", bigha_k: "बीघा (कच्चा)", sqm: "वर्गमीटर" };

/** Stamp, registration and office-fee lines on a guideline value (same as for a plot). */
function dutyLines(entry: GuidelineEntry, valueRaw: number, amount: number | null, fees: WaOfficeFees, deed?: DeedFor): { lines: string[]; stamp: ReturnType<typeof stampDuty>; sum: Sum } {
  const value = rupees(valueRaw);
  if (deed?.deed) {
    const total = deed.deed === "lease" ? leaseDuty(deed.lease!, value).total : kinDeedDuty(deed.deed, value, !!deed.kin, isNigamArea(entry)).total;
    return { lines: deedDutyLines(isNigamArea(entry), value, fees, deed), stamp: stampDuty(valueRaw, entry, 0), sum: { value, total, woman: total, fee: officeFeeFor("other", null, fees) } };
  }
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
  lines.push(totalsLine(st), advocateFees(fee));
  const warn = underValueWarning(amount, value);
  if (warn) lines.push("", warn);
  return { lines, stamp: st, sum: { value, total: st.male.total, woman: st.female.total, fee } };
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
    deed?: DeedFor;
  },
  fees: WaOfficeFees,
): { text: string; value: number; sum: Sum } | null {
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
  const d = dutyLines(entry, r.total, amount, fees, input.deed);
  const sameRate = (entry.agri_irr || 0) === (entry.agri_unirr || 0);
  const kind =
    diverted === "no"
      ? `खेती की ज़मीन (${sameRate ? "इस पंक्ति में सिंचित / असिंचित की दर एक ही है" : irrigated ? "सिंचित" : "असिंचित"})`
      : `डायवर्टेड ज़मीन (${diverted === "com" ? "व्यावसायिक" : diverted === "ind" ? "औद्योगिक" : "आवासीय"})`;
  const lines = [
    headLine(entry, input.deed),
    `पंक्ति: ${rowLabel(entry).replace(/ — भूखण्ड.*$/, "")}`,
    `प्रकार: ${kind}`,
    `रकबा: ${area.value} ${UNIT_HI[area.unit]}${area.unit === "sqm" ? "" : ` = ${+sqm.toFixed(2)} वर्गमीटर`}`,
    "गणना:",
    ...r.lines.map(breakdownLine),
    `गाइडलाइन मूल्य: ₹${inr(value)}`,
    ...d.lines,
    "",
    input.deed?.deed ? `मान्यता: ${roadNote(entry, roadPct)}।` : `मान्यता: विक्रेता ${sellers} और क्रेता ${buyers}${input.parties ? "" : " (अलग-अलग खाते वाले ज़्यादा विक्रेता / परिवार से बाहर के ज़्यादा क्रेता हों तो गणना बदलेगी)"}; ${roadNote(entry, roadPct)}।`,
    ...closing(input.deed, '"असिंचित है" या "NH पर है"'),
  ];
  return { text: lines.join("\n"), value, sum: d.sum };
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
  if (!g.deed && !g.parties && zone && zoneThreshold(zone) > 0 && sqm > zoneThreshold(zone)) return { state: { ...g, step: "PARTIES" }, replies: [GUIDE_ASK_PARTIES] };
  const ask = lastAsks(g, entry);
  if (ask) return ask;
  const a = agriAnswer({ entry, area: g.agriArea, diverted: g.diverted, irrigated: g.irrigated ?? true, amount: g.amount, parties: g.parties, roadPct: roadOf(g, entry), deed: deedFor(g) }, fees);
  if (!a) return { state: null, replies: [`इस पंक्ति का क्षेत्र (नगर निगम / ग्रामीण) तालिका से तय नहीं हो पाया, इसलिए अनुमान नहीं दिया जा रहा। ${GUIDE_PDF_HINT}`], outcome: "unsupported-type" };
  return { state: null, replies: [a.text], outcome: "answered", sum: a.sum };
}

/**
 * A flat by flatValue: residential at the multi-storey rate, less 5 / 10 / 15% on the
 * 1st / 2nd / 3rd+ floor without a lift; where the row has no flat rate, the RCC building
 * rate × 80 / 75 / 70 / 65% (उपबंध 2.1(4)); commercial (office / shop in a complex) at the
 * commercial multi-storey rate on the ground floor.
 */
export function flatAnswer(
  input: { entry: GuidelineEntry; area: { value: number; unit: "sqft" | "sqm" }; commercial: boolean; floor: number; lift: boolean; amount: number | null; deed?: DeedFor },
  fees: WaOfficeFees,
): { text: string; value: number; sum: Sum } | null {
  const { entry, area, commercial, floor, lift, amount } = input;
  const sqm = plotAreaToSqm(area.value, area.unit);
  const comFactor =
    floor === -1 ? COMMERCIAL_FLAT_FACTORS.mezzanine : floor === 0 ? COMMERCIAL_FLAT_FACTORS.ground : floor === 1 ? COMMERCIAL_FLAT_FACTORS.first : floor === 2 ? COMMERCIAL_FLAT_FACTORS.second : COMMERCIAL_FLAT_FACTORS.thirdUp;
  const r = flatValue({ entry, areaSqm: sqm, commercial, floorIdx: Math.max(0, floor), lift, commercialFloorFactor: commercial ? comFactor : undefined });
  if (!r.baseRate) return null;
  const value = rupees(r.value);
  const d = dutyLines(entry, r.value, amount, fees, input.deed);
  const floorHi = floor === -1 ? "मेज़ानाइन / लोअर-अपर ग्राउंड" : floor === 0 ? "भूतल" : floor >= 3 ? "तीसरी या ऊपर की मंज़िल" : `${floor} मंज़िल`;
  const lines = [
    headLine(entry, input.deed),
    `पंक्ति: ${rowLabel(entry).replace(/ — भूखण्ड.*$/, "")}`,
    `प्रकार: फ़्लैट (${commercial ? "व्यावसायिक" : "आवासीय"}), ${floorHi}${commercial ? "" : lift ? ", लिफ्ट है" : ", लिफ्ट नहीं"}`,
    `दर: ₹${inr(r.baseRate)} प्रति वर्गमीटर${!commercial && !(entry.multi_res > 0) ? " (फ़्लैट की अलग दर नहीं, RCC भवन दर)" : ""}${r.floorFactor !== 1 ? ` × ${r.floorFactor} (${!commercial && !(entry.multi_res > 0) ? "उपबंध 2.1(4)" : "मंज़िल"}) = ₹${inr(Math.round(r.rate))}` : ""}`,
    `क्षेत्रफल: ${area.value} ${area.unit === "sqft" ? "वर्गफुट" : "वर्गमीटर"}${area.unit === "sqft" ? ` = ${+sqm.toFixed(2)} वर्गमीटर` : ""}`,
    `गाइडलाइन मूल्य: ₹${inr(value)}`,
    ...d.lines,
    "",
    ...closing(input.deed, '"दूसरी मंज़िल" या "1200 वर्गफुट"'),
  ];
  return { text: lines.join("\n"), value, sum: d.sum };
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
  input: {
    entry: GuidelineEntry;
    shop: boolean;
    plot: { value: number; unit: "sqft" | "sqm" };
    corner: boolean;
    kind: ConstructionKind;
    floorAreas: number[];
    age: number;
    amount: number | null;
    roadPct?: number | null;
    /** A shop on the ground floor and the home above it: the land at the commercial rate. */
    mixed?: boolean | null;
    /** The floors' own ages, ground first, when they are not of one age. */
    ages?: number[] | null;
    /** Every floor in full: used instead of kind / floorAreas / age. */
    plan?: BuildingFloor[] | null;
    deed?: DeedFor;
  },
  fees: WaOfficeFees,
): { text: string; value: number; sum: Sum } | null {
  const { entry, shop, plot, corner, kind, floorAreas, age, amount } = input;
  const mixed = !shop && !!input.mixed;
  const roadPct = input.roadPct ?? 0;
  const nr = netRates(entry);
  if (!input.plan && (mixed ? !nr.shop || (floorAreas.length > 1 && !nr[kind]) : !nr[kind])) return null;
  const plotSqm = plotAreaToSqm(plot.value, plot.unit);
  const floors: BuildingFloor[] = input.plan ?? floorAreas.map((a, i) => ({ age: input.ages?.[i] ?? age, parts: { [mixed && i === 0 ? "shop" : kind]: a } }));
  const r = buildingValue({ entry, plotSqm, corner, roadPct, rescom: shop || mixed, floors });
  const value = rupees(r.total);
  const d = dutyLines(entry, r.total, amount, fees, input.deed);
  const oneAge = floors.every((f) => f.age === floors[0]!.age);
  const kinds = new Set(r.floors.flatMap((f) => f.parts.map((x) => x.kind)));
  const old = (years: number) => `${years ? `${years} साल पुराना` : "नया"}${depr(years) ? ` (अवक्षयण ${depr(years)}%)` : ""}`;
  const lines = [
    headLine(entry, input.deed),
    `पंक्ति: ${rowLabel(entry).replace(/ — भूखण्ड.*$/, "")}`,
    `प्रकार: ${shop ? "व्यावसायिक भवन" : mixed ? "नीचे दुकान, ऊपर मकान" : "मकान / डुप्लेक्स"} — ${input.plan ? [...kinds].map((k) => KIND_HI[k]).join(" + ") : KIND_HI[kind]}${oneAge ? `, ${old(floors[0]!.age)}` : ""}`,
    "गणना:",
    !plotSqm ? "• सिर्फ़ निर्माण, ज़मीन नहीं" : `• भूखण्ड: ${plot.value} ${plot.unit === "sqft" ? `वर्गफुट (${+plotSqm.toFixed(2)} वर्गमीटर)` : "वर्गमीटर"} × ₹${inr(Math.round(r.plotRate))} (${shop || mixed ? "व्यावसायिक" : "आवासीय"} भूखण्ड दर${roadPct ? ` + ${roadHi(roadPct)}` : ""}${corner ? " + कॉर्नर 10%" : ""}) = ₹${inr(Math.round(r.plotValue))}`,
    ...r.floors.flatMap((f) =>
      f.parts.map(
        (x) =>
          `• ${FLOOR_HI(f.idx)}${kinds.size > 1 ? ` (${KIND_HI[x.kind]})` : ""}: ${+x.area.toFixed(2)} वर्गमीटर × ₹${inr(Math.round(x.rate))} (निर्माण दर × ${Math.round(x.ff * 100)}%${f.dp ? ` − ${f.dp}%` : ""}) = ₹${inr(Math.round(x.value))}${oneAge ? "" : `, ${old(floors[f.idx]!.age)}`}`,
      ),
    ),
    `गाइडलाइन मूल्य: ₹${inr(value)}`,
    ...d.lines,
    "",
    `मान्यता: ${mixed ? "ज़मीन व्यावसायिक दर पर; " : ""}${input.plan ? "" : `${mixed ? "" : "पूरा निर्माण एक ही प्रकार का; "}${floors.length > 1 && oneAge ? "सब मंज़िलें एक ही उम्र की; " : ""}`}${roadNote(entry, roadPct)}।`,
    ...closing(input.deed, '"10 साल पुराना" या "कॉर्नर है"'),
  ];
  return { text: lines.join("\n"), value, sum: d.sum };
}

/**
 * Which road: asked where a highway changes the value -- a village or farm land, or "हाईवे पर" said -- unless the
 * customer named the road or the row's own rate is for (or away from) one. In a numbered ward the normal road is
 * taken, said so in the answer, and "NH पर है" changes it.
 */
const askRoad = (g: GuideState, entry: GuidelineEntry): GuideTurn | null =>
  g.road == null && g.roadPct == null && !rowRoad(entry) && (g.nearRoad || g.type === "agri" || !wardOf(entry)) ? { state: { ...g, step: "ROAD" }, replies: [GUIDE_ASK_ROAD] } : null;
const roadOf = (g: GuideState, entry: GuidelineEntry): number => g.roadPct ?? (rowRoad(entry) ? 0 : (g.road ?? 0));
const SIZE_HI: Record<"sqft" | "sqm", string> = { sqft: "वर्गफुट", sqm: "वर्गमीटर" };
/** The property in one line, for the short answer and the staff's note: "प्लॉट, 1500 वर्गफुट, कॉर्नर, राष्ट्रीय राजमार्ग". */
export function propertyHi(g: GuideState, entry: GuidelineEntry): string {
  const out: string[] = [];
  const size = (a: { value: number; unit: "sqft" | "sqm" }) => `${inr(Math.floor(a.value))}${a.value % 1 ? String(+(a.value % 1).toFixed(2)).slice(1) : ""} ${SIZE_HI[a.unit]}`;
  if (g.type === "agri") {
    out.push(g.diverted && g.diverted !== "no" ? `डायवर्टेड ज़मीन (${g.diverted === "com" ? "व्यावसायिक" : g.diverted === "ind" ? "औद्योगिक" : "आवासीय"})` : "खेती की ज़मीन");
    if (g.agriArea) out.push(`${g.agriArea.value} ${UNIT_HI[g.agriArea.unit]}`);
    if (!g.diverted || g.diverted === "no") out.push(g.irrigated === false ? "असिंचित" : "सिंचित");
    if (g.parties && (g.parties.sellers > 1 || g.parties.buyers > 1)) out.push(`विक्रेता ${g.parties.sellers}, क्रेता ${g.parties.buyers}`);
  } else if (g.type === "flat") {
    out.push(g.flatCom ? "कॉम्प्लेक्स में दुकान / ऑफिस" : "फ़्लैट");
    if (g.area) out.push(size(g.area));
    if (g.floor != null) out.push(g.floor === -1 ? "मेज़ानाइन" : FLOOR_HI(g.floor));
    if (!g.flatCom && g.floor && g.lift != null) out.push(g.lift ? "लिफ्ट है" : "लिफ्ट नहीं");
  } else if (g.type === "house" || g.type === "shop") {
    const sqm = g.plan ? g.plan.map((f) => Object.values(f.parts).reduce((a, b) => a + (b ?? 0), 0)) : (g.floorAreas ?? []);
    out.push(g.type === "shop" ? "दुकान / व्यावसायिक भवन" : g.mixed ? "नीचे दुकान, ऊपर मकान" : "मकान");
    if (g.area) out.push(g.area.value ? `प्लॉट ${size(g.area)}` : "सिर्फ़ निर्माण");
    const built = sqm.reduce((a, b) => a + b, 0);
    if (built) out.push(`${sqm.length} मंज़िल, निर्माण ${inr(Math.round(g.area?.unit === "sqm" ? built : built / plotAreaToSqm(1, "sqft")))} ${SIZE_HI[g.area?.unit ?? "sqft"]}`);
    if (g.corner) out.push("कॉर्नर");
  } else {
    out.push(g.type === "plotCom" ? "व्यावसायिक प्लॉट" : g.type === "plotInd" ? "औद्योगिक प्लॉट" : "प्लॉट");
    if (g.area) out.push(size(g.area));
    if (g.corner) out.push("कॉर्नर");
    if (g.boundary) out.push("नींव / बाउंड्री");
  }
  const road = g.type === "flat" ? 0 : roadOf(g, entry);
  if (road) out.push(ROAD_HI[road] ?? `सड़क ${road}%`);
  return out.join(", ");
}
const askKin = (g: GuideState): GuideTurn | null =>
  (g.deed === "gift" || g.deed === "release") && g.kin == null ? { state: { ...g, step: "KIN" }, replies: [GUIDE_ASK_KIN[g.deed]] } : null;
/** The last questions, the same for every kind of property: the road, to whom (gift / release), the deal amount (registry). */
const lastAsks = (g: GuideState, entry: GuidelineEntry, land = true): GuideTurn | null => (land ? askRoad(g, entry) : null) ?? askKin(g) ?? askAmount(g);
const deedFor = (g: GuideState): DeedFor => ({ deed: g.deed, kin: g.kin, lease: g.deed === "lease" ? (g.lease as LeaseTerms) : null });

/** House / shop: plot area, corner, construction kind, floors, age. */
function buildingNext(g: GuideState, fees: WaOfficeFees, data: GuidelineEntry[]): GuideTurn {
  const entry = data.find((e) => e.sno === g.sno)!;
  const shop = g.type === "shop";
  if (!g.area) return { state: { ...g, step: "AREA" }, replies: [GUIDE_ASK_HOUSE_PLOT] };
  if (g.corner == null) return { state: { ...g, step: "CORNER" }, replies: [GUIDE_ASK_CORNER] };
  if (!g.plan && !g.buildKind) return { state: { ...g, step: "BUILD_KIND" }, replies: [shop ? GUIDE_ASK_SHOP_KIND : GUIDE_ASK_HOUSE_KIND] };
  if (!g.plan && !g.floorAreas?.length) return { state: { ...g, step: "FLOORS" }, replies: [GUIDE_ASK_FLOORS] };
  if (!g.plan && g.age == null) return { state: { ...g, step: "AGE" }, replies: [g.floorAreas!.length > 1 ? GUIDE_ASK_AGES : GUIDE_ASK_AGE] };
  const ask = lastAsks(g, entry);
  if (ask) return ask;
  const a = buildingAnswer(
    { entry, shop, plot: g.area, corner: g.corner, kind: g.buildKind ?? "rcc", floorAreas: g.floorAreas ?? [], age: g.age ?? 0, ages: g.ages, plan: g.plan, mixed: g.mixed, amount: g.amount, roadPct: roadOf(g, entry), deed: deedFor(g) },
    fees,
  );
  if (!a) return { state: null, replies: [`इस पंक्ति में ${g.mixed && !netRates(entry).shop ? KIND_HI.shop : KIND_HI[g.buildKind ?? "rcc"]} निर्माण की दर नहीं है, इसलिए अनुमान नहीं दिया जा रहा। ${GUIDE_PDF_HINT}`], outcome: "not-found" };
  return { state: null, replies: [a.text], outcome: "answered", sum: a.sum };
}

/** Flat: area, residential / commercial, floor, lift (residential above the ground floor). */
function flatNext(g: GuideState, fees: WaOfficeFees, data: GuidelineEntry[]): GuideTurn {
  const entry = data.find((e) => e.sno === g.sno)!;
  if (!g.area) return { state: { ...g, step: "AREA" }, replies: [GUIDE_ASK_FLAT_AREA] };
  if (g.flatCom == null) return { state: { ...g, step: "FLAT_USE" }, replies: [GUIDE_ASK_FLAT_USE] };
  if (g.floor == null || (g.floor === -1 && !g.flatCom)) return { state: { ...g, step: "FLOOR", floor: null }, replies: [g.flatCom ? GUIDE_ASK_FLOOR_COM : GUIDE_ASK_FLOOR] };
  if (!g.flatCom && g.floor > 0 && g.lift == null) return { state: { ...g, step: "LIFT" }, replies: [GUIDE_ASK_LIFT] };
  const ask = lastAsks(g, entry, false);
  if (ask) return ask;
  const a = flatAnswer({ entry, area: g.area, commercial: !!g.flatCom, floor: g.floor, lift: !!g.lift, amount: g.amount, deed: deedFor(g) }, fees);
  if (!a) return { state: null, replies: [`इस पंक्ति में ${g.flatCom ? "व्यावसायिक" : "आवासीय"} फ़्लैट की दर नहीं है, इसलिए अनुमान नहीं दिया जा रहा। ${GUIDE_PDF_HINT}`], outcome: "not-found" };
  return { state: null, replies: [a.text], outcome: "answered", sum: a.sum };
}

// ---------- the conversation ----------
export interface GuideTurn {
  /** null = the guideline conversation is over. */
  state: GuideState | null;
  replies: string[];
  /** Why it ended without a value (for the log). */
  outcome?: "answered" | "not-found" | "unsupported-type";
  /** After an answer: its figures. */
  sum?: Sum;
  /** After an answer: the property as it was worked out, for "कॉर्नर हो तो?" (guideAgain). */
  done?: GuideState;
  /** The place was not found: everything else already said, for its other spelling or district. */
  missed?: GuideState;
}

export const GUIDE_ASK_AMOUNT =
  'सौदा (रजिस्ट्री) कितनी राशि में हो रहा है? जैसे "25 लाख"।\nपता न हो, या रजिस्ट्री गाइडलाइन पर ही होनी है, तो "नहीं" लिखें।';

/** Like the office calculator's "registry amount" box: asked once, after the property is fully described. */
const askAmount = (g: GuideState): GuideTurn | null =>
  g.forCost && !g.deed && g.amount == null && !g.amountAsked ? { state: { ...g, step: "AMOUNT" }, replies: [GUIDE_ASK_AMOUNT] } : null;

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
    road: g.road ?? f.road,
    ...(f.nearRoad ? { nearRoad: true } : {}),
    ...(f.mixed && !g.buildKind && g.mixed == null ? { mixed: true, buildKind: "rcc" as const, type: g.type === "shop" || !g.type ? ("house" as const) : g.type } : {}),
  };
}

const NOT_A_PLACE = /(^|\s)(?:फ़?्लैट|फ्लैट|भूखंड|भूखण्ड|प्लाट|खेती|खेत|कृषि|भूमि|kheti|khet|krishi|bhumi|zamin|सिंचित|असिंचित|sinchit|asinchit|आवासीय|व्यावसायिक|व्यवसायिक|कमर्शियल|औद्योगिक|commercial|residential|industrial|awasiy|ऑफिस|office|शोरूम|showroom|गोदाम|godown|डुप्लेक्स|duplex|सरकारी|sarkari|हाई\s?वे|हाइवे|high\s?way|hiway|haiwe|haive|मेन|main|मुख्य|mukhya|रोड|road|सड़क|sadak|मार्ग|marg|बा[यई]पास|bypass|by\s?pass|baipas|किनारे|kinare)(?=\s|$)/gi;
/** The place's name without "हाईवे", "main road", "फ्लैट", "सरकारी" ...; null when nothing is taken out or left. */
export function plainPlace(name: string): string | null {
  const out = name.replace(NOT_A_PLACE, " ").replace(NOT_A_PLACE, " ").replace(/\s+/g, " ").trim();
  return out.length >= 3 && out !== name.trim() ? out : null;
}

/** The property without its place. */
const placeless = (g: GuideState): GuideState => ({ ...g, step: "NAME", name: null, ward: null, district: null, districtOptions: null, options: undefined, sno: null });
/** A village whose name is an everyday word ("Pati", "Diya", "मेरा"), as the whole answer to "which place?". */
const nameOnly = (n: string) => n.normalize("NFC").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z\u0900-\u097f]+/g, " ").trim();
const villageNamed = (said: string, data: GuidelineEntry[]): string | null => {
  const raw = nameOnly(said);
  return raw && data.some((e) => nameOnly(e.hi) === raw || nameOnly(e.en) === raw) ? raw : null;
};

/** The next question, or the answer when everything is known. */
export function guideNext(g: GuideState, fees: WaOfficeFees, given?: GuidelineEntry[]): GuideTurn {
  const t = nextTurn(g, fees, given);
  return t.outcome === "answered" && !t.done ? { ...t, done: g } : t;
}
function nextTurn(g: GuideState, fees: WaOfficeFees, given?: GuidelineEntry[]): GuideTurn {
  if (g.deed === "lease") {
    if (!g.lease?.months) return { state: { ...g, step: "LEASE_TIME" }, replies: [GUIDE_ASK_LEASE_TIME] };
    if (g.lease.months < 12) {
      const total = leaseDuty({ rent: 0, months: g.lease.months }, 0).total;
      return { state: null, replies: [shortLeaseText(g.lease.months, fees)], outcome: "answered", sum: { value: 0, total, woman: total, fee: officeFeeFor("other", null, fees) } };
    }
    if (!g.lease.rent) return { state: { ...g, step: "LEASE_RENT" }, replies: [GUIDE_ASK_LEASE_RENT] };
  }
  if (g.deed && g.paper) {
    const head = `📋 ${g.deed === "lease" ? "पट्टे" : DEED_HI[g.deed]} के खर्च का अनुमान`;
    return (
      askKin(g) ?? {
        state: null,
        replies: [[head, `गाइडलाइन मूल्य (आपकी रजिस्ट्री से): ₹${inr(g.paper.value)}`, ...deedDutyLines(g.paper.urban, g.paper.value, fees, deedFor(g)), "", ...closing(deedFor(g))].join("\n")],
        outcome: "answered",
      }
    );
  }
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
    // Only "colony" or "मेरी कॉलोनी" said: which one is asked ("अपना नगर" is a name where a table has it).
    const said = words(g.name);
    const nameless = said.every((w) => PLACE_WORD.test(w)) || (said.every((w) => PLACE_WORD.test(w) || !keep(w)) && (!!given || !!g.district || !scanDistricts(said, g.ward ?? null).length));
    if (!rows.length && nameless) return guideNext({ ...g, name: null }, fees, given);
    // A wrong ward ("kampoo ward 44"): the name's rows in its own wards, said so.
    if (!rows.length && g.ward) {
      const any = guideRows(g.name, null, data);
      if (any.length) {
        const t = guideNext({ ...g, ward: null }, fees, given);
        return { ...t, replies: [`वार्ड ${g.ward} में "${g.name}" नहीं मिला; दूसरे वार्डों में मिला।\n${t.replies[0]}`, ...t.replies.slice(1)] };
      }
    }
    // "सुदामापुरी हाईवे", "फ्लैट सुदामापुरी": no such row, but the place without the road's or property's word is there.
    if (!rows.length) {
      const plain = plainPlace(g.name);
      if (plain && guideRows(plain, g.ward ?? null, data).length) return guideNext({ ...g, name: plain }, fees, given);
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
        return { state: null, replies: [notFoundText(g.name, g.ward ?? null, "all")], outcome: "not-found", missed: placeless(g) };
      }
      return { state: null, replies: [notFoundText(g.name, g.ward ?? null, g.district)], outcome: "not-found", missed: placeless(g) };
    }
    // Too many to list: ask the ward. But when a village (no ward) is among 10-15 rows, list the best 9
    // instead -- a ward question can never reach the village (07-12: "dongarpur" after 72 villages were added).
    const village = rows.slice(0, 3).some((e) => !wardOf(e)); // a best match, not a far sound-alike
    if (!g.ward && rows.length > (village ? 15 : 9)) return { state: { ...g, step: "WARD" }, replies: [wardAskText(rows)] };
    const shown = rows.slice(0, 9);
    const more = rows.length > 9 ? `\n(${rows.length - 9} और पंक्तियाँ हैं — आपकी वाली न दिखे तो वार्ड नंबर लिखें, जैसे: वार्ड ${Number(wardOf(rows[9]!)) || 60})` : "";
    return { state: { ...g, step: "PICK", options: shown.map((e) => e.sno) }, replies: [pickText(shown) + more] };
  }
  // "सुदामापुरी का रेट क्या है": every rate of the place; its size said next goes on to the value.
  if (g.rates && !g.type) return { state: null, replies: [ratesText(data.find((e) => e.sno === g.sno)!)], outcome: "answered", done: { ...g, rates: null } };
  if (!g.type) return { state: { ...g, step: "TYPE" }, replies: [g.forCost || g.deed ? GUIDE_ASK_TYPE : `${GUIDE_ASK_TYPE}\n8. ${ALL_RATES}`] };
  if (g.type === "agri") return agriNext(g, fees, data);
  if (g.type === "flat") return flatNext(g, fees, data);
  if (g.type === "house" || g.type === "shop") return buildingNext(g, fees, data);
  if (!g.area) return { state: { ...g, step: "AREA" }, replies: [GUIDE_ASK_AREA] };
  if (g.corner == null) return { state: { ...g, step: "CORNER" }, replies: [GUIDE_ASK_CORNER] };
  if (g.boundary == null) return { state: { ...g, step: "BOUNDARY" }, replies: [GUIDE_ASK_BOUNDARY] };
  const entry = data.find((e) => e.sno === g.sno)!;
  const ask = lastAsks(g, entry);
  if (ask) return ask;
  const a = guideAnswer({ entry, type: g.type as "plotRes" | "plotCom" | "plotInd", area: g.area, corner: g.corner, boundary: g.boundary, amount: g.amount, roadPct: roadOf(g, entry), deed: deedFor(g) }, fees);
  return { state: null, replies: [a.text], outcome: "answered", sum: a.sum };
}

/** Every word a change may hold; one word more ("office kab khulta hai") and it is a new message. */
const CHANGE_WORDS = new Set(
  (
    // joining words
    "अगर यदि मान मानो लो हो होता होती तो फिर अब भी वही उसी इसी इसका इसकी इसको इसमें उसका ये यह वो वह करके करो करें दें दे देना देंगे देखो देखना दिखाओ रखो कर दो बदलो है हैं था में पर पे का की के को से नहीं नही ना और या एक जी सर भैया " +
    "कितना कितनी कितने लगेगा लगेगी लगेंगे होगा होगी बताओ बताइए बता खर्च खर्चा शुल्क स्टाम्प कुल दर रेट गाइडलाइन रजिस्ट्री सौदा सौदे राशि रकम कीमत रुपये रुपए मूल्य वाला वाली वाले बना बनी बने " +
    "agar yadi maan lo ho hota hoti to toh fir phir ab bhi wahi usi isi iska iski isko isme uska ye yeh wo woh karke karo karen kare den de dena denge dekho dekhna dikhao rakho kar do badlo hai h hain tha me mein mai m par pe ka ki ke ko se nahi nahin nhi na aur or ya ek ji sir bhaiya " +
    "kitna kitni kitne lagega lagegi lagenge hoga hogi batao bataiye bata kharch kharcha cost fees stamp duty total rate guideline registry sauda saude deal rashi rakam amount price keemat kimat rupaye rupay rs inr wala wali wale bana bani bane if then what suppose for the is in on of same with and not no " +
    // the property
    "प्लॉट प्लाट भूखंड भूखण्ड खाली मकान घर कोठी दुकान शोरूम ऑफिस गोदाम फ्लैट अपार्टमेंट खेती खेत कृषि ज़मीन जमीन भूमि आवासीय व्यावसायिक व्यवसायिक कमर्शियल औद्योगिक " +
    "plot khali makan makaan ghar house kothi dukan dukaan shop showroom office godown flat apartment kheti khet krishi zameen jameen jamin residential commercial industrial awasiy " +
    "वर्गफुट वर्ग फुट फीट फ़ीट मीटर वर्गमीटर हेक्टेयर एकड़ बीघा पक्का कच्चा sqft sqfeet sq ft feet foot square meter metre sqm mtr hectare hect acre bigha beegha pakka kaccha kachcha x by " +
    "कॉर्नर कोर्नर कार्नर बाउंड्री बाउन्ड्री बाउंड्रीवाल वॉल वाल नींव नीव भरी भरा चारदीवारी corner kornar boundary baundri wall wal foundation neev bhari bhara " +
    "सामान्य सड़क रोड मार्ग हाईवे हाइवे बायपास बाईपास किनारे ज़िला जिला राज्य राष्ट्रीय राजमार्ग मुख्य मेन नेशनल स्टेट एनएच एसएच samanya normal sadak road marg highway bypass kinare zila jila state national main mukhya nh sh " +
    "साल वर्ष पुराना पुरानी पुराने नया नई saal sal varsh year years yr old purana purani naya nayi new मंज़िल मंजिल मंज़िला मंजिला पहली दूसरी तीसरी चौथी हर प्रत्येक भूतल ग्राउंड ऊपर नीचे लिफ्ट manzil manjil floor floors first second third ground each har every upar niche neeche lift bina बिना " +
    "सिंचित असिंचित डायवर्टेड डायवर्सन sinchit asinchit irrigated unirrigated diverted diversion rcc rbc आरसीसी टिनशेड tin shed " +
    "लाख हज़ार हजार करोड़ करोड lakh lakhs lac lacs hazar hajar hazaar crore cr k " +
    // to whom, and a lease's own
    "खून रिश्ते रिश्तेदार परिवार किसी बाहर दूसरे दोस्त भाई बहन बेटा बेटे बेटी पुत्र पुत्री माता पिता माँ मां पापा पोता पोती नाती नातिन पति पत्नी बीवी बहू बच्चे बच्चों दामाद भाभी चाचा मामा भतीजा भतीजे भांजा भांजे ससुर सास अंदर khoon khun rishte rishtedar parivar family kisi bahar dusre doosre dost friend bhai bahan behan beta bete beti putra putri mata pita maa papa pota poti nati natin pati patni biwi bivi wife husband bahu bacche bachhe bacho damad bhabhi chacha mama bhatija bhatije bhanja bhanje sasur saas andar son daughter brother sister blood relation other " +
    "दूँ दूं करूँ करूं dein doon dun du karu karun दान हक हक़ त्याग पत्र पट्टा पट्टे लीज लीज़ किरायानामा dan daan gift hak haq tyag release patra deed patta patte lease kirayanama " +
    "किराया किराये किराए महीना महीने माह सालाना बढ़ेगा बढ़े बढ़ोतरी प्रतिशत kiraya kiraye rent mahina mahine month months monthly yearly salana badhega badhe percent"
  )
    .normalize("NFC")
    .split(" "),
);
const FILLER = /(?<![a-z\u0900-\u097f])(?:अगर|यदि|मान\s*लो|हो|होता|तो|फिर|अब|भी|वही|उसी|इसी|करके|करो|देखो|देखना|दिखाओ|रखो|कर\s*दो|बदलो|agar|yadi|maan\s*lo|ho|hota|to|toh|if|fir|phir|ab|bhi|wahi|usi|isi|same|karke|karo|dekho|dekhna|dikhao|rakho|kar\s*do|badlo|then|what|suppose)(?![a-z\u0900-\u097f])/gi;
/**
 * After the answer, the same property with something changed: "कॉर्नर है", "NH पर हो तो", "1800 वर्गफुट",
 * "40 लाख में", "20 साल पुराना", "भाई को" -- like changing one box of the calculator. Null = a new message
 * (another place, or nothing to change).
 */
export function guideAgain(g: GuideState, text: string, fees: WaOfficeFees, given?: GuidelineEntry[]): GuideTurn | null {
  const known = normDigits(text).normalize("NFC").toLowerCase().match(/[a-z]+|[\u0900-\u097f]+/g) ?? [];
  if (known.some((w) => !CHANGE_WORDS.has(w))) return null;
  const said = text.replace(FILLER, " ");
  const f = guideFacts(said);
  const n: Partial<GuideState> = {};
  const building = g.type === "house" || g.type === "shop";
  const years = readMonths(said);
  if (f.type && f.type !== g.type && !(g.type && f.type === "plotRes" && g.type.startsWith("plot"))) Object.assign(n, { type: f.type, buildKind: null, mixed: null, floorAreas: null, age: null, ages: null, plan: null });
  if (f.mixed) Object.assign(n, { type: "house", buildKind: "rcc", mixed: true, plan: null, floorAreas: n.type ? null : g.floorAreas });
  const floors = building && /मंज़?ि?ल|मंजिल|manzil|manjil|floor/i.test(said) ? readFloors(said, g.area?.unit ?? "sqft") : null;
  if (floors) Object.assign(n, { floorAreas: floors, ages: null, plan: null, buildKind: g.buildKind ?? "rcc", age: g.age ?? g.plan?.[0]?.age ?? null });
  else if (g.type === "agri" && !n.type) {
    const a: AgriArea | null = f.agriArea ?? (f.area ? { value: plotAreaToSqm(f.area.value, f.area.unit), unit: "sqm" } : null);
    if (a) n.agriArea = a;
  } else if (f.area) n.area = f.area;
  if (f.corner != null) n.corner = f.corner;
  if (f.boundary != null) n.boundary = f.boundary;
  if (g.type === "agri" && f.irrigated != null) n.irrigated = f.irrigated;
  if (g.type === "agri" && f.diverted) n.diverted = f.diverted;
  const road = f.road ?? f.roadPct ?? (/सामान्य\s*(?:सड़क|रोड)|normal\s*road|samanya\s*(?:sadak|road)/i.test(said) ? 0 : ROAD_NAMED.test(said) ? readRoad(said) : null);
  if (road != null) Object.assign(n, { road, roadPct: null });
  if (building && years && years % 12 === 0 && (g.deed !== "lease" || /पुरान|puran|old/i.test(said))) Object.assign(n, { age: years / 12, ages: null, plan: g.plan ? g.plan.map((x) => ({ ...x, age: years / 12 })) : null });
  if (g.type === "flat") {
    const fl = /मंज़?ि?ल|मंजिल|manzil|manjil|floor|भूतल|ग्राउंड|ground/i.test(said) ? readFloor(said) : null;
    if (fl != null) n.floor = fl;
    if (/lift|लिफ्ट|लिफ़्ट/i.test(said)) n.lift = !/नही|नहीं|nahi|nhi|no\b|बिना|bina/i.test(said);
  }
  if ((g.deed === "gift" || g.deed === "release") && !/^\s*\d/.test(normDigits(said))) {
    const k = kinSaid(said);
    if (k != null) n.kin = k;
  }
  if (g.deed === "lease") {
    const l = /पुरान|puran|old/i.test(said) ? {} : leaseFacts(said);
    if (l.months || l.rent) n.lease = { ...g.lease, ...l };
  } else if (!g.deed && !floors) {
    const m = parseMoney(said);
    if (m) Object.assign(n, { amount: m, amountAsked: true });
  }
  if (f.nearRoad && road == null && g.type !== "flat") return { state: { ...g, ...n, step: "ROAD", road: null, roadPct: null, nearRoad: true }, replies: [GUIDE_ASK_ROAD] };
  return Object.keys(n).length ? guideNext({ ...g, ...n }, fees, given) : null;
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
      const left = normDigits(detectDistrict(text)?.rest ?? text);
      const name = f.name ?? (words(left).filter(keep).join(" ") || villageNamed(left, data));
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
        return { state: null, replies: [`ठीक है, अंदाज़े से गाइडलाइन नहीं बताई जा रही। जगह का नाम दूसरी तरह से या ज़िले के साथ लिखें। ${GUIDE_PDF_HINT}`], outcome: "not-found", missed: placeless(g) };
      }
      // A ward number instead of a row number ("60"), or "ward 60": the rows of that ward.
      const w = f.ward ?? (k == null && /^\d{1,3}$/.test(bare(text)) && Number(bare(text)) > opts.length ? String(Number(bare(text))) : null);
      if (w && g.name && !g.ward && guideRows(g.name, w, data).length) return guideNext({ ...g, ward: w, options: undefined, step: "NAME" }, fees, given);
      if (k == null) {
        // "1500 वर्गफुट प्लॉट" instead of the number: kept; with a single row listed, that is the row.
        const told = !f.name && !f.ward && (f.area || f.type || f.agriArea || f.corner != null || f.road != null || f.nearRoad);
        if (told && opts.length === 1) {
          next = { ...g, sno: opts[0]! };
          break;
        }
        const shown = opts.map((sno) => data.find((e) => e.sno === sno)!).filter(Boolean);
        return { state: told ? mergeFacts(g, f) : g, replies: [`${told ? "✅ नोट कर लिया। " : ""}कृपया सूची में से नंबर लिखें।\n${pickText(shown)}`] };
      }
      next = { ...g, sno: opts[k]! };
      break;
    }
    case "TYPE": {
      if (!g.forCost && !g.deed && (bare(text) === "8" || /सार[ेा]\s*(?:सरकारी\s*)?रेट|रेट\s*लिस्ट|saa?re\s*rate|all\s*rate|rate\s*list/i.test(text))) {
        const entry = data.find((e) => e.sno === g.sno);
        if (entry) return { state: null, replies: [ratesText(entry)], outcome: "answered", done: g };
      }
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
      const both = readMixed(text, g.type === "shop");
      const k = both ? ("rcc" as const) : readBuildKind(text, g.type === "shop");
      if (!k) unclear = g.type === "shop" ? GUIDE_ASK_SHOP_KIND : GUIDE_ASK_HOUSE_KIND;
      next = { ...g, buildKind: k, mixed: both || null };
      break;
    }
    case "FLOORS": {
      const fs = readFloors(text, g.area?.unit ?? "sqft");
      if (!fs) unclear = GUIDE_ASK_FLOORS;
      next = { ...g, floorAreas: fs };
      break;
    }
    case "AGE": {
      const floors = g.floorAreas?.length ?? 1;
      const each = readAges(text, floors);
      const a = each ? each[0]! : readAge(text);
      if (a == null) unclear = floors > 1 ? GUIDE_ASK_AGES : GUIDE_ASK_AGE;
      next = { ...g, age: a, ages: each };
      break;
    }
    case "ROAD": {
      let r = readRoad(text);
      if (r == null && DONT_KNOW.test(text)) {
        r = 0;
        lakhNote = "(पता नहीं: सामान्य सड़क मानी है)";
      }
      if (r == null) unclear = GUIDE_ASK_ROAD;
      next = { ...g, road: r };
      break;
    }
    case "KIN": {
      const deed = g.deed === "release" ? "release" : "gift";
      const k = readKin(text);
      if (k == null) unclear = GUIDE_ASK_KIN[deed];
      next = { ...g, kin: k };
      break;
    }
    case "LEASE_TIME": {
      const m = readMonths(text);
      if (!m) unclear = /^\d+(\.\d+)?$/.test(bare(text)) ? `${bare(text)} साल या ${bare(text)} महीने? साथ में लिखें (जैसे: 11 महीने, 5 साल)।` : GUIDE_ASK_LEASE_TIME;
      next = { ...g, lease: { ...g.lease, ...leaseFacts(text), ...(m ? { months: m } : {}) } };
      break;
    }
    case "LEASE_RENT": {
      const l = leaseFacts(text);
      const r = l.rent ? l : readRent(text);
      if (!r) unclear = GUIDE_ASK_LEASE_RENT;
      next = { ...g, lease: { ...g.lease, ...(r ?? {}), months: g.lease?.months } };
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
  if (unclear && said) return { state: g, replies: [`✅ राशि ₹${inr(said)} नोट कर ली। ${unclear}`] };
  if (unclear) return { state: g, replies: [g.step === "AREA" || g.step === "NAME" || g.step === "DISTRICT" || g.step === "AGRI_AREA" || g.step === "FLOORS" || g.step === "LEASE_TIME" ? unclear : `समझ नहीं आया। ${unclear}`] };
  // Anything else the answer also says (e.g. the area together with the type).
  const turn = guideNext(mergeFacts(next, f), fees, given);
  return lakhNote ? { ...turn, replies: [lakhNote, ...turn.replies] } : turn;
}
