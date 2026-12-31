/**
 * Everyday customer questions answered straight away (customer-faq.spec.ts):
 * "गवाह कितने लगेंगे", "mahila ke naam chhoot", "vasiyat banwani hai",
 * "geo tag kya hai". A question the bot cannot answer goes to the office and
 * the customer is told so -- never the bare menu. Pure; the figures are the
 * same ones the cost estimate uses (wa-smart.ts, guideline-chat.ts).
 */
import { COOWNER_DUTY, FAMILY_HI } from "./guideline/deed-duty.js";
import { addsHer } from "./document-words.js";
import { inr, normDigits } from "./intake-rules.js";
import { PAPERS_TEXT } from "./papers.js";
import { GEO, geoTagAnswer } from "./geo-tag.js";
import { OFFICE_PHONE_NO } from "./wa-smart.js";
import { ANYWHERE_RULES } from "./registry-flow.js";

export interface FaqAnswer {
  topic: string;
  text: string;
  /** Owner alert (a lead or a question staff must answer); the caller adds the number. */
  alert?: string;
}

const clean = (t: string) => normDigits(t).toLowerCase().replace(/\s+/g, " ").trim();

const OTHER_DOCS: [RegExp, string][] = [
  [/वसीयत|vasiyat|wasiyat|vasiyatnama|वसीयतनामा|\bwill (deed|banw|bana)/i, "वसीयत"],
  [/दान\s*पत्र|दानपत्र|daan\s*patra?|dan\s*patra?|gift\s*deed|हिबा|hiba/i, "दान पत्र"],
  [/मुख्तारनामा|मुख्त्यारनामा|mukhtarnama|mukhtiyarnama|mukhtyarnama|power of attorney|\bpoa\b/i, "मुख्तारनामा (पावर ऑफ़ अटॉर्नी)"],
  [/इकरारनामा|ikrarnama|iqrarnama|अनुबंध|anubandh|\bagreement\b|एग्रीमेंट/i, "इकरारनामा / अनुबंध"],
  [/किरायानामा|kirayanama|rent agreement|किराया अनुबंध/i, "किरायानामा"],
  [/बँटवारा|बंटवारा|batwara|bantwara|partition/i, "बँटवारा पत्र"],
  [/हक\s*त्याग|हक़\s*त्याग|hak\s*tyag|haq\s*tyag|release deed|relinquish/i, "हक़ त्याग पत्र"],
  [/शपथ\s*पत्र|affidavit|halafnama|हलफनामा/i, "शपथ पत्र"],
];
const FAMILY = /भाई|bhai|बहन|behen|bahan|बेटे|बेटा|beta|bete|बेटी|beti|पत्नी|patni|wife|पति|pati|husband|मां|माँ|maa|mummy|पापा|papa|पिता|pita|father|mother|son|daughter|brother|sister|परिवार|parivar|family/i;
const TRANSFER = /ट्रांसफर|transfer|नाम\s*(करना|करनी|करवाना|करवानी|कर|चढ़)|naam\s*(karna|karni|karwana|karwani|kar|chadh)|नाम पर|naam par|naam pe|नाम करनी|देनी है|deni hai|देना है|dena hai/i;

const ANYWHERE =
  /anywhere|एनीव्हेयर|(दूसर|अन्य|किसी भी|dusr|doosr|kisi bhi|other|any)\S*\s+(\S+\s+){0,3}(जिल|jil|district|शहर|shahar|sheher|ऑफिस|ऑफ़िस|office|कार्यालय|karyalay|sro|रजिस्ट्रार|registrar)/i;
