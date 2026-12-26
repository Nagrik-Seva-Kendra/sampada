/**
 * The calculator app's small tools, by message: one unit in another ("1 एकड़ में
 * कितने वर्गफुट"), a loan's monthly instalment ("20 लाख, 9%, 20 साल की किस्त") and
 * a plot's area from its four sides ("सामने 30, पीछे 35, दाएँ 40, बाएँ 45 फुट").
 * The same factors and formulas as the app's Tools. Pure (quick-sums.spec.ts).
 */
import { inr, normDigits } from "./intake-rules.js";
import { parseMoney } from "./wa-smart.js";

const END = String.raw`(?![a-z\u0900-\u097f])`;
const START = String.raw`(?<![a-z\u0900-\u097f])`;
const SQM_IN_SQFT = 1 / 0.092903;
/** Square feet in one, as in the app. */
const UNITS: { id: string; hi: string; sqft: number; words: string }[] = [
  { id: "sqft", hi: "वर्गफुट", sqft: 1, words: String.raw`(?:sq\.?|square)\s*(?:f(?:ee|oo)?t)|sqft|वर्ग\s*(?:फ\u093c?ुट|फीट|फिट)|फुट|फीट|feet|ft` },
  { id: "sqm", hi: "वर्गमीटर", sqft: SQM_IN_SQFT, words: String.raw`(?:sq\.?|square)\s*m(?:trs?|et(?:er|re)s?|t)?|sqm|वर्ग\s*मीटर|मीटर|met(?:er|re)s?` },
  { id: "gaj", hi: "वर्ग गज", sqft: 9, words: String.raw`वर्ग\s*गज|गज|sq\.?\s*(?:yards?|yds?|gaj)|gaj|gajj|yards?` },
  { id: "dec", hi: "डिसमिल", sqft: 435.6, words: String.raw`डिसमिल|डिसमल|डेसिमल|decimals?|dis[mi]{2,3}al|dismil` },
  { id: "acre", hi: "एकड़", sqft: 43560, words: String.raw`एकड\u093c?|acres?|ekad|ekar` },
  { id: "hect", hi: "हेक्टेयर", sqft: 10000 * SQM_IN_SQFT, words: String.raw`हेक्टेयर|हेक्टर|hectares?|hect(?:or|er)?|hektar(?:e|er)?` },
];
const LOCAL_UNIT = new RegExp(`${START}(?:बीघ[ाे]|बिस्व[ाे]|big?ha|beegha|bisw[ae])${END}`);
const ASKS_HOW_MANY = new RegExp(`कितन[ाेी]|kitn[aei]|बराबर|barabar|=|बदल|badal|badl|convert|how\\s*many`);
/** A price, a rate or a deed is asked: not a change of units. */
const MONEY_ASKED = /(?<![\u0900-\u097f])(?:रेट|भाव(?!न))|(?<![a-z])rates?(?![a-z])|bhav|कीमत|k[ie]{1,2}mat|price|खर्च|kharch|cost|रजिस्ट्री|registry|ragistry|स्टा(?:म्|ं)प|stamp|शुल्क|फ\u093c?ीस|fees?|रुपय|रुपए|rupa|rupee|₹|लाख|lakh|lac|पैस|paisa|paise|दान|पट्टा|का\s*(?:है|होगा|मिल)|(?<![a-z])ka\s*(?:hai|hoga|mil)/;
const num = (v: number) => {
  const places = v >= 1000 ? 0 : v >= 10 ? 2 : v >= 1 ? 3 : 4;
  const [whole, part] = (+v.toFixed(places)).toString().split(".");
  return inr(Number(whole)) + (part ? `.${part}` : "");
};

