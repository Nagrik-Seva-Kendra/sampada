/**
 * What a document costs, for every document of the calculator app: which one the
 * customer means ("दान पत्र का खर्च", "EM par stamp kitna"), the mortgage questions
 * and the fixed ones (will, reconveyance). A registry, gift, release and lease go
 * through the guideline questions (guideline-chat.ts). Pure (cost-docs.spec.ts).
 */
import type { WaOfficeFees } from "@sampada/shared";
import { officeFeeFor } from "@sampada/shared";
import type { GuideDeed } from "./guideline-chat.js";
import { EM_HOME_MAX, EM_STAMP_MAX, loanDuty, type LoanDeed, LOAN_DEEDS, RECONVEYANCE_DUTY, WILL_DUTY } from "./guideline/deed-duty.js";
import { inr, normDigits } from "./intake-rules.js";
import { advocateFees, flatFeeText, HOW_MUCH, parseMoney } from "./wa-smart.js";

/** An answered cost can be changed ("कॉर्नर है") or turned into a draft ("1", or the papers) for this long. */
export const DONE_MS = 2 * 60 * 60 * 1000;

export type CostDoc = "registry" | GuideDeed | "loan" | "reconveyance" | "will" | "gdaPatta" | "other";
/** The cost menu's numbers (COST_KIND_ASK in wa-smart.ts), in order. */
const MENU: CostDoc[] = ["registry", "gift", "release", "lease", "loan", "reconveyance", "will", "gdaPatta", "other"];
export const COST_DOC_HI: Record<CostDoc, string> = {
  registry: "रजिस्ट्री",
  gift: "दान पत्र",
  release: "हक त्याग",
  lease: "पट्टा",
  loan: "बंधक पत्र",
  reconveyance: "बंधक मुक्ति",
  will: "वसीयत",
  gdaPatta: "GDA पट्टा",
  other: "दस्तावेज़",
};

/** Words on their own (never inside another word: "मैदान", "Dana Oli" are not दान); nukta letters in one form. */
const same = (t: string) => normDigits(t).normalize("NFC").toLowerCase();
const any = (...w: string[]) => new RegExp(`(?<![a-z\\u0900-\\u097f])(?:${w.join("|").normalize("NFC")})(?![a-z\\u0900-\\u097f])`);
const RECONVEYANCE = any("बंधक\\s*(?:से\\s*)?मुक्त\\S*", "bandhak\\s*(?:se\\s*)?mukt[ia]?", "निर्मोचन", "nirmochan", "re-?conveyance", "पुनर्हस्तांतरण", "loan\\s*(?:close|closure|khatam|chuk\\S*)", "लोन\\s*(?:बंद|ख़?त्म|चुक\\S*)");
const WILL = any("वसीयत(?:नाम[ाे])?", "[vw]asi[y]?at(?:nam[ae])?", "will\\s*(?:deed|ka|ki|ke|banwana|registration|registry)");
const RELEASE = any("हक़?\\s*त्याग\\S*", "हकत्याग\\S*", "ha[kq]\\s*ty?[iy]?aa?g", "release\\s*deed", "relinquish(?:ment)?", "हिस्सा\\s*छोड़\\S*", "hissa\\s*chh?od\\S*");
const GIFT = any("दान(?:पत्र)?", "daa?n(?:patra?)?", "gift", "गिफ्ट", "गिफ़्ट", "हिबा", "hiba");
const GDA = any("g\\.?d\\.?a\\.?", "जीडीए");
const LEASE = any(
  "पट्ट[ाे]", "patt[ae]", "lease", "लीज़?", "किराया\\s*नाम[ाे]", "किरायेनाम[ाे]", "kiraya\\s*nam[ae]", "rent\\s*(?:agreement|deed)", "रेंट\\s*एग्रीमेंट",
  // "दुकान किराये पर देनी है", "makan kiraye pe dena hai", "rent par dena hai"
  "किरा(?:ये|ए|या)\\s*(?:पर|पे|का|के|की)", "kira(?:ya|ye|e|ey|y)\\s*(?:par|pe|per|pr|ka|ke|ki)", "rent\\s*(?:par|pe|per|pr|ka|ke|ki)", "रेंट\\s*(?:पर|पे|का|के|की)",
);
const MORTGAGE = any("बंधक(?:नामा|पत्र)?", "bandhak(?:patra?|nama)?", "mortgage", "मॉर्गेज", "मोर्टगेज", "गिरवी", "gir[vw]i", "e\\.?m\\.?t?\\.?", "ई\\.?\\s?एम\\.?", "साम्यिक", "equitable");
const LOAN = any("लोन", "loan", "ऋण");
const OTHER = any("मुख्त\\S{0,4}रनामा", "mukht\\S{0,4}rnama", "power\\s*of\\s*attorney", "poa", "अनुबंध", "anubandh", "इकरारनामा", "i[kq]rarnama", "agreement", "एग्रीमेंट", "बंटवारा", "बँटवारा", "ba[nt]{1,2}wara", "partition", "शपथ\\s*पत्र", "affidavit", "अन्य", "other", "कोई\\s*और", "koi\\s*(?:aur|or)");
const SELL = /बेच|bech|(?<![a-z])sell|(?<![a-z])sale|विक्रय|बैनामा|bainama|खरीद|kharid|(?<![a-z])buy/;
const REGISTRY = /रजिस्ट्री|रजिस्टरी|registry|registri|ragistry|rjstri|registery/;