const REGISTRY_WORD = /रजिस्ट्री|registry|registri|रजिस्ट्रेशन|registration|बैनामा|bainama|पंजीयन|panjiyan/i;
const WITNESS = /गवाह|gawah|gavah|gwah|gawaah|witness/i;
const WOMAN = /महिला|mahila|पत्नी|patni|wife|बेटी|beti|पुत्री|मां के नाम|माँ के नाम|maa ke naam|mother|women|woman|lady|ladies|female|औरत|aurat|स्त्री/i;
const CHEAPER = /छूट|chhoot|chhut|chut|choot|सस्त|sast|कम\s*(लग|पड|होत)|kam\s*(lag|pad|hot)|less|discount|concession|फ़ायदा|फायदा|fayda|faida|benefit|cheap|फीस|fees?\b|शुल्क|shulk|खर्च|kharch|stamp|स्टाम्प|स्टांप|duty|ड्यूटी|registration|पंजीयन/i;
const RATE_WORD = /स्टाम्प|स्टांप|stamp|ड्यूटी|duty|पंजीयन शुल्क|panjiyan|registration (fee|charge)|रजिस्ट्रेशन फीस/i;
const RATE_ASK = /कितन|kitn|प्रतिशत|percent|%|(?<![a-z])rate|(?<![\u0900-\u097f])रेट|how much|kya hai|क्या है|kitni|lagti|लगती|लगता|lagta/i;
const HOW_LONG = /कितने दिन|kitne din|कितना समय|kitna samay|कितना टाइम|kitna time|time lag|टाइम लग|samay lag|समय लग|how long|how many days|कितनी देर|kitni der|जल्दी हो|jaldi ho/i;
const IN_PERSON = /ऑफिस आना|ऑफ़िस आना|office aana|office ana|आना पड़ेगा|आना पडेगा|aana padega|ana padega|aana hoga|आना होगा|घर से|ghar se|घर बैठे|ghar baithe|in person|खुद आना|khud aana|khud ana|जाना पड़ेगा|jana padega|हाज़िर|हाजिर|उपस्थित|without (coming|visit)|बिना आए|bina aaye/i;
const ID_DOC = /आधार|aadhar|aadhaar|adhar|aadhar card|पैन|\bpan\b|pan card|पहचान पत्र|id proof|identity/i;
const ID_ASK = /ज़रूरी|जरूरी|zaroori|jaruri|zaruri|chahiye|चाहिए|nahi hai|नहीं है|nhi hai|lagega|लगेगा|लगेंगे|lagenge|required|need|mandatory|बिना|bina|without|kiska|किसका|किसके/i;
/** "क्या-क्या कागज़ लगेंगे", "documents kya chahiye", "kagaj list". */
const PAPERS_ASKED =
  /(?:कागज़?ात|काग(?:ज|ज़)|दस्तावेज|दस्तावेज़|डॉक्यूमेंट|डाक्यूमेंट|kaga[jz](?:aat|at)?|kaga[jz]|dastave[jz]|documents?|docs?|papers?)(?![a-z]).{0,30}(?:लग|चाहि|ज़रूरी|जरूरी|कौन|क्या|कितन|सूची|लिस्ट|lag|chah|chai|zaroor|jaroor|jaruri|kaun|kon|kya|kitn|list|need|required)|(?:क्या[\s-]*क्या|कौन[\s-]*(?:कौन|से)|kya[\s-]*kya|kaun[\s-]*(?:kaun|se)|kon[\s-]*(?:kon|se)|what|which|list\s*of)\s.{0,20}(?:कागज|कागज़|दस्तावेज|दस्तावेज़|डॉक्यूमेंट|kaga[jz]|dastave[jz]|documents?|docs?|papers?)/i;
const PAYMENT = /payment|पेमेंट|भुगतान|bhugtan|cheque|चेक से|चैक|\bcash\b|कैश|नकद|nakad|\bupi\b|यूपीआई|online pay|पैसे कैसे|paise kaise|कैसे जमा|kaise jama|डीडी(?!\s*नगर)|\bdd\b(?!\s*(?:nagar|ngr|नगर))|draft se pay/i;
const SLOT = /स्लॉट|slot|appointment|अपॉइंटमेंट|ऑनलाइन रजिस्ट्री|online registry|online registri|संपदा|sampada|e-?registry|ई-रजिस्ट्री/i;
const CANCEL_DONE = /धोखा|dhokha|dhoka|fraud|फ्रॉड|(रजिस्ट्री|registry|registri|बैनामा|bainama).*(रद्द|radd|cancel|निरस्त|nirast|वापस|wapas|vapas)|(रद्द|radd|cancel|निरस्त|nirast|वापस|wapas|vapas).*(रजिस्ट्री|registry|registri|बैनामा|bainama)/i;
const QUESTION_HINT = /\?|क्या|\bkya|\bkyaa|सकत|sakt|होगा|hoga|होगी|hogi|कैसे|kaise|\bkese|\bcan\b|\bis\b/i;
/** "guideline kya hoti hai": explained, then the guideline questions start. */
export const isGuideMeaning = (text: string): boolean => GUIDE_MEANING.test(clean(text));
export const GUIDE_MEANING_TEXT =
  "गाइडलाइन (कलेक्टर दर) सरकार की तय की हुई संपत्ति की न्यूनतम कीमत है। स्टाम्प शुल्क गाइडलाइन मूल्य और रजिस्ट्री राशि में से जो ज़्यादा हो, उस पर लगता है।";
