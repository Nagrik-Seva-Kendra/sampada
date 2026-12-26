/**
 * The law a letter to a registration or stamp office may name (applications, replies to notices, revisions), beside
 * the lines of the law book. The drafting model may name nothing outside these lists (bot-draft.ts); every entry was
 * read at the address in `src` on the day in `read`.
 *
 * SPR..., DWR...: the licence of a service provider or document writer. Rule 27 of the Stamp Rules was substituted by
 * the notification of 04-02-2022; its clauses after (e) could not be read letter by letter, so the letter names the
 * rule and clauses (a) to (e) only.
 */
export interface OfficeLaw {
  /** The name as it is written in a Hindi / an English letter. */
  hi: string;
  en: string;
  says: string;
  /** When it belongs into the letter. */
  use: string;
  src: string;
  read: string;
}

const RULES = "https://www.legitquest.com/act/madhya-pradesh-registration-rules-1939/bc05";
const REG = "https://indiacode.nic.in/bitstream/123456789/18876/1/a1908-16.pdf";
const STAMP = "https://www.legitquest.com/act/indian-stamp-madhya-pradesh-amendment-act-2016/B718";
const STAMP_RULES = "https://www.scribd.com/document/827539254/Stamp-rule-amendment";
const STAMP_RULES_CODE = "https://www.indiacode.nic.in/ViewFileUploaded?path=AC_MP_74_260_00002_00002_1547204296634%2Frulesindividualfile%2F&file=mp_stamp_rule_1942.pdf";
const WRITERS = "https://www.legitquest.com/act/madhya-pradesh-document-writers-licensing-and-regulation-rules-2014/d2bb";
const BEFORE = "24-12-2026";
const NOW = "26-12-2026";

const reg = (n: string) => ({ hi: `रजिस्ट्रीकरण अधिनियम, 1908 की धारा ${n}`, en: `section ${n} of the Registration Act, 1908`, src: REG, read: BEFORE });
const rule = (n: string) => ({ hi: `मध्यप्रदेश रजिस्ट्रीकरण नियम, 1939 का नियम ${n}`, en: `rule ${n} of the Madhya Pradesh Registration Rules, 1939`, src: RULES, read: BEFORE });
const stamp = (n: string) => ({ hi: `भारतीय स्टाम्प अधिनियम, 1899 की धारा ${n} (मध्यप्रदेश)`, en: `section ${n} of the Indian Stamp Act, 1899, as applied in Madhya Pradesh`, src: STAMP, read: BEFORE });
const spr = (n: string) => ({ hi: `मध्यप्रदेश स्टाम्प नियम, 1942 का नियम ${n}`, en: `rule ${n} of the Madhya Pradesh Stamp Rules, 1942` });
const dwr = (n: string) => ({ hi: `मध्यप्रदेश दस्तावेज लेखक (अनुज्ञापन तथा विनियमन) नियम, 2014 का नियम ${n}`, en: `rule ${n} of the Madhya Pradesh Document Writers (Licensing and Regulation) Rules, 2014`, src: WRITERS, read: NOW });