function convert(s: string): string | null {
  if (MONEY_ASKED.test(s) || !ASKS_HOW_MANY.test(s)) return null;
  const found = UNITS.flatMap((u) => [...s.matchAll(new RegExp(`(?<![a-z\\u0900-\\u097f])(?:${u.words})${END}`, "g"))].slice(0, 1).map((m) => ({ u, at: m.index! }))).sort((a, b) => a.at - b.at);
  const local = LOCAL_UNIT.exec(s);
  if (local && found.length <= 1) return "बीघा और बिस्वा हर इलाके में अलग नाप के होते हैं, इसलिए इन्हें पक्का बदलना सही नहीं। खसरे में रकबा हेक्टेयर में लिखा होता है, वही लिखें, जैसे: 0.209 हेक्टेयर में कितने वर्गफुट।";
  if (!found.length || found.length > 2) return null;
  const [a, b] = found;
  // The number belongs to the unit right after it ("कितने गज होंगे 1500 वर्गफुट").
  const amounts = found.map(({ at }) => /(\d+(?:\.\d+)?)\s*$/.exec(s.slice(0, at))?.[1]);
  const i = amounts[0] ? 0 : amounts[1] ? 1 : 0;
  if (!b && !/^\s*(?:\d+(?:\.\d+)?|एक|ek|one)?\s*\S+(?:\s+\S+)?\s*(?:में|मे|me|mein|=)?\s*(?:कितन[ाेी]|kitn[aei])\s*(?:बड[़]?[ाे]|bad[ae])?\s*(?:होत[ाेी]|hot[aei]|hai|है|h)?/.test(s)) return null;
  if (!b && /प्लॉट|प्लाट|plot|मकान|makan|house|flat|फ्लैट|दुकान|dukan|ज\u093c?मीन|jamin|zamin|jameen|zameen/.test(s)) return null;
  const from = found[i]!.u;
  const value = Number(amounts[i] ?? 1);
  const sqft = value * from.sqft;
  const rest = UNITS.filter((u) => u !== from && u !== (b ? found[1 - i]!.u : null) && sqft / u.sqft >= 0.0005);
  const line = (u: (typeof UNITS)[number]) => `${num(sqft / u.sqft)} ${u.hi}`;
  const head = `📐 ${num(value)} ${from.hi}`;
  return b ? `${head} = *${line(found[1 - i]!.u)}*\n(${rest.map(line).join(", ")})` : `${head} =\n${rest.map((u) => `• ${line(u)}`).join("\n")}`;
}

// ---------- a loan's instalment ----------
const EMI = new RegExp(`${START}(?:e\\.?m\\.?i\\.?|ई\\.?\\s*एम\\.?\\s*आई\\.?|कि[सश]्त(?:ें|ो)?|ki[s]h?t(?:e|en|ein)?|inst[ae]l+ments?)${END}`);
export const EMI_ASK = 'लोन की किस्त निकालने के लिए रकम, ब्याज और साल एक साथ लिखें। जैसे: "20 लाख, 9%, 20 साल की किस्त"';
function instalment(s: string): string | null {
  if (!EMI.test(s) || /बाकी|baki|bounce|बाउंस|नहीं\s*भर|nahi\s*bhar|chuk|चुक/.test(s)) return null;
  const rate = /(\d{1,2}(?:\.\d+)?)\s*(?:%|प्रतिशत|percent|pratishat|परसेंट|फ\u093c?ीसदी)/.exec(s);
  const rest = rate ? s.replace(rate[0], " ") : s;
  const time = /(\d{1,3}(?:\.\d+)?)\s*(साल|वर्ष|saal|sal|varsh|years?|yrs?|मही?न[ेा]|माह|mahin[ae]|months?)/.exec(rest);
  const amount = parseMoney(time ? rest.replace(time[0], " ") : rest);
  if (!rate || !time || !amount) return EMI_ASK;
  const n = Math.round(Number(time[1]) * (/^(?:मह|माह|mah|month)/.test(time[2]!) ? 1 : 12));
  const r = Number(rate[1]) / 1200;
  if (!n) return EMI_ASK;
  const m = r ? (amount * r * (1 + r) ** n) / ((1 + r) ** n - 1) : amount / n;
  return [
    `🏦 ₹${inr(amount)}, ${+Number(rate[1]).toFixed(2)}% ब्याज, ${n % 12 ? `${n} महीने` : `${n / 12} साल`}`,
    `*हर महीने की किस्त: ₹${inr(Math.round(m))}*`,
    `कुल ब्याज: ₹${inr(Math.round(m * n - amount))}`,
    `कुल चुकाना होगा: ₹${inr(Math.round(m * n))}`,
    "",
    'इस लोन के बंधक का सरकारी खर्च जानना हो तो लिखें: "घर के लोन का EM का खर्च"।',
  ].join("\n");
}