const GUIDE_MEANING =
  /(गाइडलाइन|guideline|guide line|(?:कलेक्टर|सर्किल|सर्कल|सरकारी) (?:दर|रेट)|(?:collector|circle|sarkari) (?:rate|dar)).*(क्या (होती|होता|है)|kya (hoti|hota|hai)|matlab|मतलब|what is|meaning)|(what is|meaning of).*(guideline|(?:collector|circle) rate)/i;
const KHASRA = /खसरा|khasra|खतौनी|khatauni|नक्शा|naksha|bhulekh|भूलेख|b-?1\b|बी-?1/i;
const OWNER_WORD = /seller|सेलर|विक्रेता|बेचने वाल|bechne wal|मालिक|malik|owner|जिसके नाम|jiske naam|पिता|पापा|papa|father|dada|दादा|दादी|dadi|नाना|nana|ससुर|sasur|पति|pati|husband|मां|माँ|maa|mother/i;
const DIED = /\bmar (gay|gaye|gai|chuk)|मर (गय|गए|गई|चुक)|मृत्यु|mrityu|death|देहांत|dehant|dehaant|निधन|nidhan|expire|guzar|गुज़र|गुजर|स्वर्गवास|swargwas|nahi rahe|नहीं रहे|died|passed away|\bdead\b/i;
const PROPERTY_WORD = /registry|registri|रजिस्ट्री|property|प्रॉपर्टी|संपत्ति|sampatti|zameen|jameen|ज़मीन|जमीन|makan|मकान|plot|प्लॉट|ghar|घर|naam|नाम|बेच|bech/i;
const KHASRA_ASK = /कहाँ|कहां|kahan|kaha\b|kaise|कैसे|milega|मिलेगा|milegi|मिलेगी|nikal|निकल|where|how/i;

const SELL = /बेच|bech|sell|sale|बिक|bik|registry|registri|रजिस्ट्री|transfer|ट्रांसफर|नाम कर|naam kar/i;
const GIFT_DUTY = `परिवार में दान पर गाइडलाइन मूल्य का 6.75% स्टाम्प (गाँव में 3.75%) और 0.8% पंजीयन शुल्क लगता है। परिवार: ${FAMILY_HI}। दूसरे किसी को दान करने पर रजिस्ट्री (विक्रय पत्र) के बराबर शुल्क लगता है।`;
/** Notes for other documents, added to "हम ... भी बनाते हैं". */
const DOC_NOTES: Record<string, string> = {
  "दान पत्र": `दान पत्र का रजिस्टर्ड होना और 2 गवाह ज़रूरी हैं; दान लेने वाला देने वाले के जीवनकाल में ही उसे स्वीकार करे (TPA धारा 122–123)।\n${GIFT_DUTY}`,
  वसीयत: "वसीयत का रजिस्ट्रेशन ज़रूरी नहीं, पर करवाना बेहतर है। 2 गवाह ज़रूरी हैं। वसीयत कभी भी बदली जा सकती है।",
  किरायानामा: "1 साल से ज़्यादा का किरायानामा रजिस्टर्ड होना ज़रूरी है (TPA धारा 107)।",
  "परिवार में संपत्ति नाम करना (दान पत्र / हक़ त्याग / विक्रय पत्र)": GIFT_DUTY,
};