/** The document named in the words; null when none is. A property being sold is a registry, whatever else is said of it. */
export function costDocOf(text: string): CostDoc | null {
  const s = same(text);
  if (SELL.test(s)) return "registry";
  if (RECONVEYANCE.test(s)) return "reconveyance";
  if (WILL.test(s)) return "will";
  if (RELEASE.test(s)) return "release";
  if (GIFT.test(s)) return "gift";
  if (LEASE.test(s)) return GDA.test(s) ? "gdaPatta" : "lease";
  if (MORTGAGE.test(s)) return "loan";
  if (REGISTRY.test(s)) return "registry";
  if (LOAN.test(s)) return "loan";
  return OTHER.test(s) ? "other" : null;
}
const YES_WORDS = new Set(
  (
    "हाँ हां हा जी ठीक है हैं मुझे हमें इसी इसका इसकी का की के ये यह यही वही नई रजिस्ट्री ड्राफ्ट ड्राफ़्ट डीड विलेख पत्र दान हक त्याग पट्टा पट्टे बंधक मुक्ति वसीयत करवाना करवानी कराना करानी करना करनी करवा करा कर दो दीजिए दे बनवाना बनवानी बनवा बना बनाओ बनाना बनानी चाहिए शुरू करें करो करिए " +
    "haan han ha ji theek thik hai h ok okay yes mujhe hame hume hamen isi iska iski ka ki ke ye yeh yahi wahi nayi nai new registry registri ragistry rjstri draft deed patra patr daan dan gift hak haq tyag patta lease bandhak mortgage em mukti vasiyat will karwana karwani karana karani karna karni karwa kara kar do dijiye de banwana banwani banwa bana banao banana banani chahiye chaiye chahie shuru karen karein kare karo start please pls plz"
  )
    .normalize("NFC")
    .split(" "),
);
/** "रजिस्ट्री करवानी है", "haan draft bana do", with nothing else in it: go on with the document just worked out. */
export function wantsThisOne(text: string): boolean {
  const w = same(text).match(/[a-z]+|[\u0900-\u097f]+|\d+/g) ?? [];
  return w.length > 0 && w.every((x) => YES_WORDS.has(x)) && w.some((x) => /^(?:ड्राफ|draft|कर[^ें]*[वाान]|बन|चाहिए|शुरू|kar[wa]|karn|ban|chah|chai|shuru|start)/.test(x));
}

/** The words without the document's name (and a lease's time and rent), so that only the place is left to read. */
export function withoutDoc(text: string): string {
  let s = normDigits(text).normalize("NFC");
  const own = any("विलेख", "डीड", "deed", "रेट", "\\d+\\s*(?:साल|वर्ष|saal|sal|years?|महीने|महीना|माह|mahine|mahina|months?)", "किराय[ाे]", "kiraya", "kiraye", "rent", "इस(?:ी|का|की|के)?", "isk[aie]", "isi", "करें", "करे", "kare", "तो", "to", "banwana", "बनवान[ाी]");
  for (const re of [RECONVEYANCE, WILL, RELEASE, GIFT, LEASE, MORTGAGE, LOAN, own]) s = s.replace(new RegExp(re.source, "gi"), " ");
  return s;
}

