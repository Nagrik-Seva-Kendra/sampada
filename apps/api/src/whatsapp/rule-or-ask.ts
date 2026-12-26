/**
 * With the assistant on (WA_ANSWER_ALL) the bot's old word rules keep only what is surely theirs. "नक्शा पास कराने की
 * फीस", "सोने का रेट", "वसीयत बदल सकते हैं क्या" hold a word of a rule but ask something else: those are the
 * assistant's. Pure (rule-or-ask.spec.ts).
 */
import { costAsked, costDocOf } from "./cost-docs.js";
import { isGuideMeaning } from "./customer-faq.js";
import { wantsDeedMade } from "./document-words.js";
import { isEveryday } from "./everyday-words.js";
import { guideFacts, placeNamed } from "./guideline-chat.js";
import { normDigits } from "./intake-rules.js";
import { asksGuideline, type MenuChoice, parseMoney } from "./wa-smart.js";
import { asksAround } from "../tasks/task-rules.js";

/** Fees and prices that are no deed's cost and no land's rate. */
const OTHER_FEE =
  /नक्श|नकल|नक़ल|कॉपी|प्रतिलिपि|प्रमाणित|सीमांकन|नपती|नामांतर|नामान्तर|डायवर्[सज]न|खसर|खतौन|कोर्ट|अदालत|वकील|मुकदम|केस|नोटिस|पुलिस|लाइसेंस|वेंडर|ब्याज|किस्त|बिजली|कनेक्शन|पेट्रोल|डीज़?ल|(?<![\u0900-\u097f])(?:गैस|सोन[ाे]|चाँदी|चांदी|गेहूं|गेहूँ|दूध|सीमेंट|सरिया|रेत|ईंट|नल|पानी|आय|जाति|राशन|समग्र|पासपोर्ट|लाड़ली|किसान)(?![\u0900-\u097f])|(?<![a-z])(?:naksha|naksh[ae]|nakal|copy|copies|certified|duplicate|see?mankan|napti|naptee|namantaran|namantran|mutation|diversion|diversan|khasr[ae]|khatauni|court|vakil|wakil|lawyer|advocate|case|mukadma|notice|police|fir|licen[cs]e|laisens|vendor|vender|byaj|biyaj|interest|emi|cibil|bijli|connection|electricity|petrol|diesel|gas|cng|cylinder|sone|sona|gold|chandi|silver|gehu|gehun|wheat|soyabean|sarso|mandi|sabzi|sabji|doodh|dudh|milk|cement|sariya|reti|gitti|eent|dollar|share|sensex|nifty|nal|paani|water|property\s*tax|samagra|aadhaa?r|adhar|pan\s*card|ration|passport|kisan|ladli|awas|yojana|patwari|tehsildar|jati|aay)(?![a-z])/i;
/** Building a house is no registry. */
const BUILDING = /बनान[ेा]|बनवान[ेा]\s*(?:का|में)|मरम्मत|(?<![a-z])(?:banane|banwane|construction|repair|marammat)(?![a-z])/i;
const PRICE = /कितन|खर्च|फ\u093c?ीस|शुल्क|ड्यूटी|लगेगा|लगता|चार्ज|(?<![a-z])(?:kitn[a-z]*|kharch[a-z]*|cost|fees?|shulk|duty|lagega|lagegi|lagta|lagti|charges?|how\s+much|percent|hisa+b)(?![a-z])/i;
/** "रेट" and "भाव" only as words of their own: not in आर्बिट्रेटर, मजिस्ट्रेट, प्रभाव. */
const RATE = /(?<![\u0900-\u097f])(?:रेट|भाव(?!न))|सरकारी\s*(?:दर|कीमत|मूल्य)|सर्किल|कलेक्टर\s*दर|(?<![a-z])(?:rates?|bhaa?v|circle\s*rate|sarkari\s*(?:dar|keemat|kimat))(?![a-z])/i;
/** How, when, whether: not how much. */
const HOW = /कैसे|कैसा|सकत|ज\u093c?रूरी|क्यों|(?<![\u0900-\u097f])(?:कब|किसको|कहाँ|कहां)(?![\u0900-\u097f])|(?<![a-z])(?:kaise|kese|kaisa|sakt[aei]|skt[aei]|jaruri|zaroori|zaruri|jaroori|kyon|kyu|kyun|kab|kisko|kaha|kahan|can|why|when|where|valid|sahi)(?![a-z])/i;
/** "स्टाम्प ड्यूटी कौन देगा", "guideline kab badhegi": who pays and when it changes, not how much. */
const WHO_PAYS =
  /(?:कौन|किसे|किसको|किसके\s*(?:ऊपर|जिम्मे)|(?<![a-z])(?:kaun|kon|koun|kise|kisko|who|whom)(?![a-z])).{0,40}?(?:देगा|देता|देती|भरेगा|भरता|देना|भरना|(?<![a-z])(?:dega|deta|deti|dete|denge|bharega|bharta|bharna|dena|deg[ai]|pays?|paid|bears?)(?![a-z]))|(?<![a-z])(?:pays?|paid|bears?)(?![a-z]).{0,30}(?<![a-z])(?:who|whom)(?![a-z])/i;