/** What the office itself takes: "advocate fees kitni hai", "आपकी फीस क्या है", "aap log kitna lete ho". */
const OWN_FEE = new RegExp(
  "(?:advocate|adv\\.?|एडवोकेट|वकील|(?<![a-z])[vw]akil|lawyer|लेखन|lekhan|आप(?:की|का|के|लोग)|(?<![a-z])aap\\s*(?:k[iae]|log)|(?<![a-z])apk[iae]|(?<![a-z])nsk|ऑफ़?िस|(?<![a-z])office|मुंशी|munshi|service).{0,25}(?:फ़?ीस|(?<![a-z])fees?(?![a-z])|चार्ज|charge|शुल्क|shulk|मेहनताना|commission|कमीशन)" +
    "|(?:आप(?:लोग)?|(?<![a-z])aap|(?<![a-z])ap)\\s+(?:लोग\\s+|log\\s+)?(?:कितन[ाीे]|kitn[aeiy]+)\\s+(?:फ़?ीस\\s+|fees?\\s+|पैस[ाे]\\s+|pais[ae]\\s+)?(?:ले|चार्ज|le(?:te|ti|nge|oge|ge)|loge|charge)",
  "i",
);
/** Another charge is meant: the government's, a draft's (₹99), the geo-tag's, a court's. */
const OTHER_FEE = /ड्राफ|draft|जियो|(?<![a-z])geo|टैग|(?<![a-z])tag|रजिस्ट्रेशन|registration|पंजीयन|panjiyan|स्टा(?:म्|ं)प|stamp|कोर्ट|court|नामांतरण|namantaran|mutation/i;
const asksOfficeFee = (s: string): boolean => OWN_FEE.test(s) && !OTHER_FEE.test(s);
/** Owner, 31-12-2026: no amounts on WhatsApp. */
export const OFFICE_FEE_TEXT = `Advocate Fees ऑफिस से पता चलेगी। ऑफिस के फ़ोन ${OFFICE_PHONE_NO} पर संपर्क कीजिए।\nसरकारी खर्च (स्टाम्प और पंजीयन शुल्क) जानना हो तो "2" लिखें।`;

