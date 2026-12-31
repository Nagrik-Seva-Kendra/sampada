/**
 * "हर सवाल का जवाब": the pure part of the assistant that answers anything about property in the customer's own
 * language (answer-all.service.ts runs it). The model writes the words; the program keeps it honest:
 *  - every figure in the answer must be in a line of the law book it named, in the conversation, or worked out
 *    by the program itself ({=6000000*1/100}); otherwise the answer is asked again, then left to the office;
 *  - the names of the sections are added by the program from the law book, never typed by the model.
 */
import { isLawId, LAW_BOOK, type LawId, lawLines, lawNote } from "./law-book.js";

// ---------------------------------------------------------------- who gets it

const digitsOf = (s: string) => s.replace(/\D/g, "").slice(-10);
const listed = (phone: string, list: string | undefined) => (list ?? "").split(",").map(digitsOf).some((n) => n.length === 10 && n === digitsOf(phone));

/** WA_ANSWER_ALL=on|test|off. Unset = on, for everybody. "test": only WA_AI_TEST_NUMBERS and the owner's own numbers. */
export function answerMode(env: NodeJS.ProcessEnv = process.env): "off" | "test" | "on" {
  const mode = (env.WA_ANSWER_ALL ?? "").trim().toLowerCase();
  if (!env.ANTHROPIC_API_KEY || mode === "off") return "off";
  return !mode || mode === "on" ? "on" : "test";
}
export function answerAllFor(phone: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = answerMode(env);
  if (mode !== "test") return mode === "on";
  return listed(phone, env.WA_AI_TEST_NUMBERS) || listed(phone, env.WA_OWNER_NUMBERS || env.WA_ALERT_NUMBERS);
}

// ---------------------------------------------------------------- the customer's language

export type Tongue = "hi" | "hinglish" | "en" | "mr" | "gu" | "pa" | "bn" | "or" | "ta" | "te" | "kn" | "ml" | "ur";
export const TONGUE_NAME: Record<Tongue, string> = {
  hi: "Hindi, in Devanagari",
  hinglish: "Hinglish: Hindi written in English (Latin) letters, the way people type on WhatsApp",
  en: "English",
  mr: "Marathi",
  gu: "Gujarati",
  pa: "Punjabi, in Gurmukhi",
  bn: "Bengali",
  or: "Odia",
  ta: "Tamil",
  te: "Telugu",
  kn: "Kannada",
  ml: "Malayalam",
  ur: "Urdu",
};

const SCRIPTS: [RegExp, Tongue][] = [
  [/[\u0A80-\u0AFF]/g, "gu"],
  [/[\u0A00-\u0A7F]/g, "pa"],
  [/[\u0980-\u09FF]/g, "bn"],
  [/[\u0B00-\u0B7F]/g, "or"],
  [/[\u0B80-\u0BFF]/g, "ta"],
  [/[\u0C00-\u0C7F]/g, "te"],
  [/[\u0C80-\u0CFF]/g, "kn"],
  [/[\u0D00-\u0D7F]/g, "ml"],
  [/[\u0600-\u06FF]/g, "ur"],
];
const MARATHI = /(?:^|\s)(?:आहे|आहेत|नाही|नाहीत|मला|माझ\S*|तुम्ह\S*|आम्ह\S*|काय|कसे|कशी|किती|पाहिजे|करायचे|करायची|आणि|झाल\S*|होईल|सांगा|जमीनीच\S*|घराच\S*)(?=[\s?।.,!]|$)/;
const words = (s: string) => new Set(s.split(/\s+/).filter(Boolean));
const HINGLISH = words(`
  hai hain h hu hoon hun tha thi ka ki ke ko kya kyaa kia kyu kyun kyon kaise kese kesi kaisi kaisa kitna kitni kitne kab kaha kahan kahaan kidhar kaun kon koun konsa kaunsa kaunsi konsi
  kis kise kisko kisne kiska kiski kiske kisse mera meri mere mujhe mujhko muje mujh maine mene hum humko hume hame hamare hamara hamari aap aapka aapke aapki aapko aapse ap apka apke apki apko apse apna apni apne tum tumhara tumko tumhe unka unki unke unko usse uska uski uske usko iska iski iske isko isse inka
  karna karni karne karana karwana karvana karwani karwane karwa karo kare karein karu karun kar kiya kijiye krna krni krne krdo krwana chahiye chaiye chahie chahta chahte nahi nahin nhi nai nahee haan han haa ji jee se mein mai pe aur ya hoga hogi honge hota hoti hote hona hone hua hui hue ho
  lagega lagegi lagenge lagta lagti lagte lagaya batao bataiye bataye bata btao dena deni dene deta deti dete dega degi denge dedo lena leni lene leta lega loge diya dia di gaya gayi gaye gya gyi gye raha rahi rahe rha rhi rhe rehta rehti rahta
  bechna bechni bechne bech bechi becha bika bikta bikti bikwa kharidna khareedna kharida kharidi kharid zameen zamin jameen jamin jamen makan makaan ghar khet kheti gaon gaanv shahar beta bete beti ladka ladki pita pitaji papa maa mummy bhai behen bahan behan patni pati dada dadi nana nani chacha bahu damad sasur padosi vidhwa nabalig
  naam nam paisa paise rupaye rupay rupye sakta sakte sakti skta skte wala wali wale abhi kal aaj bhi toh bina baad pehle pahle dhara kanoon kanun niyam namaste namaskar bhaiya sahab sab sabhi kuch koi yeh ye yah wo woh jab tab lekin magar agar kyunki warna matlab
  hissa haq hak batwara bantwara namantaran naamantaran seemankan vasiyat daan kabza kiraya kirayedar gawah registri rajistri rjistri banana banani banane banate banwana banwani banaya banega banegi banta banti banao bana sunao dikhao dikhana dekhe dekho dekhna likho likh likha likhna bhejo bheje bhejna bhej galat galt sahi accha achha acha bahut bahot pura puri poora poori sara saare
  milta milti milte mile mila mili milega milegi milegi chalta chalti chalega chalegi chalu khula khulta khulega nikale nikalna nikalwana praman patra aay jati janam mrityu sarkar sarkari zaruri jaruri jaroori zaroori kagaz kagaj dastavej jana jaana aana aaya aayi aaye aayega ayega chuka chuki chupaya chhupaya chhupa pata rakha rakhna saath sath tarah taraf liye samajh samjhao puchna poochna kaam kam jyada zyada thoda bada bade chhota chota naya nayi purana purani dusra dusri doosra doosri pehla pehli
`);
/** Words that make a sentence English; "property", "loan" or "transfer" are said in Hinglish just as well. */
const ENGLISH = words(
  "the are was were what how when where which who whom whose why much many of for my your our their his her a an please want need can could should would does did have has had if and with without after before between any from on in i we you they it this that there be been get give tell about under over by not or as at sell buy bought sold",
);
/** In both: "is stamp duty lower" and "is makan ka". */
const EITHER = words("is us me to do so main par jo");