const WHEN_NEW = /(?:कब|कब\s*से|कितनी\s*बार|(?<![a-z])(?:kab|when)(?![a-z])).{0,30}(?:बढ़|बढ|बदल|लागू|नई|नयी|(?<![a-z])(?:badh[a-z]*|barh[a-z]*|badal[a-z]*|badl[a-z]*|lagu|nay[ai]|new|change[a-z]*|increase[a-z]*|revis[a-z]*)(?![a-z]))/i;
/** "guideline aur market rate me kya antar hai": what the words mean. */
const DIFFERENCE = /अंतर|अन्तर|फ\u093c?र्क|(?<![a-z])(?:antar|anter|fark|farak|farq|difference)(?![a-z])/i;
/** The paper itself: "50 का स्टाम्प चाहिए", "100 रुपये के स्टाम्प पर लिखा". */
const STAMP_PAPER = /(?:स्टा(?:म्|ं)प|(?<![a-z])stamps?)(?:\s*(?:पेपर|paper))?\s*(?:पर|पे|चाहिए|कहाँ|कहां|मिल|खरीद|par|pe|chahiye|chaiye|kaha|kahan|mil[a-z]*|kharid[a-z]*|khareed[a-z]*)(?![a-z])|(?:स्टा(?:म्|ं)प|(?<![a-z])stamp)\s*(?:पेपर|paper)/i;
const ORDER = /ड्राफ्ट|ड्राफ़्ट|बनवान|बनवा\s*द|बना\s*द|चाहिए|(?<![a-z])(?:draft|banwan[aie]|bana\s*d[oe]|bana\s*dog[ei]|bnwan[aie]|chahiye|chaiye)/i;
const MUTATION = /नामांतरण|नामान्तरण|namantaran|namantran|mutation|दाखिल\s*खारिज|dakhil\s*kharij|नाम\s*(कब\s*)?चढ़|naam\s*(kab\s*)?chadh/i;
const WANTS_MUTATION = /कर(?:वा|ा)(?:ना|नी|ने)?|करना\s*है|कर\s*दो|चाहिए|(?<![a-z])(?:kar(?:wa|va|a)n[aie]|karna\s*hai|kar\s*do|chahiye|chaiye|krna\s*h)/i;
const OWN_WORK = /मेरा\s*काम|हमारा\s*काम|अनुरोध|(?<![a-z])(?:mera\s*kaa?m|hamara\s*kaa?m|mere\s*kaa?m|request|status|pahuncha)(?![a-z])/i;
const DEED = /रजिस्ट|विलेख|डीड|बैनाम|(?<![a-z])(?:rag[ie]*st\S*|reg[ie]*st\S*|rgistr\S*|rjst\S*|deed|bainama)/i;
const LAND_RECORD = /खसर|खतौन|भूलेख|नक्श|(?<![a-z])(?:khasr[ae]|khatauni|bhulekh|naksh[ae]|b-?1)(?![a-z])/i;