/** Owner-approved legal answers (7 Oct 2026), checked in this order. */
const LEGAL: { topic: string; test: (s: string) => boolean; text: string; alert?: string }[] = [
  {
    topic: "nri",
    test: (s) => /\bnri\b|एनआरआई|विदेश|videsh|abroad|foreign|bahar rehta|बाहर रहत|america|अमेरिका|dubai|दुबई|canada|कनाडा/i.test(s),
    text: "विक्रेता या क्रेता विदेश में हो तो वहाँ से मुख्तारनामा (POA) भारतीय दूतावास में सत्यापित करवाएँ और भारत आने के 3 महीने के अंदर उस पर स्टाम्प लगवाएँ। फिर उसी मुख्तारनामे से रजिस्ट्री होगी।",
    alert: "विदेश में रहने वाले पक्षकार (NRI) की रजिस्ट्री के बारे में पूछ रहे हैं",
  },
  {
    topic: "minor",
    test: (s) => /नाबालिग|nabalig|naabalig|minor|अवयस्क|बच्चे के नाम|bachche ke naam|bacche ke naam/i.test(s),
    text: "नाबालिग (minor) की संपत्ति बेचने के लिए ज़िला न्यायालय की अनुमति ज़रूरी है (हिंदू अवयस्कता एवं संरक्षकता अधिनियम, धारा 8)।",
    alert: "नाबालिग की संपत्ति के बारे में पूछ रहे हैं",
  },
  {
    topic: "loan",
    test: (s) => /loan|लोन|ऋण|बंधक|bandhak|mortgage|गिरवी|girvi|girwi/i.test(s) && /बेच|bech|sell|sale|बिक|bik|transfer|ट्रांसफर/i.test(s),
    text: "लोन वाली संपत्ति बेचने से पहले बैंक से लोन चुकता करवाकर NOC और मूल कागज़ वापस लें, और बंधक रखी संपत्ति को बंधक मुक्त (बंधक मुक्ति विलेख) भी करवाएँ। तब रजिस्ट्री होगी।",
    alert: "लोन / बंधक वाली संपत्ति बेचने के बारे में पूछ रहे हैं",
  },
  {
    topic: "gpa-sale",
    test: (s) => /gpa|जीपीए|मुख्तारनामा|mukhtarnama|mukhtiyarnama|power of attorney|\bpoa\b/i.test(s) && /खरीद|kharid|bought|purchase|मालिक|malik|हक|\bhak\b|haq|ownership|से ली|se li/i.test(s),
    text: "सिर्फ़ मुख्तारनामे (GPA) से ख़रीदने पर मालिकाना हक़ नहीं मिलता (सुप्रीम कोर्ट, सूरज लैम्प्स केस)। मालिक बनने के लिए रजिस्टर्ड विक्रय पत्र ज़रूरी है।",
  },
  {
    topic: "agreement-only",
    test: (s) =>
      /बयाना|bayana|biyana|byana|advance|इकरारनामा|ikrarnama|agreement|अनुबंध|anubandh/i.test(s) &&
      /मालिक|malik|हक|\bhak\b|haq|ownership|मेरी हो|meri ho|मेरा हो|mera ho|काफ़ी|काफी|kafi|enough|owner/i.test(s),
    text: "नहीं, बयाना या इकरारनामे से मालिकाना हक़ नहीं मिलता (TPA धारा 54)। हक़ रजिस्टर्ड विक्रय पत्र से ही मिलता है।",
  },
  {
    topic: "co-owner",
    test: (s) => /सह\s*-?\s*स्वामित्व|सह\s*-?\s*स्वामी\s*बना|co\s*-?\s*ownership|co\s*-?\s*owner\s*bana|s[ea]h?a?\s*-?\s*(?:swa|sva)a?m(?:it|i\s*bana)/i.test(s) || addsHer(s),
    text: `पत्नी या पुत्री को अपनी संपत्ति में सह-स्वामी बनाने के लिए सह-स्वामित्व विलेख रजिस्टर्ड होता है; मालिक आप भी बने रहते हैं। सरकारी खर्च तय है: स्टाम्प ₹${inr(COOWNER_DUTY.stamp)} और पंजीयन शुल्क ₹${inr(COOWNER_DUTY.registration)}। बेटे, पति या किसी और को हिस्सा देना हो तो दान पत्र बनता है। बनवाना हो तो लिखें: "सह-स्वामित्व का ड्राफ्ट"।`,
  },
  {
    topic: "joint",
    test: (s) => /संयुक्त|sanyukt|joint|पुश्तैनी|pushtaini|पैतृक|paitrik|ancestral|हिस्सेदार|hissedar|co-?owner|सह-?स्वामी|दो लोगों के नाम|do logon ke naam|सबके नाम|sabke naam/i.test(s) && SELL.test(s),
    text: "संयुक्त या पुश्तैनी संपत्ति बेचने के लिए सभी सह-स्वामियों / वारिसों के हस्ताक्षर या सहमति चाहिए। कोई नहीं आ सकता तो उसका मुख्तारनामा (POA) लगेगा।",
  },
  {
    topic: "lease-plot",
    test: (s) => /gda|जीडीए|लीज|lease|प्राधिकरण|pradhikaran|authority|हाउसिंग बोर्ड|housing board/i.test(s) && /बेच|bech|sell|sale|बिक|bik|transfer|ट्रांसफर|नाम कर|naam kar/i.test(s),
    text: "GDA / लीज़ वाला प्लॉट बेचने से पहले प्राधिकरण से ट्रांसफ़र की अनुमति या NOC लेनी होगी। हमारा स्टाफ इसमें मदद करेगा।",
    alert: "GDA / लीज़ वाले प्लॉट के ट्रांसफ़र के बारे में पूछ रहे हैं",
  },
  {
    topic: "agri-land",
    // "खेती की ज़मीन की गाइडलाइन": the guideline questions, not this.
    test: (s) =>
      !/guide\s*line|गाइड\s*लाइन|\brate\b|(?<![\u0900-\u097f])रेट|कीमत|keemat|kimat|value|मूल्य|खर्च|kharch/i.test(s) &&
      (/डायवर्सन|डायवर्जन|व्यपवर्तन|diversion|diversan|divarsan/i.test(s) ||
        /खेती|kheti|कृषि|krishi|agricultur|farm|खेत|\bkhet\b/i.test(s) && /ज़मीन|जमीन|zameen|jameen|zamin|jamin|land|भूमि|bhumi|खरीद|kharid|buy/i.test(s)),
    text: "खेती की ज़मीन कोई भी ख़रीद सकता है। उपयोग के अनुसार (मकान, दुकान आदि) उसका डायवर्सन भी करवाया जा सकता है।",
  },
  {
    topic: "name-mismatch",
    test: (s) => /spelling|स्पेलिंग|नाम अलग|naam alag|नाम गलत|नाम ग़लत|naam galat|नाम में गलती|naam me galti|naam mein galti|different name|alag alag naam|अलग अलग नाम/i.test(s),
    text: "कागज़ों में नाम की स्पेलिंग अलग हो तो शपथ पत्र (affidavit) से काम चल जाता है। हमारा स्टाफ बताएगा कि कौन सा शपथ पत्र लगेगा।",
  },
  {
    topic: "possession",
    test: (s) => /कब्ज़ा|कब्जा|kabza|kabja|kabjaa|possession/i.test(s),
    text: "कब्ज़ा विक्रय पत्र में लिखी शर्त के अनुसार मिलता है — आम तौर पर रजिस्ट्री के दिन।",
  },
];

