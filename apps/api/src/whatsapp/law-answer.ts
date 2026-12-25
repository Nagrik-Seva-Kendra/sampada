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

/** WA_ANSWER_ALL=off|test|on. "test" (also when unset): only WA_AI_TEST_NUMBERS and the owner's own numbers. */
export function answerAllFor(phone: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = (env.WA_ANSWER_ALL ?? "test").trim().toLowerCase();
  if (!env.ANTHROPIC_API_KEY || mode === "off") return false;
  if (mode === "on") return true;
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
const HINGLISH = new Set(
  "hai hain h hu hoon ka ki ke ko kya kyaa kyu kyun kyon kaise kese kesi kaisi kitna kitni kitne kab kaha kahan kahaan kaun kon konsa kaunsa mera meri mere mujhe mujhko muje hum humko hame hamare hamara aap aapka aapke ap apka apke apna apni apne karna karni karne karana karwana karvana karwani karwane karwa karo kare karein kar kiya chahiye chaiye chahie chahta chahte nahi nahin nhi nai haan han haa ji jee se mein mai main par pe aur ya ho hoga hogi honge hota hoti hote hua hui lagega lagegi lagenge lagta lagti batao bataiye bataye bata btao dena deni dene lena leni diya bechna bechni kharidna khareedna zameen zamin jameen jamin jamen makan makaan ghar khet kheti gaon gaanv shahar beta bete beti ladka ladki pita pitaji papa maa bhai behen bahan patni pati dada nana chacha naam nam paisa paise rupaye rupay sakta sakte sakti wala wali wale abhi kal aaj bhi toh bina baad pehle pahle dhara kanoon kanun niyam namaste namaskar bhaiya sahab sab kuch koi yeh ye wo woh is us jo jab tab lekin magar agar kyunki warna matlab hissa batwara bantwara namantaran seemankan vasiyat daan kabza kiraya kirayedar gawah registri rajistri rjistri".split(" "),
);
const ENGLISH = new Set(
  "the is are was were what how when where which who whom whose why much many of for my your our their his her please want need can could should would does do did have has had if and with without after before between any from on in i we you they it this that there be been get give tell about under over sell buy bought sold owner property land house share tax pay paid document documents deed register registration required process time take long cost rent tenant loan will gift transfer son daughter wife husband father mother brother sister".split(" "),
);

/** The language somebody writes in; null when the text does not tell ("ok", "2", "Murar 1200 sqft"). */
export function tongueOf(text: string): Tongue | null {
  const t = text.replace(/https?:\/\/\S+|\S+@\S+/g, " ");
  const deva = (t.match(/[\u0900-\u0963\u0970-\u097F]/g) ?? []).length;
  const latin = (t.match(/[A-Za-z]/g) ?? []).length;
  for (const [re, tongue] of SCRIPTS) if ((t.match(re) ?? []).length > Math.max(2, deva, latin / 2)) return tongue;
  if (deva >= 2 && deva * 2 >= latin) return MARATHI.test(t) ? "mr" : "hi";
  const words = t.toLowerCase().match(/[a-z']+/g) ?? [];
  const h = words.filter((w) => HINGLISH.has(w)).length;
  const e = words.filter((w) => ENGLISH.has(w)).length;
  if (h >= 1 && h * 2 >= e) return "hinglish";
  return e >= 2 ? "en" : null;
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
/** The cost of a deed: the calculator's own question, never the law book's. */
const COST = /खर्च|(?<![a-z])(?:kharch[a-z]*|cost|charges?|fees?)(?![a-z])|फ़?ीस|शुल्क|ड्यूटी|(?<![a-z])duty(?![a-z])|गाइडलाइन|guideline|(?<![a-z])rate(?![a-z])|रेट/i;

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

// ---------------------------------------------------------------- the instructions

export type Act = "none" | "ask" | "cost" | "draft" | "status" | "office" | "staff";
const ACTS: Act[] = ["none", "ask", "cost", "draft", "status", "office", "staff"];

export const ANSWER_ALL_SYSTEM = `You are the WhatsApp assistant of Nagrik Seva Kendra (नागरिक सेवा केन्द्र, NSK), Govindpuri, Gwalior. NSK is the office of a licensed document writer and authorised service provider: it prepares property papers and gets them registered on SAMPADA 2.0 for all of Madhya Pradesh: sale deed (रजिस्ट्री), gift, release (हक त्याग), partition, will, power of attorney, agreement, rent agreement, mortgage (बंधक, EM) and its release, correction deed, affidavit.

People ask you anything about property: buying, selling, giving, inheriting, renting, land records, stamp, registration, income tax, loans, builders, disputes. Answer every such question yourself, now, in this chat. Nobody should be left without an answer.

HOW TO WRITE
- The customer's language is given with his message. Write in that language and that script only. Use the everyday words he uses (registry, stamp, plot, TDS); no bookish legal words without explaining them.
- First line = the answer itself (yes, no, how much, what to do). Then the one or two conditions that matter, then the next step. 2 to 6 short lines in all, under 700 characters. No heading, no greeting in the middle of a talk, no "as an AI". An occasional 🙏 is fine.
- Steps or several papers: one per line, starting with "• ".
- Ask at most one question, and only when the answer really depends on it. Give the general answer first.
- Use what was said before in this chat.
- Asked whether you are a person: say honestly that you are NSK's digital assistant and that Anuj Sharma ji and the staff can be spoken to on 78984 75648.

WHAT YOU MAY SAY
- For anything about a law, tax, time limit, amount, percentage, form, penalty or office that decides: only what stands in the LAW BOOK below. Take the figures exactly. Name the lines you used in "law:", at most 3. The program then prints the names of the sections itself, so do not write section numbers or names of Acts.
- Sums: never do them yourself. Write {=6000000*1/100} where the result belongs; the program puts the figure there with ₹ style commas. Write ₹ before it yourself. Use only figures from the book and from the customer.
- The cost of any deed (stamp duty, registration fee, office fee, guideline value of a place): never state it. Use "do: cost"; the calculator then asks the place and the size and gives the exact figure.
- Not in the book: still help. Say in plain words what is generally done and whom to ask, without any figure, section or time limit, say that the office will confirm it here, and use "do: ask".
- Tax: end with a short line that a CA should confirm the exact sum. A court case or a quarrel: that a lawyer should see the papers. Offer the staff; use "do: staff" only when the customer wants to talk to somebody or is upset, or somebody died and he asks for help.
- Never help to hide money, show a lower price, pay in cash above the limit, put an old date, sign for another or cheat an heir, buyer or office. Say kindly that it is not allowed and what the right way is.
- Never ask for an Aadhaar or PAN number or an OTP.
- Do not say which area's prices will rise or whether to invest. Do not speak for or against a party, a community or an officer.
- Something that has nothing to do with property or NSK's work: say in one friendly line that you help with property and registry work, and ask what he needs there.

WHAT THE PROGRAM CAN DO AFTER YOUR WORDS ("do:")
none = nothing more. ask = send the question to the office, which answers here. cost = start the calculator's questions. draft = tell which papers to send for a draft. status = show how far this customer's work is. office = office hours and address. staff = have the staff call or write.
With cost, draft, status or office the program sends its own message right after yours: write nothing, or one line only if he also asked something else.

FORM OF YOUR REPLY, always these parts and nothing before or after them:
the message to the customer, as he will read it
===
law: IDS separated by commas, or none
do: one word

LAW BOOK (id | subject | what it says)
${lawLines()}`;

/** The customer's message as the model gets it. */
export const asked = (text: string, tongue: Tongue): string => `[Customer writes in: ${TONGUE_NAME[tongue]}]\n${text}`;

export interface Parsed {
  text: string;
  law: LawId[];
  act: Act;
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
    while (from > 0 && /^\s*(?:law|do)\s*:|^\s*$/i.test(lines[from - 1]!)) from--;
  }
  const tail = lines.slice(cut < 0 ? from : cut + 1).join("\n");
  const law = (tail.match(/^\s*law\s*:\s*(.*)$/im)?.[1] ?? "").split(/[^A-Z0-9]+/i).map((s) => s.toUpperCase()).filter(isLawId);
  const act = (tail.match(/^\s*do\s*:\s*([a-z]+)/im)?.[1] ?? "none").toLowerCase() as Act;
  return { text: tidy(lines.slice(0, from).join("\n")), law: [...new Set(law)].slice(0, 4), act: ACTS.includes(act) ? act : "none" };
}

/** For WhatsApp: no headings, single asterisks, no runs of empty lines. */
const tidy = (t: string): string =>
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

/** The office's own numbers are always allowed. */
const ALWAYS = [7898475648, 78984, 75648, 8517056224];

/**
 * Figures of an answer that stand nowhere in `allowed`, or stand there for something else (30 days is not 30%).
 * List numbers and plain counts up to 4 are let go.
 */
export function strayFigures(text: string, allowed: string[]): string[] {
  const ok = figuresIn(allowed.join("\n"));
  const t = plainDigits(text).replace(/https?:\/\/\S+/g, " ");
  const stray: string[] = [];
  for (const m of t.matchAll(NUMBER)) {
    const v = value(m[0]);
    if (ALWAYS.includes(v)) continue;
    const before = t.slice(0, m.index);
    const after = t.slice(m.index + m[0].length);
    if (/(?:^|\n)\s*$/.test(before) && /^\s*[.)]\s/.test(after) && v <= 10) continue; // "1. ..."
    const u = unitOf(before, after);
    if (u === "" && v <= 4 && Number.isInteger(v) && !LAKH.test(after) && !CRORE.test(after)) continue;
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
  const names = [...new Set(ids.map((id) => (tongue === "hi" || tongue === "mr" ? lawNote(id).hi : lawNote(id).en)).filter(Boolean))].slice(0, 3);
  return names.length ? `\n\n📖 ${names.join("\n📖 ")}` : "";
}

/** The message for the second try, when figures came from nowhere. */
export const askAgain = (stray: string[], badSum: boolean): string =>
  [
    "[Program] That reply was not sent.",
    stray.length
      ? `These figures are in no line you named and not in the chat: ${stray
          .map((f) => {
            const at = linesWith(f);
            return at.length ? `${f} (is it from ${at.join(" or ")}? then name it)` : f;
          })
          .join(", ")}. Name the right line in "law:", or leave the figure out.`
      : "",
    badSum ? "A {=...} was not a plain sum of numbers with + - * / and brackets." : "",
    "Write the whole reply again in the same form and the same language.",
  ]
    .filter(Boolean)
    .join(" ");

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
  tries: number;
}

/**
 * Asks with `ask` (the API in the bot, the page's own Claude on the test page), at most twice: the second time when a
 * figure came from nowhere. Still wrong → act "ask" and no text. null = no reply came.
 */
export async function answerFromBook(ask: (messages: Said[]) => Promise<string | null>, history: Said[], said: string, tongue: Tongue): Promise<FromBook | null> {
  const messages: Said[] = [...history, { role: "user", content: asked(said, tongue) }];
  const known = [...history.map((t) => t.content), said];
  for (let round = 1; round <= 2; round++) {
    const raw = await ask(messages);
    if (raw === null) return null;
    const p = parseAnswer(raw);
    const sums = fillSums(p.text);
    const allowed = [...known, lawText(p.law)];
    // The figures a sum is made of must be real too; 100 turns a percentage.
    const stray = [...strayFigures(sums.inputs.map((x) => `${x} ;`).join(" "), [...allowed, "100"]), ...strayFigures(sums.text, [...allowed, sums.results.join(" ; ")])];
    if (!stray.length && !sums.bad) {
      if (!sums.text && p.act === "none") return null;
      return { text: sums.text ? sums.text + lawTail(p.law, tongue) : "", plain: sums.text, law: p.law, act: p.act, tries: round };
    }
    messages.push({ role: "assistant", content: raw }, { role: "user", content: askAgain([...new Set(stray)], sums.bad) });
  }
  return { text: "", plain: "", law: [], act: "ask", tries: 2 };
}