const OUR_OFFICE = /ऑफि?स|ऑफ़िस|दफ\u093c?्तर|नागरिक\s*सेवा|(?<![a-z])(?:off?ic|off?ice|ofc|daftar|nsk|nagrik\s*seva)(?![a-z])/i;
/** Another office than this one: its hours and address are looked up. */
const OTHER_OFFICE =
  /रजिस्ट्रार|(?:रजिस्ट्री|पंजीयन|उप\s*पंजीयक)\s*(?:का\s*)?(?:ऑफि?स|ऑफ़िस|कार्यालय)|तहसील|नगर\s*निगम|नगर\s*पालिका|बैंक|कलेक्ट|पुलिस|थान[ाे]|कोर्ट|अदालत|आधार|पासपोर्ट|बिजली|डाकघर|आरटीओ|जनपद|पंचायत|(?<![a-z])(?:registrar|(?:rag[ie]*st\S*|reg[ie]*st\S*|rjst\S*)\s*(?:ka\s*)?(?:off?ic|off?ice|ofc)|tehsil\S*|tahsil\S*|nagar\s*nigam|nagar\s*palika|bank|collect\S*|kalekt\S*|police|thana|court|aa?dhaa?r|passport|bijli|post\s*office|rto|panchayat|gda|sdm|sdo|head)(?![a-z])/i;
const OPEN = /खुल|बंद\s*(?:रहत|रहेग|होत|होग|है)|समय|टाइम|छुट्टी|कितने\s*बजे|(?<![a-z])(?:khul\S*|band\s*(?:reh\S*|rah\S*|hot\S*|hog\S*|hai)|time|timing\S*|samay|chh?utt?i|kitne\s*baje|open|opens|close|closes|closed)(?![a-z])/i;
const PLACE = /कहाँ|कहां|किधर|पता|एड्रेस|लोकेशन|नक्शा|(?<![a-z])(?:kaha|kahan|kahaan|kidhar|address|adress|location|lokesan|where|map|rasta)(?![a-z])/i;
const DAY_NAMED = /रविवार|इतवार|शनिवार|सोमवार|त्यौहार|(?<!\p{L})(?:आज|कल)(?!\p{L})|(?<![a-z])(?:sunday|saturday|monday|itwar|ravivar|shanivar|aaj|kal|today|tomorrow|holiday)(?![a-z])/iu;
/** This office's days, hours or address, and nothing else ("Sunday ko khula hai kya", "aapka office kahan hai"). */
export function asksOffice(text: string): boolean {
  const s = text.trim();
  if (s.split(/\s+/).length > 9 || OTHER_OFFICE.test(s) || PROPERTY_SAID.test(s)) return false;
  if (OUR_OFFICE.test(s)) return OPEN.test(s) || PLACE.test(s);
  return (DAY_NAMED.test(s) && /खुल|बंद|छुट्टी|(?<![a-z])(?:khul\S*|band|chh?utt?i|open|closed?)(?![a-z])/i.test(s)) || /^(?:आपका\s*|अपना\s*|(?:aa?pka|apna|your)\s*)?(?:पता|एड्रेस|लोकेशन|address|adress|location)(?:\s*(?:क्या\s*है|बताओ|बताइए|भेजो|भेजिए|दो|दीजिए|kya\s*hai|batao|bataiye|btao|bhejo|bhejiye|bhej\s*do|do|please|pls|send\s*karo))*\s*[?.!]*$/i.test(s);
}
const PROPERTY_SAID = /रजिस्ट्री|रजिस्टर|मकान|प्लॉट|ज\u093c?मीन|दुकान|फ\u093c?्लैट|खसर|नामांतर|(?<![a-z])(?:rag[ie]*st\S*|reg[ie]*st\S*|makaa?n|plots?|zam[ie]+n|jam[ie]+n|dukaa?n|flat|khasr\S*|namantaran|slot|case|khata)(?![a-z])/i;