const otherDoc = (s: string): string | null => {
  for (const [re, name] of OTHER_DOCS) if (re.test(s)) return name;
  return FAMILY.test(s) && TRANSFER.test(s) ? "परिवार में संपत्ति नाम करना (दान पत्र / हक़ त्याग / विक्रय पत्र)" : null;
};

/** A fixed answer to an everyday question; null when the text is not one. */
export function faqAnswer(text: string): FaqAnswer | null {
  const s = clean(text);
  if (s.length < 3) return null;
  if (asksOfficeFee(s)) return { topic: "office-fee", text: OFFICE_FEE_TEXT };

  // The owner's answer: a dead seller's heirs first get the mutation (about 30-40 days), then they sign the registry.
  if (DIED.test(s) && (OWNER_WORD.test(s) || PROPERTY_WORD.test(s))) {
    return {
      topic: "seller-died",
      text:
        "संपत्ति के मालिक (विक्रेता) का देहांत हो गया हो तो पहले उनके कानूनी वारिसों (legal heirs) के नाम नामांतरण (mutation) करवाना होगा। " +
        "नामांतरण में लगभग 30-40 दिन लगते हैं। उसके बाद वारिस मिलकर रजिस्ट्री कर सकेंगे।\n" +
        "मृत्यु प्रमाण पत्र और पुरानी रजिस्ट्री की फ़ोटो यहीं भेज दें — हमारा स्टाफ नामांतरण में मदद करेगा। कार्यालय फ़ोन: 78984 75648",
      alert: "विक्रेता के देहांत के बाद नामांतरण / रजिस्ट्री के लिए पूछ रहे हैं",
    };
  }
  for (const l of LEGAL) if (l.test(s)) return { topic: l.topic, text: l.text, ...(l.alert ? { alert: l.alert } : {}) };
  const doc = otherDoc(s);
  if (doc) {
    return {
      topic: "other-doc",
      text:
        `जी हाँ, हम ${doc} भी बनाते हैं। 📝\n` +
        (DOC_NOTES[doc] ? `${DOC_NOTES[doc]}\n` : "") +
        "संपत्ति के कागज़ (पुरानी रजिस्ट्री) और पक्षकारों के आधार की फ़ोटो यहीं भेज दें — हमारा स्टाफ आपसे बात करके सही तरीका और खर्च बताएगा।\n" +
        "कार्यालय फ़ोन: 78984 75648",
      alert: `${doc} के लिए पूछ रहे हैं`,
    };
  }
  if (ANYWHERE.test(s) && (REGISTRY_WORD.test(s) || /anywhere/i.test(s))) {
    return {
      topic: "anywhere",
      text:
        "जी हाँ, संपदा 2.0 में अब संपत्ति के क्षेत्र से अलग, किसी दूसरे उप पंजीयक कार्यालय में भी रजिस्ट्री हो सकती है — जैसे दूसरे जिले की संपत्ति की रजिस्ट्री ग्वालियर में।\n\n" +
        ANYWHERE_RULES +
        '\n\nड्राफ्ट शुरू करने के लिए "1" लिखें — रजिस्ट्री का कार्यालय बॉट आपसे पूछेगा।',
    };
  }
  if (WITNESS.test(s)) {
    return {
      topic: "witness",
      text: "रजिस्ट्री में 2 गवाह लगते हैं। दोनों बालिग हों और रजिस्ट्री के दिन अपना मूल आधार कार्ड साथ लाएँ। गवाह कोई भी जान-पहचान वाला व्यक्ति हो सकता है।",
    };
  }
  if (WOMAN.test(s) && CHEAPER.test(s)) {
    return {
      topic: "woman",
      text:
        "जी हाँ, महिला के नाम रजिस्ट्री पर पंजीयन शुल्क कम लगता है:\n" +
        "• केवल महिला क्रेता: पंजीयन शुल्क 1%\n" +
        "• पुरुष या संयुक्त नाम: पंजीयन शुल्क 3%\n" +
        "स्टाम्प शुल्क जगह के हिसाब से लगता है: शहर में (नगर निगम, नगर पालिका, नगर परिषद) 9.5%, गाँव में 6.5%।\n" +
        "अपनी राशि का पूरा अनुमान: राशि लिखें, जैसे 20 लाख।",
    };
  }
  if (RATE_WORD.test(s) && RATE_ASK.test(s)) {
    return {
      topic: "rates",
      text:
        "रजिस्ट्री का सरकारी शुल्क (गाइडलाइन मूल्य और रजिस्ट्री राशि में जो ज़्यादा हो उस पर):\n" +
        "• स्टाम्प शुल्क: शहर में (नगर निगम, नगर पालिका, नगर परिषद) 9.5%, गाँव में 6.5%\n" +
        "• पंजीयन शुल्क: 3% (केवल महिला क्रेता 1%)\n" +
        "अपनी राशि का पूरा अनुमान: राशि लिखें, जैसे 20 लाख।",
    };
  }
  if (GEO.test(s)) return { topic: "geotag", text: geoTagAnswer() };
  if (CANCEL_DONE.test(s) && QUESTION_HINT.test(s)) {
    return {
      topic: "registry-cancel",
      text:
        "हो चुकी रजिस्ट्री सिर्फ़ दीवानी न्यायालय से रद्द होती है (विनिर्दिष्ट अनुतोष अधिनियम, धारा 31)। दोनों पक्ष राज़ी हों तो निरस्तीकरण विलेख बन सकता है; केवल गलती सुधारनी हो तो संशोधन विलेख (correction deed) बनता है।\n" +
        "हमारा स्टाफ आपसे बात करके बताएगा। कार्यालय फ़ोन: 78984 75648",
      alert: "हो चुकी रजिस्ट्री रद्द / सुधार के बारे में पूछ रहे हैं",
    };
  }
  if (HOW_LONG.test(s)) {
    return {
      topic: "how-long",
      text:
        "• ड्राफ्ट: पूरे कागज़ मिलने के बाद स्टाफ बनाकर आपको जाँच के लिए यहीं भेजता है।\n" +
        "• रजिस्ट्री: संपदा पोर्टल पर स्लॉट (तारीख-समय) बुक होता है; उसी दिन पंजीयन कार्यालय में रजिस्ट्री हो जाती है और कॉपी मिल जाती है।\n" +
        'आपके काम की स्थिति देखने के लिए "3" लिखें।',
    };
  }
  if (IN_PERSON.test(s)) {
    return {
      topic: "in-person",
      text:
        "• ड्राफ्ट के लिए ऑफिस आना ज़रूरी नहीं — कागज़ की फ़ोटो / PDF यहीं WhatsApp पर भेज दें।\n" +
        "• रजिस्ट्री के दिन क्रेता, विक्रेता और 2 गवाहों को पंजीयन कार्यालय में खुद आना होता है (फ़ोटो और अंगूठा वहीं लगता है)।",
    };
  }
  if (PAPERS_ASKED.test(s)) return { topic: "papers", text: PAPERS_TEXT };
  if (ID_DOC.test(s) && ID_ASK.test(s)) {
    return {
      topic: "id",
      text:
        "• क्रेता और विक्रेता: मूल आधार कार्ड और PAN कार्ड\n" +
        "• दोनों गवाह: मूल आधार कार्ड\n" +
        "PAN न हो तो फ़ॉर्म 60 भरकर काम हो जाता है — स्टाफ बता देगा।\n" +
        "(दूसरे कार्यालय में रजिस्ट्री — Anywhere Registration — में ₹10 लाख से ऊपर सभी का PAN ज़रूरी है; फ़ॉर्म 60 नहीं चलता।)",
    };
  }
  if (PAYMENT.test(s)) {
    return {
      topic: "payment",
      text: "स्टाम्प और पंजीयन शुल्क संपदा पोर्टल पर सरकार के खाते में ऑनलाइन (या चैक से) जमा होता है। कितना और कैसे जमा करना है, स्टाफ ड्राफ्ट के समय बता देगा।",
    };
  }
  if (SLOT.test(s)) {
    return {
      topic: "slot",
      text:
        "रजिस्ट्री संपदा 2.0 पोर्टल से होती है। ड्राफ्ट तैयार होने के बाद हमारा स्टाफ पोर्टल पर स्लॉट (तारीख-समय) बुक करता है; उस दिन सभी पक्षकार पंजीयन कार्यालय जाते हैं।\n" +
        'ड्राफ्ट शुरू करने के लिए "1" लिखें।',
    };
  }
  if (KHASRA.test(s) && KHASRA_ASK.test(s) && !/पास|pass|स्वीकृत|swikrit|approv|मंज़ूर|मंजूर|manjoor/i.test(s)) {
    return {
      topic: "khasra",
      text: "खसरा / खतौनी / नक्शा की प्रति MP भूलेख पोर्टल से या तहसील से मिलती है। चाहें तो हमारा स्टाफ निकलवा देगा — 4 लिखें।",
    };
  }
  return null;
}