/** The answer to the cost menu: its number, or the document's name. */
export function readCostDoc(text: string): CostDoc | null {
  const n = /^\s*([1-9])\s*[.)।]?\s*$/.exec(normDigits(text))?.[1];
  return n ? MENU[Number(n) - 1]! : (costDocOf(text) ?? (GDA.test(same(text)) ? "gdaPatta" : null));
}

const COST_ASKED = /खर्च|kharch|cost|फ\u093c?ीस|fees?(?![a-z])|शुल्क|shulk|स्टा(?:म्|ं)प|stamp|duty|ड्यूटी|कितना\s*(?:लगेगा|लगता|पैसा)|kitna\s*(?:lagega|lagta|paisa)|कितने\s*(?:लगेंगे|पैसे)|kitne\s*(?:lagenge|paise)|charges?(?![a-z])/;
export const costAsked = (text: string): boolean => COST_ASKED.test(same(text)) || HOW_MUCH.test(same(text));
/** "दान पत्र का खर्च कितना": the cost of a document other than a registry (a registry has its own way in). */
export function docCostAsked(text: string): Exclude<CostDoc, "registry" | "other"> | null {
  if (!costAsked(text)) return null;
  const d = costDocOf(text);
  return d && d !== "registry" && d !== "other" ? d : null;
}
export const isGuideDeed = (d: CostDoc): d is GuideDeed => d === "gift" || d === "release" || d === "lease";

// ---------- mortgage ----------
export const LOAN_ASK =
  "कौन सा बंधक? नंबर लिखें:\n1. घर के लोन का EM\n2. बिज़नेस लोन का EM\n3. बंधक, बिना कब्ज़े\n4. बंधक, कब्ज़े के साथ\n5. नगर निगम बंधक\n(EM = बैंक में संपत्ति के कागज़ जमा करके लोन।)";
export const LOAN_HI: Record<LoanDeed, string> = {
  emHome: "EM, घर का लोन",
  emBusiness: "EM, बिज़नेस लोन",
  mortgage: "बंधक, बिना कब्ज़े",
  mortgagePossession: "बंधक, कब्ज़े के साथ",
  nagarNigam: "नगर निगम बंधक",
};
export const loanAmountAsk = (deed: LoanDeed) => (deed === "nagarNigam" ? "बंधक में लिखी रकम कितनी है? (जैसे: 25 लाख)" : "लोन की रकम कितनी है? (जैसे: 25 लाख)");
/** Which mortgage: 1..5 (only as an answer to LOAN_ASK) or the words. */
export function readLoanDeed(text: string, menu = true): LoanDeed | null {
  const s = same(text).trim();
  const n = menu ? /^([1-5])\s*[.)।]?$/.exec(s)?.[1] : null;
  if (n) return LOAN_DEEDS[Number(n) - 1]!;
  const held = String.raw`(?:कब्ज\u093c?[ाे]|kab[zj][ae]|possession)`;
  const without = new RegExp(String.raw`(?:बिना|bina|without|w/o)\s*${held}|${held}\s*(?:के\s*)?(?:बिना|bina|नहीं|nahi)`).test(s);
  // "कब्ज़े के साथ, नगर निगम में": there the nigam is only the place.
  if (!without && new RegExp(held).test(s)) return "mortgagePossession";
  if (/निगम|nigam|municipal/.test(s)) return "nagarNigam";
  if (without) return "mortgage";
  const em = any("e\\.?m\\.?t?\\.?", "ई\\.?\\s?एम\\.?", "साम्यिक", "equitable", "लोन", "loan").test(s);
  if (/बिज\u093c?नेस|business|व्यवसाय|व्यापार|vy[av]*sa|vyapar|commercial|उद्योग|udyog|industry|कारोबार|karobar|दुकान|dukan|\bcc\b|\bod\b/.test(s)) return em || menu ? "emBusiness" : null;
  if (/घर|मकान|ghar|makan|home|house|housing|आवास|awas|aawas/.test(s)) return em || menu ? "emHome" : null;
  return null;
}
export const LOAN_PLACE_ASK = "संपत्ति कहाँ है? नंबर लिखें:\n1. नगर निगम / नगर पालिका में\n2. गाँव में";
/** Inside a nagar nigam / nagar palika: 1 / 2 (only as an answer to LOAN_PLACE_ASK) or the words. */
export function readLoanPlace(text: string, menu = true): boolean | null {
  const s = same(text).trim();
  const n = menu ? /^([12])\s*[.)।]?$/.exec(s)?.[1] : null;
  if (n) return n === "1";
  if (any("नगर\\s*(?:निगम|पालिका|परिषद|पंचायत)", "निगम", "(?:नगर)?पालिका", "nagar\\s*(?:nigam|palika|parishad|panchayat)", "nigam", "palika").test(s)) return true;
  if (any("गाँव", "गांव", "ग्राम(?:ीण)?", "पंचायत", "gaon", "gaun", "gaa?n?[vw]", "gram(?:in|een)?", "panchayat", "village", "rural").test(s)) return false;
  return any("शहर(?:ी)?", "नगर", "sheher", "shah?ar", "city", "urban", "town").test(s) ? true : null;
}
/** "25 लाख", "2500000", or a bare 5..999 (lakh, said so in the answer). */
export function readLoanAmount(text: string): { amount: number; lakh: boolean } | null {
  const m = parseMoney(text);
  if (m) return { amount: m, lakh: false };
  const bare = /^\s*(\d{1,3}(?:\.\d+)?)\s*[.)।]?\s*$/.exec(normDigits(text));
  return bare && Number(bare[1]) > 0 ? { amount: Math.round(Number(bare[1]) * 1e5), lakh: true } : null;
}