/** Words that say something of their own, beside everyday words, numbers and the names of a cost. */
const leftOver = (text: string): string[] =>
  (normDigits(text).toLowerCase().normalize("NFC").match(/[a-z]+|[\u0900-\u097f]+/g) ?? []).filter((w) => w.length > 1 && !isEveryday(w) && !COST_WORD.test(w));
const COST_WORD =
  /^(?:guide|line|guideline|rate|rates|registration|panjiyan|plot|makan|dukan|flat|zameen|jameen|zamin|jamin|property|sampatti|ghar|percent|sarkari|hai|he|ka|ki|ke|k|me|mein|mai|may|par|pe|the|of|is|for|and|गाइडलाइन|गाइड|लाइन|रेट|पंजीयन|प्लॉट|प्लाट|मकान|दुकान|ज़मीन|जमीन|संपत्ति|घर|प्रतिशत|सरकारी|है|का|की|के|में|पर|मध्यप्रदेश|मप्र|mp|madhya|pradesh)$/;

/** A deed's cost, the percentage of stamp, or the rate of a place: the calculator's own questions. */
export function forCalculator(text: string): boolean {
  if (DIFFERENCE.test(text)) return false;
  if (isGuideMeaning(text)) return true;
  if (OTHER_FEE.test(text) || STAMP_PAPER.test(text) || BUILDING.test(text) || WHO_PAYS.test(text) || WHEN_NEW.test(text)) return false;
  const f = guideFacts(text);
  const known = parseMoney(text) !== null || !!f.area;
  const place = !!f.ward || !!placeNamed(text);
  if (HOW.test(text) && !known && !place) return false;
  const rate = RATE.test(text) || asksGuideline(text);
  if (!PRICE.test(text) && !rate) return known && costAsked(text);
  if (known || costDocOf(text) !== null) return true;
  if (rate) return place || !!f.type || !leftOver(text).length;
  return !!f.type || !leftOver(text).length;
}

/** A court's order, decree or auction: asked about, it has to be explained first; ordered ("... par vikray patra banwana hai"), it has a talk of its own. */
const COURT_MATTER =
  /न्यायालय|अदालत|कोर्ट|डिक्री|डिग्री\s*के\s*पालन|निष्पादन\s*प्रकरण|आर्बिट्रेट|मध्यस्थ|कुर्की|नीलाम|(?<![a-z])(?:court|adaa?lat|nyayalaya?|decree|dikree|dikri|arbitrat[a-z]*|auction|nee?laa?mi?|kurki)(?![a-z])/i;

/**
 * Would an old rule take this although it asks something else? Then the assistant answers it. `choice` = the menu
 * option its words point to (parseMenuChoice).
 */
export function forAssistant(text: string, choice: MenuChoice | null): boolean {
  if (/^\s*\d{1,2}\s*[.)।]?\s*$/.test(normDigits(text)) || text.trim().split(/\s+/).length < 2) return false;
  // "कोर्ट की डिक्री पर विक्रय पत्र का ड्राफ्ट है किसी के पास": a draft, but one that has to be explained first.
  if (asksAround(text)) return true;
  const wanted = wantsDeedMade(text);
  if (COURT_MATTER.test(text)) return !wanted || !ORDER.test(text) || /[?？]/.test(text);
  // "खसरे में गलत नाम है": the tehsil's record, no correction deed; "registry me khasra number galat" is one.
  if (wanted) return (wanted.id === "amendment" && LAND_RECORD.test(text) && !DEED.test(text)) || (HOW.test(text) && !ORDER.test(text));
  if (choice === 2 || costAsked(text) || RATE.test(text) || asksGuideline(text)) return !forCalculator(text);
  if (MUTATION.test(text)) return HOW.test(text) || /[?？]/.test(text) || PRICE.test(text) || !WANTS_MUTATION.test(text) || text.trim().split(/\s+/).length > 9;
  if (choice === 3) return !OWN_WORK.test(text) && text.trim().split(/\s+/).length > 3;
  return false;
}