const ASK_ONLY =
  /^(sir |सर |ji |जी |hello |hi |नमस्ते |namaste )*(mujhe |मुझे |hume |हमें )?(ek |एक )?(sawal|सवाल|swal|question|baat|बात|jankari|जानकारी)\s*(puchna|पूछना|poochna|puchni|पूछनी|batao|बताओ|bataiye|बताइए|chahiye|चाहिए|hai|है|tha|था|lena|लेना|leni|लेनी)?\s*(hai|है|tha|था|thi|थी)?[\s?!.।]*$/i;
/** "मुझे एक सवाल पूछना है" with no question in it yet. */
export const asksToAsk = (text: string): boolean => ASK_ONLY.test(clean(text).replace(/^(sir|सर|ji|जी|hello|hi|नमस्ते|namaste)[\s,]+/i, ""));
export const ASK_AWAY = "जी ज़रूर, अपना सवाल लिखें या बोलकर (voice) भेजें। 🙏";

const Q_WORD =
  /\?|क्या|कैसे|कितन|कब|क्यों|कहाँ|कहां|कौन|सकत|मिलेग|होगा|होगी|चलेगा|\b(kya|kyaa|kaise|kese|kitn\w*|kab|kyon|kyu|kyun|kahan|kaha|kaun|sakt\w*|milega|milegi|hoga|hogi|chalega|what|how|when|why|where|which|can|could|is|are|do|does|will)\b/i;
/** A real question (not "hi", not a single word) the bot had no answer for. */
export function looksLikeQuestion(text: string): boolean {
  const s = clean(text);
  return s.length >= 8 && s.split(" ").length >= 2 && Q_WORD.test(s);
}
export const QUESTION_FORWARDED =
  "🙏 आपका सवाल हमारे स्टाफ को भेज दिया है — जल्द ही यहीं जवाब मिलेगा।\n" +
  "तब तक: 1 ड्राफ्ट, 2 खर्च / गाइडलाइन, 3 मेरा काम, 4 स्टाफ से बात। कार्यालय फ़ोन: 78984 75648";