const END = "⚠️ यह अनुमान है; अंतिम गणना संपदा पोर्टल पर होगी।";
export function loanText(deed: LoanDeed, amount: number, fees: WaOfficeFees, urban?: boolean | null): string {
  const x = loanDuty(deed, amount, urban ?? true);
  const em = deed === "emHome" || deed === "emBusiness";
  const place = deed === "mortgagePossession" ? (urban === false ? ", गाँव" : ", नगर निगम / पालिका क्षेत्र") : "";
  return [
    `📋 ${LOAN_HI[deed]}: खर्च का अनुमान`,
    `${deed === "nagarNigam" ? "बंधक की रकम" : "लोन की रकम"}: ₹${inr(amount)}`,
    `स्टाम्प शुल्क: ₹${inr(x.stamp)} (${x.stampPct}%${place}${x.full > x.stamp ? ` = ₹${inr(x.full)}, पर ₹${inr(EM_STAMP_MAX)} से ज़्यादा नहीं लगता` : ""})`,
    `पंजीयन शुल्क: ₹${inr(x.registration)} (${em ? "तय" : `${x.regPct}%`})`,
    `*कुल सरकारी खर्च: ₹${inr(x.total)}*`,
    advocateFees(officeFeeFor("other", null, fees)),
    ...(deed === "emBusiness" && amount <= EM_HOME_MAX ? ["(सूक्ष्म या लघु उद्योग का लोन हो तो स्टाम्प घर के लोन जितना: 0.25%।)"] : []),
    "",
    END,
    'ड्राफ्ट बनवाना हो तो "1" लिखें।',
  ].join("\n");
}

/** Will, reconveyance (fixed amounts); GDA lease and the rest (only the Advocate Fees are fixed). */
export function fixedDocText(doc: "reconveyance" | "will" | "gdaPatta" | "other", fees: WaOfficeFees): string {
  if (doc === "gdaPatta" || doc === "other") return flatFeeText(doc, fees);
  const x = doc === "will" ? WILL_DUTY : RECONVEYANCE_DUTY;
  return [
    `📋 ${COST_DOC_HI[doc]} का खर्च`,
    x.stamp ? `स्टाम्प शुल्क: ₹${inr(x.stamp)} (तय)` : "स्टाम्प शुल्क: नहीं लगता",
    `पंजीयन शुल्क: ₹${inr(x.registration)} (तय)`,
    `*कुल सरकारी खर्च: ₹${inr(x.total)}*`,
    advocateFees(officeFeeFor("other", null, fees)),
    "",
    END,
    `${COST_DOC_HI[doc]} का ड्राफ्ट बनवाना हो तो "1" लिखें।`,
  ].join("\n");
}