export const OFFICE_LAW = {
  // ---------------------------------------------------------------- the licence (ID) of a service provider or document writer
  SPR27: {
    ...spr("27"),
    src: STAMP_RULES,
    read: NOW,
    says: "As substituted on 04-02-2022: the licensing authority may suspend or cancel the licence of a stamp vendor or service provider only on the grounds listed there, among them (a) breach of these rules or of a condition of the licence, (b) not keeping a sufficient credit limit for e-stamps, (c) being away from the place of work for more than one month without prior permission, (d) taking part in an illegal transaction or unfair dealing, (e) a practice that encourages corruption in the office. No order of cancellation may be passed unless the licensee has been given an opportunity of being heard (the one exception is an order of the Inspector General of Registration under clause (i)). A proceeding for suspension or cancellation is to be completed within three weeks from the date of issue of the notice.",
    use: "a notice to a service provider or stamp vendor about his licence or ID, or an ID already suspended or blocked",
  },
  SPR27A: {
    ...spr("27-A"),
    src: STAMP_RULES_CODE,
    read: NOW,
    says: "Revision: the Regional Deputy Inspector General of Registration may, also on the application of the person concerned, call for the record of the licensing authority and look into its order. Safe rule: apply within sixty days of the order.",
    use: "the licence has been suspended or cancelled by an order",
  },
  SPR28: {
    ...spr("28"),
    src: STAMP_RULES_CODE,
    read: NOW,
    says: "Against the order of the Deputy Inspector General an application lies to the Inspector General of Registration.",
    use: "the Deputy Inspector General has already decided the revision",
  },
  DWR20: {
    ...dwr("20"),
    says: "The licensing authority (the District Registrar) may suspend or cancel the licence of a document writer on these grounds: (i) breach of the rules or of a condition of the licence, (ii) no sufficient credit limit, (iii) away from the place of work for more than one month without prior permission, (iv) taking part in an illegal transaction or unfair dealing, (v) a practice that encourages corruption in the office, (vi) charging more than the fixed amount, (vii) any other misconduct. No order of cancellation may be passed unless the licensee has been given an opportunity of being heard.",
    use: "a notice to a document writer (दस्तावेज लेखक) about his licence",
  },
  DWR21: {
    ...dwr("21"),
    says: "Revision before the Regional Deputy Inspector General of Registration, not later than sixty days from the date of the order of the licensing authority. No order is changed without notice to those concerned and a hearing.",
    use: "a document writer's licence has been suspended or cancelled",
  },
  DWR22: { ...dwr("22"), says: "A person aggrieved by the order of the Deputy Inspector General may apply to the Inspector General of Registration, who hears him; that order is final.", use: "the Deputy Inspector General has already decided a document writer's revision" },
  DWR13: {
    ...dwr("11 से 17"),
    en: "rules 11 to 17 of the Madhya Pradesh Document Writers (Licensing and Regulation) Rules, 2014",
    says: "What a document writer keeps: the table of fees displayed at his place of work, never more than the fixed fee, a written receipt for money received, a register in the prescribed form and a receipt book shown to the Registrar or an inspecting officer on demand, a signboard with name and licence number, the licence and the Acts with their fee tables at the place of work.",
    use: "the notice speaks of register, receipts, fee table, signboard or inspection, or he wants to show that his records are in order",
  },
  GORKHA: {
    hi: "गोरखा सिक्योरिटी सर्विसेज बनाम राष्ट्रीय राजधानी क्षेत्र दिल्ली सरकार, (2014) 9 SCC 105",
    en: "Gorkha Security Services v. Government (NCT of Delhi), (2014) 9 SCC 105",
    src: "https://nathanandassociates.com/blog/gorkha-security-services-vs-govt-of-nct-of-delhi-ors-on-4-august-2014/",
    read: NOW,
    says: "A show cause notice has to state the material and grounds on which action is thought necessary, and the particular action that is proposed, so that the person can answer it.",
    use: "the notice names no facts, no clause, or not which action is proposed",
  },
  ORYX: {
    hi: "ओरिक्स फिशरीज प्रा. लि. बनाम भारत संघ, (2010) 13 SCC 427",
    en: "Oryx Fisheries Private Limited v. Union of India, (2010) 13 SCC 427",
    src: "https://juris-codex.com/supreme-court/2010/oryx-fisheries-private-limited-v-union-of-india-and-others.html",
    read: NOW,
    says: "An authority that issues a show cause notice must act fairly and with an open mind; a notice that already holds the person guilty makes the later hearing an empty formality. (There the registration certificate of an exporter had been cancelled.)",
    use: "the notice already says that he is guilty, or the ID was blocked before he was heard",
  },
  // ---------------------------------------------------------------- a deed returned or refused
  R19: { ...rule("19"), says: "Counts the reasons for which a document may be returned for correction, clauses (a) to (o): e.g. alterations not signed (c), property described incompletely (d), no date of execution (h), value or consideration not fully stated (i), no khasra copy with farm land (o).", use: "a document was returned" },
  R20: { ...rule("20"), says: "Before returning, a note in the prescribed form is made on the document, and the reason and the time given for correction are entered in the minute book.", use: "the reason for the return or the paper asked for is not clearly stated" },
  R35: { ...rule("35"), says: "The list of reasons for which registration may be refused.", use: "registration was refused" },
  G21: { ...reg("21"), says: "The property must be described so that it can be identified.", use: "an objection to the description of the property" },
  G71: { ...reg("71"), says: "On refusal the Sub-Registrar writes an order with reasons, writes 'registration refused' on the document, and gives a copy of the reasons free of charge when asked.", use: "registration was refused or a refusal is threatened" },
  G72: { ...reg("72"), says: "Appeal to the Registrar within 30 days against a Sub-Registrar's refusal (not where the person denies having signed).", use: "registration was refused" },
  G77: { ...reg("77"), says: "If the Registrar refuses too: a suit in the civil court within 30 days.", use: "the Registrar has refused too" },
  // ---------------------------------------------------------------- stamp duty said to be short
  M16B: { ...stamp("2(16-B)"), says: "Market value is the price the property would have fetched in the open market on the date of execution, or the consideration stated.", use: "about the date for which the value counts" },
  M33: { ...stamp("33"), says: "An instrument that appears not to be duly stamped is taken into custody (impounded).", use: "the document was impounded" },
  M40A: { ...stamp("40(1)(a)"), says: "If the Collector finds the instrument duly stamped, he certifies exactly that.", use: "the stamp is complete and this certificate is wanted" },
  M40B: { ...stamp("40(1)(b)"), says: "Short duty and penalty are asked for only after an inquiry.", use: "a sum is demanded without inquiry or hearing" },
  M40D: { ...stamp("40(1)(d) से (g)"), en: "section 40(1)(d) to (g) of the Indian Stamp Act, 1899, as applied in Madhya Pradesh", says: "Appeal within 30 days against the Collector's order, after depositing at least 25% of the short duty; a second appeal to the Chief Controlling Revenue Authority. The appellant must be heard.", use: "the Collector of Stamps has already passed an order" },
  M48B: { ...stamp("48-B"), says: "When a copy shows short duty the Collector may call for the original; no such action after five years from the date of execution.", use: "a recovery or audit objection on an old document" },
  M47X: { ...stamp("47-A"), says: "Omitted in Madhya Pradesh from 23-10-2017 (M.P. Act 30 of 2017).", use: "the notice names section 47-A (47-क) and the document is of 23-10-2017 or later" },
  K1: { hi: "मानदण्ड/उपबंध वर्ष 2026-27, कृषि भूमि हेतु उपबंध, कंडिका 1", en: "paragraph 1 of the provisions for agricultural land, Guideline 2026-27", says: "In a rural area a whole piece of undiverted land above 300 square metres is valued at the farm rate; the plot rate is for small pieces.", use: "farm land was valued at the plot rate; documents of 2026-27 only", src: "मानदण्ड/उपबंध 2026-27, केन्द्रीय मूल्यांकन बोर्ड", read: BEFORE },
  TANDON: { hi: "उत्तर प्रदेश राज्य बनाम अम्बरीश टंडन, (2012) 5 SCC 566", en: "State of Uttar Pradesh v. Ambrish Tandon, (2012) 5 SCC 566", says: "For stamp duty the use of the property on the date of purchase counts, not a later use.", use: "farm land or a house was valued for a later or possible use", src: "https://www.lawweb.in/2013/01/the-nature-of-user-is-relatable-to-date.html?m=1", read: BEFORE },
  BABU: { hi: "मुख्य नियंत्रक राजस्व अधिकारी बनाम पी. बाबू, उच्चतम न्यायालय, 03-01-2025", en: "Chief Revenue Controlling Officer v. P. Babu, Supreme Court, 03-01-2025", says: "The reason for thinking the value too low must be given; without it the whole inquiry is bad. (Decided on the rules of Tamil Nadu: say so.)", use: "the notice gives no reason for raising the value", src: "https://advocatekhoj.com/library/judgments/announcement.php?WID=18351", read: BEFORE },
} as const satisfies Record<string, OfficeLaw>;

export type OfficeLawId = keyof typeof OFFICE_LAW;

/** The lines as the drafting model reads them. */
export const officeLawLines = (ids: readonly OfficeLawId[] = Object.keys(OFFICE_LAW) as OfficeLawId[]): string =>
  ids.map((id) => `- ${OFFICE_LAW[id].hi} | ${OFFICE_LAW[id].en} | ${OFFICE_LAW[id].says} | use when: ${OFFICE_LAW[id].use}`).join("\n");