// ---------- a plot's four sides ----------
const SIDES: [string, string][] = [
  ["front", "सामने|आगे|फ्रंट|samne|saamne|aage|front"],
  ["back", "पीछे|पिछला|पिछली|piche|peeche|pichhe|back"],
  ["right", "दाएँ|दाएं|दायें|दाँए|दाहिने|दाहिनी|daye|dayen|daayen|dahine|right"],
  ["left", "बाएँ|बाएं|बायें|बाँए|baye|bayen|baayen|left"],
  ["east", "पूर्व|पूरब|purab|purv|east"],
  ["west", "पश्चिम|pashchim|paschim|west"],
  ["north", "उत्तर|uttar|north"],
  ["south", "दक्षिण|dakshin|dakshi[nd]|south"],
];
const PAIRS: [string, string, string, string][] = [["front", "back", "right", "left"], ["east", "west", "north", "south"]];
/** The area of a plot whose four sides are named, opposite sides in pairs (`rest` = the text without them); null when they are not all there. */
export function fourSides(text: string): { value: number; unit: "sqft" | "sqm"; rest: string } | null {
  const s = normDigits(text).normalize("NFC");
  const at: Record<string, number> = {};
  let rest = s;
  for (const [k, w] of SIDES) {
    const m = new RegExp(`${START}(?:${w.normalize("NFC")})(?:\\s*(?:की|का|में|ki|ka|me|side|साइड|तरफ|taraf|भुजा|bhuja))*\\s*[:=\\-]?\\s*(\\d{1,4}(?:\\.\\d+)?)`, "i").exec(s);
    if (!m) continue;
    at[k] = Number(m[1]);
    rest = rest.replace(m[0], " ");
  }
  const p = PAIRS.find((x) => x.every((k) => at[k]! > 0));
  if (!p) return null;
  const [a, b, c, d] = p.map((k) => at[k]!) as [number, number, number, number];
  return { value: Math.round(((a + b) / 2) * ((c + d) / 2) * 100) / 100, unit: /मीटर|met(?:er|re)|mtr/i.test(s) ? "sqm" : "sqft", rest };
}
export const SIDES_ASK = "चारों भुजाएँ ऐसे लिखें: सामने 30, पीछे 35, दाएँ 40, बाएँ 45 फुट";
const FOUR_ASKED = new RegExp(`(?:चारों?|char(?:o|on)?|four|4)\\s*(?:भुजा|साइड|तरफ|ओर|side|bhuja|taraf)|${START}(?:टेढ\u093c?[ाे]|तिरछ[ाे]|ted[h]?[ae])\\s*(?:-?\\s*मेढ\u093c?[ाे]\\s*)?(?:प्लॉट|प्लाट|plot)`);
function plotArea(s: string): string | null {
  const x = fourSides(s);
  if (!x) return FOUR_ASKED.test(s) && /नाप|क्षेत्र|एरिया|कितन|निकाल|area|kitn|nikal|naap/.test(s) ? `प्लॉट का क्षेत्रफल निकालने के लिए ${SIDES_ASK}।` : null;
  if (MONEY_ASKED.test(s)) return null;
  const sqft = x.unit === "sqft" ? x.value : x.value * SQM_IN_SQFT;
  return `📐 प्लॉट का क्षेत्रफल: *${num(sqft)} वर्गफुट*\n(${num(sqft / SQM_IN_SQFT)} वर्गमीटर, ${num(sqft / 9)} वर्ग गज)\nआमने-सामने की भुजाओं के औसत से; कोने बहुत टेढ़े हों तो असली नाप थोड़ा कम होगा।`;
}

/** The answer to one of the small tools; null when the message is about something else. */
export function quickSum(text: string): string | null {
  const s = normDigits(text).toLowerCase().normalize("NFC").replace(/(\d),(?=\d)/g, "$1");
  return instalment(s) ?? plotArea(s) ?? convert(s);
}