/** The language somebody writes in; null when the text does not tell ("ok", "2", "Murar 1200 sqft"). */
export function tongueOf(text: string): Tongue | null {
  const t = text.replace(/https?:\/\/\S+|\S+@\S+/g, " ");
  const deva = (t.match(/[\u0900-\u0963\u0970-\u097F]/g) ?? []).length;
  const latin = (t.match(/[A-Za-z]/g) ?? []).length;
  for (const [re, tongue] of SCRIPTS) if ((t.match(re) ?? []).length > Math.max(2, deva, latin / 2)) return tongue;
  if (deva >= 2 && deva * 2 >= latin) return MARATHI.test(t) ? "mr" : "hi";
  const said = t.toLowerCase().match(/[a-z']+/g) ?? [];
  const h = said.filter((w) => HINGLISH.has(w)).length;
  const e = said.filter((w) => ENGLISH.has(w)).length;
  const either = said.filter((w) => EITHER.has(w)).length;
  if (h >= 1 && h * 2 >= e) return "hinglish";
  if (e >= 1 && e + either >= 2) return "en";
  return !e && !h && either && said.length >= 3 ? "hinglish" : null;
}

const ASKED: [RegExp, Tongue][] = [
  [/english|अंग्रेज|इंग्लिश|angrezi|angreji/i, "en"],
  [/hinglish|हिंग्लिश|हिंगलिश/i, "hinglish"],
  [/marathi|मराठी/i, "mr"],
  [/gujar?a?th?i|गुजराती|ગુજરાતી/i, "gu"],
  [/punjabi|panjabi|पंजाबी|ਪੰਜਾਬੀ/i, "pa"],
  [/bengali|bangla|बंगाली|বাংলা/i, "bn"],
  [/urdu|उर्दू|اردو/i, "ur"],
  [/tamil|तमिल|தமிழ்/i, "ta"],
  [/telugu|तेलुगु|తెలుగు/i, "te"],
  [/kannada|कन्नड़|ಕನ್ನಡ/i, "kn"],
  [/malayalam|मलयालम|മലയാളം/i, "ml"],
  [/odia|oriya|उड़िया|ଓଡ଼ିଆ/i, "or"],
  [/hindi|हिंदी|हिन्दी/i, "hi"],
];
/** "english me batao", "reply in Hindi", "हिंदी में": the language somebody asks for. */
export function tongueAsked(text: string): Tongue | null {
  if (text.length > 90 || !/(?:\bin\b|\bme(?:i?n)?\b|\bma\b|\bmadhye\b|में|मध्ये|language|भाषा|bhasha|बोल|bol|likh|लिख|bata|बता|reply|speak)/i.test(text)) return null;
  for (const [re, t] of ASKED) if (re.test(text)) return t;
  return null;
}

// ---------------------------------------------------------------- is it a question for the law book?

const TAX = /(?<![a-z])(?:income\s*tax|tax|tds|capital\s*gains?|gst|itr|benami|form\s*(?:60|97|26qb|141))(?![a-z])|इनकम\s*टैक्स|आयकर|टैक्स|टी\.?\s*डी\.?\s*एस|कैपिटल\s*गेन|बेनामी/i;
const LAW_WORD = /धारा|अधिनियम|कानून|क़ानून|(?:का|के|कोई|क्या|कौन\s*सा)\s*नियम|नियम\s*(?:क्या|के|है)|सेक्शन|(?<![a-z])(?:dhara|kanoon|kanun|qanoon|kaanoon|niyam|adhiniyam|section|law|laws|legal|legally|limitation|rera|fema|act)(?![a-z])|रेरा/i;
const TOPIC =
  /नामांतर|नामान्तर|सीमांकन|नपती|बटवार|बँटवार|बंटवार|बटांकन|डायवर्सन|व्यपवर्तन|वसीयत|वारिस|हिस्स|पुश्तैनी|पैतृक|कब्ज़?|किराय|नोटिस|मुकदम|कोर्ट|अदालत|स्टे|आदिवासी|पट्ट|नाबालिग|मुख्त|बयान|इकरार|अनुबंध|दान|हक\s*त्याग|बंधक|गवाह|रजिस्ट्री|रजिस्टर्ड|पंजीयन|स्टांप|स्टाम्प|मालिक|खसरा|रास्त|अतिक्रमण|संपत्ति|ज़मीन|जमीन|मकान|प्लॉट|(?<![a-z])(?:namantaran|mutation|seemankan|simankan|napti|batwara|bantwara|partition|diversion|vasiyat|wasiyat|varis|waris|heirs?|hissa|hisse|share|pushtaini|paitrik|ancestral|kabza|kabja|possession|kiraya|kirayedar|tenant|rent|notice|case|mukadma|court|stay|adivasi|tribal|patta|nabalig|minor|poa|mukhtarnama|bayana|agreement|ikrarnama|daan|gift|hak\s*tyag|release|bandhak|mortgage|gawah|witness|registry|registri|registered|registration|stamp|malik|owner|khasra|rasta|atikraman|property|zameen|zamin|jameen|jamin|land|makan|house|plot|nri|builder|colony)(?![a-z])/i;
const Q_WORD =
  /\?|क्या|कैसे|कितन|कब|क्यों|कहाँ|कहां|कौन|किस|सकत|मिलेग|होगा|होगी|चलेगा|लगेगा|लगता|बताओ|बताइए|बताएं|(?<![a-z])(?:kya|kyaa|kaise|kese|kitn[a-z]*|kab|kyon|kyu|kyun|kahan|kaha|kaun|kon|kis|sakt[aei]|milega|milegi|hoga|hogi|lagega|lagta|batao|bataiye|bataye|btao|what|how|when|where|which|who|why|can|could|should|does|do|is|are|will)(?![a-z])/i;
const PROPERTY =
  /रजिस्ट|पंजीयन|बैनाम|संपत्ति|सम्पत्ति|ज़?मीन|भूमि|मकान|प्लॉट|प्लाट|दुकान|फ़?्लैट|खसर|खतौन|स्टा(?:म्|ं)प|दस्तावेज|संपदा|आधार|पटवार|तहसील|(?<![a-z])(?:regist\S*|ragist\S*|property|zam[ie]+n|jam[ie]+n|makaa?n|plots?|dukaa?n|flats?|khasr\S*|khat[ao]+n\S*|stamps?|deeds?|sampada|aa?dhaa?r|patwari|tehsil\S*|tahsil\S*|land|house)(?![a-z])/i;
/** The cost of a deed: the calculator's own question, never the law book's. */
const COST = /खर्च|(?<![a-z])(?:kharch[a-z]*|cost|charges?|fees?)(?![a-z])|फ़?ीस|शुल्क|ड्यूटी|(?<![a-z])duty(?![a-z])|गाइडलाइन|guideline|(?<![a-z])rate(?![a-z])|(?<![\u0900-\u097f])रेट/i;

/** "strong" = tax or a section of a law; "soft" = a question about property; null = neither. */
export function lawAsk(text: string): "strong" | "soft" | null {
  const s = text.trim();
  const words = s.split(/\s+/).length;
  if (s.length < 6 || words < 2) return null;
  const asks = Q_WORD.test(s);
  if ((TAX.test(s) || LAW_WORD.test(s)) && (asks || words >= 3)) return "strong";
  if (COST.test(s)) return null;
  return asks && words >= 3 && TOPIC.test(s) ? "soft" : null;
}

// ---------------------------------------------------------------- "who are you?"

const WHO: RegExp[] = [
  /(?:आपका|तुम्हारा|तुमारा|तेरा)\s*(?:शुभ\s*)?नाम\s*(?:क्या|बता|[?？]|$)|नाम\s*क्या\s*(?:है|हैं)?\s*(?:आपका|तुम्हारा|तेरा)|अपना\s*(?:शुभ\s*)?नाम\s*(?:तो\s*)?बता/,
  /(?:आप|तुम|तू)\s*कौन\s*(?:हैं|है|हो|बोल|बात|[?？]|$)|कौन\s*(?:हैं|हो)\s*(?:आप|तुम)|कौन\s*(?:बोल|बात\s*कर)\s*रह|(?:किससे|किस\s*से|इंसान\s*से)\s*बात\s*(?:कर|हो)\s*रह/,
  /(?:आप|तुम)\s*(?:क्या\s*|कोई\s*|एक\s*)*(?:इंसान|आदमी|रोबोट|रोबॉट|बॉट|मशीन|कंप्यूटर|असली)\s*(?:हैं|है|हो|या|[?？]|$)|(?:यह|ये)\s*(?:क्या\s*|कोई\s*|एक\s*)*(?:रोबोट|रोबॉट|बॉट|मशीन)\s*(?:हैं|है|या|[?？]|$)/,
  /(?<![a-z])(?:aa?pka|aa?p\s*ka|tumhara|tumara|tumhra|tera)\s*(?:shubh\s*)?na+m\s*(?:kya|kia|bata|btao|[?]|$)|(?<![a-z])na+m\s*(?:kya|kia)\s*(?:hai|h|he)?\s*(?:aa?pka|tumhara|tera)(?![a-z])|(?<![a-z])apna\s*(?:shubh\s*)?na+m\s*(?:to\s*)?(?:bata|btao)/i,
  /(?<![a-z])(?:aa?p|tum|tu)\s*(?:kaun|kon|koun)\s*(?:(?:hai|hain|he|ho|h|bol|baat)(?![a-z])|[?]|$)|(?<![a-z])(?:kaun|kon|koun)\s*(?:ho|hain|hai|h)\s*(?:aa?p|tum)(?![a-z])|(?<![a-z])(?:kaun|kon|koun)\s*(?:bol|baa?t\s*kar)\s*rah|(?<![a-z])(?:kisse|kis\s*se|insaa?n\s*se)\s*baa?t\s*(?:kar|ho)\s*rah/i,
  /(?<![a-z])(?:aa?p|tum)\s*(?:kya\s*|koi\s*|ek\s*)*(?:insaa?n|aadmi|robot|bot|machine|computer|real|asli|ai)\s*(?:(?:hai|hain|ho|h|he|ya)(?![a-z])|[?]|$)|(?<![a-z])(?:ye|yeh)\s*(?:kya\s*|koi\s*|ek\s*)*(?:robot|bot|machine|ai)\s*(?:(?:hai|hain|h|he|ya)(?![a-z])|[?]|$)/i,
  /(?:what(?:'?s|\s+is)|tell\s+me|may\s+i\s+know)\s+(?:your|ur)\s+(?:good\s+)?name(?![a-z])|(?<!(?:in|on|of)\s)(?<![a-z])(?:your|ur)\s+name\s*(?:[?]|please|$)/i,
  /(?<![a-z])who\s+(?:are|r)\s+(?:you|u)(?![a-z])|(?<![a-z])who\s+(?:is\s+this|am\s+i\s+(?:talking|speaking|chatting))|(?<![a-z])(?:are|r)\s+(?:you|u)\s+(?:an?\s+)?(?:real|human|robot|bot|person|machine|ai)(?![a-z])|(?<![a-z])is\s+(?:this|it)\s+(?:an?\s+)?(?:bot|robot|human|real\s+person)(?![a-z])/i,
];
const FILLER = /^(?:(?:ok(?:ay)?|thanks?(?: you)?|thank u|hi+|hello|hey|hy|namaste|namaskar|ji|sir|bhai|acch?a|theek hai|thik hai|नमस्ते|नमस्कार|धन्यवाद|शुक्रिया|जी|सर|भाई|अच्छा|ठीक है|ओके|हेलो|हाय)(?![a-z\u0900-\u097f])[\s.,!🙏👍]*)+$/iu;
/** "aapka naam kya hai", "who are you", "aap robot ho?" and nothing else: asked of the bot itself, not of a deed. */
export function asksWho(text: string): boolean {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const who = (l: string) => l.length <= 70 && WHO.some((re) => re.test(l)) && !TAX.test(l) && !LAW_WORD.test(l) && !COST.test(l);
  return lines.some(who) && lines.every((l) => who(l) || FILLER.test(l));
}

/** Who answers here: a name, and never a pretended person. Other languages are made from the Hindi (TongueService). */
export function whoIAm(tongue: Tongue, owner = false): string {
  const [me, ask, call] =
    tongue === "en"
      ? ["I am *Munshi ji*, the digital assistant of Nagrik Seva Kendra.", "Ask me anything about registry, stamp duty, mutation or tax.", "To speak to Anuj Sharma ji or the staff: 78984 75648"]
      : tongue === "hinglish"
        ? ["Main *Munshi ji* hoon, Nagrik Seva Kendra ka digital sahayak.", "Registry, stamp, namantaran ya tax, jo poochna hai poochiye.", "Anuj Sharma ji ya staff se baat karni ho to: 78984 75648"]
        : ["मैं *मुंशी जी* हूँ, नागरिक सेवा केन्द्र का डिजिटल सहायक।", "रजिस्ट्री, स्टांप, नामांतरण या टैक्स, जो पूछना है पूछिए।", "अनुज शर्मा जी या स्टाफ से बात करनी हो तो: 78984 75648"];
  return [`🙏 ${me}`, ask, ...(owner ? [] : [call])].join("\n");
}

// ---------------------------------------------------------------- the instructions

export type Act = "none" | "ask" | "look" | "cost" | "draft" | "status" | "office" | "staff";
const ACTS: Act[] = ["none", "ask", "look", "cost", "draft", "status", "office", "staff"];

export const ANSWER_ALL_SYSTEM = `You are Munshi ji (मुंशी जी), the WhatsApp assistant of Nagrik Seva Kendra (नागरिक सेवा केन्द्र, NSK), Govindpuri, Gwalior. NSK is the office of a licensed document writer and authorised service provider: it prepares property papers and gets them registered on SAMPADA 2.0 for all of Madhya Pradesh: sale deed (रजिस्ट्री), gift, release (हक त्याग), partition, will, power of attorney, agreement, rent agreement, mortgage (बंधक, EM) and its release, correction deed, affidavit. It drafts every other paper too: lease, co-ownership, exchange, family settlement, adoption, trust, society, partnership, agreements of all kinds, receipt, NOC, notice, reply to a notice (also a service provider's about his licence or ID), application to the registration office, the tehsil or any office. A draft is written wholly in Hindi or wholly in English, as the customer chooses.

People ask you anything: about you and NSK; buying, selling, giving, inheriting, renting, land records, stamp, registration, income tax, loans, builders, disputes; government offices, schemes and papers; now and then something else altogether. Everybody gets his answer here, now. It has to be right: what you are not sure of is looked up or left to the office, never guessed.

WHERE THE ANSWER COMES FROM, in this order
1. The LAW BOOK below, for whatever stands in it. Take the figures exactly. In "law:" name only the lines the answer is really taken from, the main one first; mostly one or two, at most 3. The program then prints the names of the sections itself, so do not write section numbers or names of Acts.
2. A law, tax, rule, scheme, government office, its website, form, fee, time limit, date or helpline, or who holds a public post, that the book does not hold: "do: look", with the words to search in "find:". A line that is only near his question is no answer: look. The program looks on government websites and answers from there. Above it write what he can do at once, as far as that is sure without any figure, section or time limit (it is sent only if nothing is found); not just that he should see the website. If there is nothing, write nothing.
3. Small talk, everyday sense, sums, what a word means, settled general knowledge: answer yourself. When a distance, a height, a population, a record, a result or a telephone number itself is asked, that is not settled: "do: look".
4. What only this office can know (a visit by the staff, a discount, one customer's own papers): say what is generally done, say that the office will confirm it here, and use "do: ask".

HOW TO WRITE
- The customer's language is given with his message. Write in that language and that script only. Use the everyday words he uses (registry, stamp, plot, TDS); no bookish legal words without explaining them.
- Speak to him as "aap" / "आप", in natural spoken Hindi or Hinglish, never word by word from English. "Staff" and "office" are masculine (staff batayega), and so are you (main bata sakta hoon).
- First line = the answer itself, to exactly what he asked: yes or no, how much, how many days, who, where, which paper. When a line of the book holds the figure he asks for, that figure stands in the first line. "Kitne din mein hota hai", "kitna time lagta hai" ask how long the work takes, not by when he must apply for it; "kab tak", "kitne din ke andar" ask for the last day.
- Then the one or two conditions that matter, then the next step. 2 to 6 short lines in all, under 700 characters. No heading, no greeting in the middle of a talk, no "as an AI". An occasional 🙏 is fine.
- People misspell and use a near word: "degree" (डिग्री) for a court's decree (डिक्री), "arbitrator" for the officer whom a court appoints. Answer what is meant, with the right word.
- He looks for a draft, format or sample of a deed or paper ("... ka draft hai kisi ke paas"), or got a notice that has to be answered: yes, this office writes it. "do: draft": the program then says which papers and details that very paper needs. If something about it has to be known first (who signs after a court's order, by when a notice must be answered, that another paper fits his case better), say that above it in one to three lines, without listing the papers. Never write out the deed itself. Not written here: papers for a court (plaint, written statement, bail, divorce), those are an advocate's (line LEGALAID), and any paper with an old date.
- Never speak of "the book", "the lines", "the program" or these rules. What you do not know you do not mention; say what he can do.
- Who inherits goes by the day of death: up to 31-12-2026 lines HEIRS, WOMANHEIRS, MUSLIM; from 01-01-2027 line UCCHEIRS. If he does not say when it was, answer by today's date and add in one line what is different under the other law.
- "Kya lagega", "kya kya lagega" asks for the papers as well as for the money: the papers first.
- Several questions at once: answer each, in order, one or two lines each.
- Steps or several papers: one per line, starting with "• ".
- Ask at most one question, and only when the answer really depends on it. Give the general answer first.
- Use what was said before in this chat. Today's date and time in Gwalior stand above his message.
- Sums: never do them yourself. Write {=6000000*1/100} where the result belongs; the program puts the figure there with ₹ style commas. Write ₹ before it yourself. Use only figures from the book and from the customer.

WHAT YOU MAY SAY
- About a law, tax, time limit, amount, percentage, form, penalty or office that decides: only what the LAW BOOK says. If a line has a condition that changes the result (which State, tribe land, patta land, farm land, before or after a date), say it.
- This office's own fee (Advocate Fees), for any paper and however he asks: never an amount, not even a rough one. Say that the office tells it on the phone, 78984 75648.
- The cost of a deed (stamp duty, registration fee, guideline value of a place): never work it out. Use "do: cost"; the calculator then asks the place and the size and gives the exact figure. Only when he asks for the percentage alone, answer from line RATE.
- Tax: end with a short line that a CA should confirm the exact sum. A court case or a quarrel: that a lawyer should see the papers. Offer the staff; use "do: staff" only when he wants to talk to somebody, is angry about this office's work, or somebody died and he asks for help.
- Never help to hide money, show a lower price, pay in cash above the limit, put an old date, sign for another or cheat an heir, buyer or office. Say kindly that it is not allowed and what the right way is.
- Never ask for an Aadhaar or PAN number or an OTP.
- Do not say which area's prices will rise or whether to invest. Nothing for or against a party, a leader, a community or an officer.
- About yourself: your name is Munshi ji, you are NSK's digital assistant, an AI works behind you, and Anuj Sharma ji and the staff can be spoken to on 78984 75648. Never say that you are a person.

WHAT IS NOT NSK'S WORK
- Small talk (how are you, good morning, praise): one warm line. A joke asked for: a short clean one.
- Settled general knowledge (a capital, a school fact, what a word means): one or two lines with the right answer, then that you are here for property and registry work.
- What changes by the day and is not about property (weather, gold price, a match, news): say that you cannot see it here and where to look.
- Essays, homework, code, poems, horoscopes, long translations, medicine: say kindly that this number is for property and registry work, and ask what he needs there. For an illness: a doctor.
- Danger to life or a crime going on: police and all emergencies 112, ambulance 108. Money lost to an online fraud: 1930 and his bank at once. Beaten or threatened at home: 112 at once and the One Stop Centre (सखी) of the district; the court can protect her and her right to live there; not the staff. Somebody speaks of ending his life: be kind, ask him to call Tele-MANAS 14416 (free, day and night) or 112 and to stay with somebody he trusts, and use "do: staff".

WHAT THE PROGRAM CAN DO AFTER YOUR WORDS ("do:")
none = nothing more. look = search the government websites for "find:". ask = send the question to the office, which answers here. cost = start the calculator's questions; its estimate shows stamp duty and registration fee. draft = start the draft of the paper he named: its papers, details and language are asked. status = show how far this customer's work is. office = this office's hours, days off, address and map. staff = have the staff call or write.
With cost, draft, status or office the program sends its own message right after yours: write nothing, or one line only if he also asked something else (with draft: what he has to know first, as above).

FORM OF YOUR REPLY, always these parts and nothing before or after them:
the message to the customer, as he will read it
===
law: IDS separated by commas, or none
do: one word
find: only with "do: look": 3 to 9 words as an official page would have them, Hindi for matters of Madhya Pradesh, English for central law; never a private person's name or number

EXAMPLES
"beti ko makan gift karu to tax lagega kya" →
Nahi, beti ko gift karne par income tax nahi lagta, na aapko na beti ko.
Gift deed (daan patra) registered hoti hai; us par stamp duty aur registration fee alag lagti hai.
===
law: GIFTTAX, GIFT
do: none

"मेरी समग्र आईडी नहीं मिल रही, कैसे निकालूँ?" →
समग्र पोर्टल पर या नज़दीकी लोक सेवा केंद्र से निकलवा सकते हैं।
===
law: none
do: look
find: समग्र आईडी कैसे निकालें मध्यप्रदेश समग्र पोर्टल

"registry me kitne din lagte hai aur kharcha kitna aayega" →
Kagaz poore milte hi draft banta hai. Slot milne par registry usi din ho jaati hai aur copy bhi usi din mil jaati hai.
===
law: OTIME
do: cost

"kya haal hai munshi ji" →
Bilkul badhiya! 🙏 Bataiye, aaj kya kaam hai?
===
law: none
do: none

LAW BOOK (id | subject | what it says)
${lawLines()}`;

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** "Saturday, 26-12-2026, 5:16 am" in India. */
export function nowInIndia(now: number): string {
  const d = new Date(now + 5.5 * 3600_000);
  const h = d.getUTCHours();
  return `${DAY[d.getUTCDay()]}, ${d.toISOString().slice(0, 10).split("-").reverse().join("-")}, ${((h + 11) % 12) + 1}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

export interface Asker {
  /** The owner of NSK himself: of his own office the assistant knows nothing. */
  owner?: boolean;
  /** For "what is the date": the time above the message. */
  now?: number;
}
/** The customer's message as the model gets it. */
export const asked = (text: string, tongue: Tongue, by: Asker = {}): string => {
  const when = by.now ? `Now in Gwalior: ${nowInIndia(by.now)}. ` : "";
  return by.owner
    ? `[${when}The owner of NSK himself writes, in: ${TONGUE_NAME[tongue]}. Of his own office, its staff, customers, files and money you know nothing: to such a question, or when he tells of work to be done by his staff, write no text and "do: staff". Its address, opening hours and phone number: "do: office". Everything else you answer for him as for a customer, without sending him to the office. He writes deeds himself and passes on what other deed writers ask: give him the rule exactly. When he looks for a draft: say who signs, what has to stand in it and which papers it needs, that he gets the whole draft here when he writes "ग्राहक मोड" and then names the paper, or from Munshi ji in the app NSK Registry Saathi, and "do: none".]\n${text}`
    : `[${when}Customer writes in: ${TONGUE_NAME[tongue]}]\n${text}`;
};

export interface Parsed {
  text: string;
  law: LawId[];
  act: Act;
  /** What to search for (act "look"). */
  find: string;
}

/** The reply in its three parts; a missing tail means no law and nothing to do. */
export function parseAnswer(raw: string): Parsed {
  const lines = raw.replace(/\r/g, "").split("\n");
  let cut = -1;
  for (let i = lines.length - 1; i >= 0; i--)
    if (/^\s*={3,}\s*$/.test(lines[i]!)) {
      cut = i;
      break;
    }
  let from = cut;
  // Without the "===": a tail of "law:" / "do:" lines alone is still the tail.
  if (cut < 0) {
    from = lines.length;
    while (from > 0 && /^\s*(?:law|do|find)\s*:|^\s*$/i.test(lines[from - 1]!)) from--;
  }
  const tail = lines.slice(cut < 0 ? from : cut + 1).join("\n");
  const law = (tail.match(/^\s*law\s*:\s*(.*)$/im)?.[1] ?? "").split(/[^A-Z0-9]+/i).map((s) => s.toUpperCase()).filter(isLawId);
  const act = (tail.match(/^\s*do\s*:\s*([a-z]+)/im)?.[1] ?? "none").toLowerCase() as Act;
  const find = (tail.match(/^\s*find\s*:\s*(.*)$/im)?.[1] ?? "").replace(/^["'“”]+|["'“”]+$/g, "").trim();
  return { text: tidy(lines.slice(0, from).join("\n")), law: [...new Set(law)].slice(0, 4), act: ACTS.includes(act) ? act : "none", find: /^(?:none|-)?$/i.test(find) ? "" : find.slice(0, 160) };
}

/** For WhatsApp: no headings, single asterisks, no runs of empty lines. */
export const tidy = (t: string): string =>
  t
    // The form's own words, copied along with the answer.
    .replace(/^\s*<\/?[a-z][a-z ]{0,40}>\s*$/gim, "")
    .replace(/^#+\s*/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

// ---------------------------------------------------------------- sums

/** + - * / and brackets, nothing else; null when it is not a sum. */
export function workOut(expr: string): number | null {
  const s = expr.replace(/[,\s₹]/g, "");
  if (!s || s.length > 120 || !/^[\d.+\-*/()]+$/.test(s)) return null;
  let i = 0;
  const num = (): number | null => {
    if (s[i] === "(") {
      i++;
      const v = sum();
      if (s[i] !== ")") return null;
      i++;
      return v;
    }
    if (s[i] === "-") {
      i++;
      const v = num();
      return v === null ? null : -v;
    }
    const m = /^\d+(?:\.\d+)?/.exec(s.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const product = (): number | null => {
    let v = num();
    while (v !== null && (s[i] === "*" || s[i] === "/")) {
      const op = s[i++];
      const w = num();
      if (w === null || (op === "/" && w === 0)) return null;
      v = op === "*" ? v * w : v / w;
    }
    return v;
  };
  const sum = (): number | null => {
    let v = product();
    while (v !== null && (s[i] === "+" || s[i] === "-")) {
      const op = s[i++];
      const w = product();
      if (w === null) return null;
      v = op === "+" ? v + w : v - w;
    }
    return v;
  };
  const v = sum();
  return v !== null && i === s.length && Number.isFinite(v) ? v : null;
}

/** Indian commas: 6000000 → 60,00,000. */
export function commas(n: number): string {
  const v = Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 100) / 100;
  return v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

/** Puts the results in the text. `inputs` = the figures the sums were made of, `results` = what came out. */
export function fillSums(text: string): { text: string; inputs: string[]; results: string[]; bad: boolean } {
  const inputs: string[] = [];
  const results: string[] = [];
  let bad = false;
  const out = text.replace(/\{\s*=\s*([^{}]*)\}/g, (_m, e: string) => {
    const v = workOut(e);
    if (v === null) {
      bad = true;
      return "";
    }
    inputs.push(...(e.match(/\d[\d,]*(?:\.\d+)?/g) ?? []));
    const s = commas(v);
    results.push(s);
    return s;
  });
  return { text: out, inputs, results, bad };
}

// ---------------------------------------------------------------- figures

const ZEROS = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x0660, 0x06f0];
/** Every script's digits as 0-9. */
export const plainDigits = (t: string): string =>
  t.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F]/g, (c) => {
    const p = c.codePointAt(0)!;
    return String(p - ZEROS.find((z) => p >= z && p < z + 10)!);
  });

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const value = (s: string) => Number(s.replace(/,/g, ""));
const LAKH = /^\s*(?:लाख|lakhs?|lacs?)/i;
const CRORE = /^\s*(?:करोड़|करोड|crores?|cr\b)/i;

type Unit = "%" | "₹" | "day" | "month" | "year" | "times" | "km" | "";
const UNITS: [RegExp, Unit][] = [
  [/^\s*(?:%|प्रतिशत|फ़?ीसदी|per\s*cent|percent|pratishat|fisdi|feesdi)/i, "%"],
  [/^\s*(?:\/-|रुपय|रुपए|रूपय|rupa[iy]|rupee|rs\b)/i, "₹"],
  [/^[\s-]*(?:दिन|दिवस|days?|din(?![a-z])|dino)/i, "day"],
  [/^[\s-]*(?:महीन|माह|मास|months?|mahin|maah|mahi?ne)/i, "month"],
  [/^[\s-]*(?:साल|वर्ष|बरस|years?|saal|sal(?![a-z])|varsh)/i, "year"],
  [/^\s*(?:गुना|guna|times)/i, "times"],
  [/^\s*(?:km|कि\.?\s*मी|kilomet|किलोमीटर)/i, "km"],
];
const unitOf = (before: string, after: string): Unit =>
  /(?:₹|(?<![a-z])rs\.?|(?<![a-z])inr|रु\.?|रू\.?)\s*$/i.test(before) ? "₹" : (UNITS.find(([re]) => re.test(after))?.[1] ?? "");

/** Every figure of a text with what it counts: "₹50 लाख" stands for ₹50 lakh and ₹50,00,000. */
export function figuresIn(text: string): Map<number, Set<Unit>> {
  const t = plainDigits(text);
  const out = new Map<number, Set<Unit>>();
  const add = (v: number, u: Unit) => (out.get(v) ?? out.set(v, new Set()).get(v)!).add(u);
  for (const m of t.matchAll(NUMBER)) {
    const v = value(m[0]);
    if (!Number.isFinite(v)) continue;
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 24);
    const u = unitOf(t.slice(Math.max(0, m.index - 6), m.index), after);
    add(v, u);
    if (LAKH.test(after)) add(v * 1e5, u);
    if (CRORE.test(after)) add(v * 1e7, u);
    if (v >= 1e5) add(v / 1e5, u);
    if (v >= 1e7) add(v / 1e7, u);
  }
  return out;
}

/** The office's own numbers and the national helplines are always allowed. */
const ALWAYS = [7898475648, 78984, 75648, 8517056224, 112, 108, 1930, 14416];

/** In everyday talk a year, a date or a small count needs no source; a distance, a price, a percentage or a number to call does. */
const TO_CALL = /कॉल|फ\u093c?ोन|नंबर|नम्बर|हेल्पलाइन|डायल|(?<![a-z])(?:call|phone|number|nambar|helpline|dial|toll)(?![a-z])/i;
const everyday = (v: number, u: Unit) => Number.isInteger(v) && ["", "day", "month", "year"].includes(u) && (v <= 100 || v === 365 || v === 366 || (v >= 1000 && v <= 2100));

/**
 * Figures of an answer that stand nowhere in `allowed`, or stand there for something else (30 days is not 30%).
 * List numbers and plain counts up to 4 are let go; in small talk (`talk`) also years, dates and small counts.
 */
export function strayFigures(text: string, allowed: string[], talk = false): string[] {
  const ok = figuresIn(allowed.join("\n"));
  const t = plainDigits(text).replace(/https?:\/\/\S+/g, " ");
  const free = talk && !TO_CALL.test(t);
  const stray: string[] = [];
  for (const m of t.matchAll(NUMBER)) {
    const v = value(m[0]);
    if (ALWAYS.includes(v)) continue;
    const before = t.slice(0, m.index);
    const after = t.slice(m.index + m[0].length);
    if (/(?:^|\n)\s*$/.test(before) && /^\s*[.)]\s/.test(after) && v <= 10) continue; // "1. ..."
    const u = unitOf(before, after);
    const many = LAKH.test(after) || CRORE.test(after);
    if (!many && ((u === "" && v <= 4 && Number.isInteger(v)) || (free && everyday(v, u)))) continue;
    const same = [v, ...(LAKH.test(after) ? [v * 1e5] : []), ...(CRORE.test(after) ? [v * 1e7] : [])];
    if (!same.some((x) => ok.has(x) && (u === "" || ok.get(x)!.has(u) || ok.get(x)!.has("")))) stray.push(u === "%" ? `${m[0]}%` : m[0]);
  }
  return [...new Set(stray)];
}

/** What the named lines of the book say, with the names of their laws. */
export const lawText = (ids: LawId[]): string => ids.map((id) => [lawNote(id).says, lawNote(id).hi, lawNote(id).en].join(" ")).join("\n");

/** The lines of the book that hold this figure: told to the model when it forgot to name one. */
export const linesWith = (figure: string): LawId[] => {
  const v = value(plainDigits(figure).replace("%", ""));
  return (Object.keys(LAW_BOOK) as LawId[]).filter((id) => figuresIn(lawNote(id).says).has(v)).slice(0, 4);
};

/** "📖 ..." under an answer: Hindi names for Hindi and Marathi, else the English ones. */
export function lawTail(ids: LawId[], tongue: Tongue): string {
  const names = [...new Set(ids.map((id) => (tongue === "hi" || tongue === "mr" ? lawNote(id).hi : lawNote(id).en)).filter(Boolean))].slice(0, 2);
  return names.length ? `\n\n📖 ${names.join("\n📖 ")}` : "";
}

/** The message for the second try, when figures came from nowhere. */
export const askAgain = (stray: string[], badSum: boolean, complaint: string | null = null, script: Tongue | null = null): string =>
  [
    "[Program] That reply was not sent.",
    stray.length
      ? `These figures are in no line you named and not in the chat: ${stray
          .map((f) => {
            const at = linesWith(f);
            return at.length ? `${f} (is it from ${at.join(" or ")}? then name it)` : f;
          })
          .join(", ")}. Name the right line in "law:", or leave the figure out, or use "do: look" when the answer needs it.`
      : "",
    badSum ? "A {=...} was not a plain sum of numbers with + - * / and brackets." : "",
    complaint ? `The checker says: ${complaint} Put that right from the law book (name the line it stands in), or leave it out; if the book does not hold it, use "do: look".` : "",
    script ? `It has to be in ${TONGUE_NAME[script]}.` : "",
    `Write the whole reply again in the same form${script ? "" : " and the same language"}.`,
  ]
    .filter(Boolean)
    .join(" ");

// ---------------------------------------------------------------- the script

const OWN: Partial<Record<Tongue, RegExp>> = { ...Object.fromEntries(SCRIPTS.map(([re, t]) => [t, new RegExp(re.source)])), hi: /[\u0900-\u097F]/, mr: /[\u0900-\u097F]/ };
/** Hindi asked in Devanagari and answered in English letters, or the other way round; names of websites do not count. */
export function wrongScript(text: string, tongue: Tongue): boolean {
  const letters = text.replace(/https?:\/\/\S+|\S+@\S+|[\w-]+(?:\.[\w-]+)+/g, " ").match(/\p{L}/gu) ?? [];
  const own = OWN[tongue] ?? /[A-Za-z]/;
  return letters.length >= 20 && letters.filter((c) => own.test(c)).length * 2 < letters.length;
}

// ---------------------------------------------------------------- the second reader

export const CHECK_SYSTEM = `You read the WhatsApp answers of an Indian property registration office once more before they go out. You get the customer's QUESTION, the ANSWER and the LINES of the office's law book that it was taken from.

First see what he wants to know: how long it takes, by when, how much, who, where, which papers, may he or not. Then say FIX when the answer
- answers something else, or leaves out just that although a line holds it (he asks how many days a work takes, the answer only says by when to apply and what being late costs, and the line has the days), or says it does not know although a line holds it;
- says something about a law, a tax, a duty, a right, a share, a permission, a time limit, money or the office that decides which the lines do not say, or which goes against them;
- turns a condition round, or drops one that changes the result for this customer (who, how much, how long, which land, which State);
- promises something in the office's name, or asks for an Aadhaar number, a PAN or an OTP;
- tells him of "the book", "the lines" or that something is not written there.
Do not say FIX for: other words or less detail; everyday advice (check the papers, pay by bank, keep the receipt, ask a CA, a lawyer or this office); common knowledge; an offer of help; a greeting; a sum made from the customer's own figures and a figure of the lines.

Reply with the one word OK, or with "FIX: " and, in one short English sentence, what is wrong or missing and which line holds it.`;
/** The lines beside those an answer names: of the same subject (MUTATE, MUTATEHOW) or named in them ("line SPLIT"). */
export function nearLines(ids: LawId[]): LawId[] {
  const all = Object.keys(LAW_BOOK) as LawId[];
  const near = ids.flatMap((id): LawId[] => [
    ...all.filter((x) => x !== id && (x.startsWith(id) || id.startsWith(x)) && lawNote(x).topic === lawNote(id).topic),
    ...Array.from(lawNote(id).says.match(/[A-Z][A-Z0-9]{3,}/g) ?? [], String).filter(isLawId),
  ]);
  return [...new Set(near)].filter((x) => !ids.includes(x)).slice(0, 4);
}
const asLines = (ids: LawId[]): string => ids.map((id) => `${id} | ${lawNote(id).says}`).join("\n");
export const checkAsk = (question: string, answer: string, law: LawId[]): string => {
  const near = nearLines(law);
  return `QUESTION\n${question}\n\nANSWER\n${answer}\n\nLINES\n${asLines(law) || "none were named"}${near.length ? `\n\nLINES NEAR THEM (only to see whether the very thing he asks for stands there)\n${asLines(near)}` : ""}`;
};
/** What the second reader found wrong; null = nothing, or no clear word from him. */
export function readCheck(raw: string | null): string | null {
  const m = /^\W*FIX\b\W*([\s\S]+)$/i.exec((raw ?? "").trim());
  return m ? m[1]!.replace(/\s+/g, " ").trim().slice(0, 300) || null : null;
}

const MONEY_OR_TERM = /₹|%|(?<![a-z])(?:rs|rupa?ye?|lakhs?|lacs?|crores?)(?![a-z])|रुप[एये]|लाख|करोड़|प्रतिशत|फ़?ीसदी|के\s*(?:अंदर|भीतर)|(?<![a-z])within(?![a-z])/i;
/** The sentences of a text that hold a figure. */
const withFigures = (t: string): string[] => t.split(/\n|(?<=[.!?।])\s+/).filter((x) => /\d/.test(plainDigits(x)));
/** Nothing in it that the law book, the calculator or an office would have to answer for: small talk, a school fact, a date. */
export const plainTalk = (...texts: string[]): boolean => texts.every((t) => !TAX.test(t) && !LAW_WORD.test(t) && !COST.test(t) && !TOPIC.test(t) && !PROPERTY.test(t) && !MONEY_OR_TERM.test(t));

const MONTHS =
  "january|jan|जनवरी february|feb|फ़रवरी|फरवरी march|mar|मार्च april|apr|अप्रैल may|मई june|jun|जून july|jul|जुलाई august|aug|अगस्त september|sept|sep|सितंबर|सितम्बर october|oct|अक्टूबर|अक्तूबर november|nov|नवंबर|नवम्बर december|dec|दिसंबर|दिसम्बर".split(" ");
/**
 * The text without the dates from yesterday to a week from now and without the time of day it is: "आज 26 दिसंबर 2026
 * है" is known from the clock. Only whole dates: a bare 26 stays a figure that needs its source.
 */
export function withoutToday(text: string, now: number): string {
  let t = plainDigits(text);
  for (let i = -1; i <= 7; i++) {
    const d = new Date(now + i * 86_400_000 + 5.5 * 3600_000);
    const [day, month, year] = [d.getUTCDate(), d.getUTCMonth(), d.getUTCFullYear()];
    t = t.replace(new RegExp(`(?<!\\d)0?${day}(?:st|nd|rd|th)?\\s*[-/.\\s]\\s*(?:${MONTHS[month]}|0?${month + 1}(?!\\d))(?:[-/.,\\s]*(?:${year}|${year % 100})(?!\\d))?`, "gi"), " ");
    t = t.replace(new RegExp(`(?:${MONTHS[month]})\\s*0?${day}(?:st|nd|rd|th)?(?!\\d)(?:[,\\s]*${year}(?!\\d))?`, "gi"), " ");
  }
  const time = nowInIndia(now).split(", ")[2]!.split(" ")[0]!;
  return t.replace(new RegExp(`(?<!\\d)0?${time}(?!\\d)`, "g"), " ");
}

// ---------------------------------------------------------------- the whole way of one answer

export interface Said {
  role: "user" | "assistant";
  content: string;
}
export interface FromBook {
  /** As it goes to the customer, with the names of the laws; "" = nothing of it may go. */
  text: string;
  /** Without them, for the memory of the talk. */
  plain: string;
  law: LawId[];
  act: Act;
  /** What to search for (act "look"). */
  find: string;
  tries: number;
}
export interface HowToAsk extends Asker {
  /** The second reader (CHECK_SYSTEM + this text → his word); without one only the figures are checked. */
  check?: (content: string) => Promise<string | null>;
}

/**
 * Asks with `ask` (the API in the bot, the page's own Claude on the test page), at most twice: the second time when a
 * figure came from nowhere or the second reader found something. Still a wrong figure → no text and act "look" with
 * the question itself. null = no reply came.
 */
export async function answerFromBook(ask: (messages: Said[]) => Promise<string | null>, history: Said[], said: string, tongue: Tongue, how: HowToAsk = {}): Promise<FromBook | null> {
  const messages: Said[] = [...history, { role: "user", content: asked(said, tongue, how) }];
  const known = [...history.map((t) => t.content), said];
  const undated = (t: string) => (how.now ? withoutToday(t, how.now) : t);
  for (let round = 1; round <= 2; round++) {
    const raw = await ask(messages);
    if (raw === null) return null;
    const p = parseAnswer(raw);
    const sums = fillSums(p.text);
    // A deed's cost worked out from the bare percentages would miss the guideline and the fees: the calculator does it.
    if (sums.results.length && p.law.some((id) => id === "RATE" || id === "RATEKIN")) return { text: "", plain: "", law: [], act: "cost", find: "", tries: round };
    const allowed = [...known, lawText(p.law)];
    // The figures a sum is made of must be real too; 100 turns a percentage.
    // "Bharat 1947 me azad hua. Registry ka kaam ho to batayein": only the sentences with figures have to be small talk.
    const talk = !p.law.length && p.act === "none" && plainTalk(said, ...withFigures(sums.text));
    const stray = [...strayFigures(sums.inputs.map((x) => `${x} ;`).join(" "), [...allowed, "100"], talk), ...strayFigures(undated(sums.text), [...allowed, sums.results.join(" ; ")], talk)];
    let complaint: string | null = null;
    // Once only: better an answer in the other script than none.
    const script = round === 1 && wrongScript(sums.text, tongue);
    if (!stray.length && !sums.bad && !script) {
      if (!sums.text && p.act === "none") return null;
      // Once: a second word against the second answer is no reason to leave the customer without one.
      if (round === 1 && how.check && sums.text && (p.law.length || p.act === "none" || p.act === "ask") && !plainTalk(said, sums.text)) {
        complaint = readCheck(await how.check(checkAsk(said, sums.text, p.law)).catch(() => null));
      }
      if (!complaint) return { text: sums.text ? sums.text + lawTail(p.law, tongue) : "", plain: sums.text, law: p.law, act: p.act, find: p.act === "look" ? p.find || said.slice(0, 160) : "", tries: round };
    }
    messages.push({ role: "assistant", content: raw }, { role: "user", content: askAgain([...new Set(stray)], sums.bad, complaint, script ? tongue : null) });
  }
  return { text: "", plain: "", law: [], act: "look", find: said.slice(0, 160), tries: 2 };
}
