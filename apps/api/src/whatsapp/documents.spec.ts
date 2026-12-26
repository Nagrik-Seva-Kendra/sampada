import { DeedType } from "@sampada/shared";
import { describe, expect, it } from "vitest";
import { afterText, draftSystem, paperNotes, parseDraftAnswer, parseDraftCommand, strayWords } from "./bot-draft.js";
import { ALL_DRAFTS, asksAllDrafts, ADVOCATE_WORK, namedKind, NO_BACKDATE, ordersAnother, refusedDraft, wantsDeedMade } from "./document-words.js";
import { DOCUMENT_IDS, documentById, DOCUMENTS, ofKind } from "./documents.js";
import { askNext, detailQuestion, draftWelcome, LANG_ASK, langInside, readLang, safeWords, saysDone, saysNoPapers } from "./draft-talk.js";
import { detectDeedIntent } from "./intake-rules.js";
import { isLawId } from "./law-book.js";
import { OFFICE_LAW, officeLawLines } from "./office-law.js";
import { choicesOf } from "./wa-choices.js";

const ARCHIVE = new Set<string>(DeedType.options);

describe("the table of papers", () => {
  it("every row is whole: names in both languages, questions, instructions, what to do with it; law only from the lists", () => {
    expect(new Set(DOCUMENT_IDS).size).toBe(DOCUMENT_IDS.length);
    expect(DOCUMENTS.length).toBeGreaterThan(50);
    for (const d of DOCUMENTS) {
      expect(d.hindi, d.id).toMatch(/[\u0900-\u097f]/);
      expect(d.english, d.id).toMatch(/^[A-Za-z][A-Za-z ,()'/-]+$/);
      expect(ARCHIVE.has(d.archiveType), `${d.id} ${d.archiveType}`).toBe(true);
      expect(d.guide.length, d.id).toBeGreaterThan(120);
      if (!d.usual) expect(d.ask.length, d.id).toBeGreaterThan(0);
      if (!d.papers) expect(d.ask.length, d.id).toBeGreaterThan(1);
      expect(d.after.length, d.id).toBeGreaterThan(0);
      for (const id of d.law ?? []) expect(isLawId(id), `${d.id} ${id}`).toBe(true);
      for (const id of d.office ?? []) expect(id in OFFICE_LAW, `${d.id} ${id}`).toBe(true);
    }
  });

  it("what the customer reads: short enough for WhatsApp, no unfinished line, the file's text under its limit", () => {
    for (const d of DOCUMENTS) {
      const w = draftWelcome(d);
      expect(w, d.id).toMatch(/^हाँ, .+ का ड्राफ्ट हम बना देंगे ✅\n/); // draft-pay.ts puts the fee under it
      expect(w.length, d.id).toBeLessThan(1000);
      expect(w, d.id).not.toMatch(/undefined|\n\n|:\n(?:ड्राफ्ट|$)/);
      expect(detailQuestion(d).length, d.id).toBeLessThan(900);
      const caption = `अनुरोध नंबर AB12CD का ड्राफ्ट (${d.hindi}) — केवल जाँच हेतु।\nकृपया पढ़कर बताएं — सब सही हो तो "सही" लिखें, कुछ बदलना हो तो लिखें क्या बदलना है।${afterText(d)}`;
      expect([...caption].length, d.id).toBeLessThan(1024);
    }
    expect(ofKind(documentById("rent")!)).toBe("किरायानामे");
    expect(ofKind(documentById("poa-cancel")!)).toBe("मुख्तारनामा निरस्तीकरण पत्र");
    expect(ofKind(documentById("licence-reply")!)).toContain("नोटिस के जवाब");
  });

  it("the office's law: every line sourced, named in both languages with the same numbers", () => {
    for (const [id, l] of Object.entries(OFFICE_LAW)) {
      expect(l.src, id).toBeTruthy();
      expect(l.read, id).toMatch(/^\d\d-\d\d-\d{4}$/);
      expect(/[\u0900-\u097f]/.test(l.en), id).toBe(false);
      const nums = (s: string) => (s.match(/\d+/g) ?? []).sort().join();
      expect(nums(l.hi), id).toBe(nums(l.en));
    }
    expect(officeLawLines(["SPR27"])).toContain("three weeks");
  });
});

/** What people write → which paper; "-" = none. */
const WISHES: [string, string][] = [
  // the ones the owner named on 26-12-2026
  ["lease ka draft chahiye", "lease"],
  ["registry ka draft chahiye", "sale"],
  ["sale deed banana hai", "sale"],
  ["daan patra banwana hai", "gift"],
  ["gift deed ka draft bana do", "gift"],
  ["agreement banwana hai", "agreement"],
  ["seh swamitv ka draft chahiye", "coownership"],
  ["सह-स्वामित्व विलेख बनवाना है", "coownership"],
  ["patni ka naam registry me jodna hai", "coownership"],
  ["patni ko makan me hissedar banana hai", "coownership"],
  ["बेटी को मकान में हिस्सेदार बनाना है", "coownership"],
  ["registrar office ko avedan likhna hai", "application-registrar"],
  ["service provider ka notice aaya hai", "licence-reply"],
  ["service provider ko karan batao notice mila hai jawab dena hai", "licence-reply"],
  ["district registrar ne meri ID band kar di", "licence-revision"],
  ["sampada ki id block ho gayi hai", "licence-revision"],
  ["mera vendor licence nirast kar diya", "licence-revision"],
  ["service provider ID band hone se bachana hai", "licence-reply"],
  ["ID band na ho iske liye jawab banana hai", "licence-reply"],
  ["DR office ka notice hai meri service provider ID ke liye", "licence-reply"],
  ["service provider ki jawabdehi banana hai", "licence-reply"],
  ["सेवा प्रदाता को नोटिस आया है", "licence-reply"],
  // letting
  ["kirayanama banwana hai", "rent"],
  ["dukan ka rent agreement chahiye", "rent"],
  ["khet batai par dena hai agreement banana hai", "farm-lease"],
  ["leave and license banana hai", "licence-use"],
  ["GDA lease ka antaran vilekh", "lease-transfer"],
  ["kirayanama radd karna hai", "lease-surrender"],
  // family
  ["वसीयत लिखवानी है", "will"],
  ["will banwani hai", "will"],
  ["vasiyat radd karni hai", "will-cancel"],
  ["will cancel karna hai", "will-cancel"],
  ["hak tyag ka draft bana do", "release"],
  ["batwara ka draft chahiye", "partition"],
  ["family settlement deed banana hai", "family-settlement"],
  ["godnama banwana hai", "adoption"],
  ["power of attorney banwana hai", "poa"],
  ["mukhtarnama nirast karna hai", "poa-cancel"],
  // agreements and money
  ["makan bechna hai agreement banana hai", "agreement-sale"],
  ["bayana ka agreement", "agreement-sale"],
  ["builder ke sath agreement karna hai", "builder"],
  ["thekedar se makan banwane ka agreement", "work-contract"],
  ["dukan me partner banana hai agreement", "partnership"],
  ["partnership deed banani hai", "partnership"],
  ["gaadi bechni hai agreement chahiye", "vehicle"],
  ["udhar diya hai uska kagaz banana hai", "loan-agreement"],
  ["gadi bech di likha padhi karni hai", "vehicle"],
  ["paise mile uski rasid banana hai", "receipt"],
  // statements
  ["affidavit chahiye", "affidavit"],
  ["शपथ पत्र", "affidavit"],
  ["indemnity bond banana hai", "indemnity"],
  ["jamanatnama banwana hai", "surety"],
  ["noc ka draft banana hai", "consent"],
  ["rajinama banwana hai", "compromise"],
  ["trust deed banwana hai", "trust"],
  ["samiti ka panjiyan karwana hai", "society"],
  ["authority letter chahiye", "authority"],
  // corrections and endings
  ["registry me naam galat hai sudharna hai", "amendment"],
  ["gift deed me galti theek karani hai", "amendment"],
  ["gift deed cancel karna hai", "gift-cancel"],
  ["registry cancel karwani hai", "deed-cancel"],
  ["loan khatam bandhak mukti vilekh chahiye", "reconveyance"],
  ["court ki digri par vikray patra banwana hai", "court-sale"],
  // offices
  ["stamp duty refund ka avedan banana hai", "application-registrar"],
  ["ghar aakar registry ke liye avedan dena hai", "application-registrar"],
  ["seemankan ke liye avedan", "application-tehsil"],
  ["नामांतरण का आवेदन लिखना है", "application-tehsil"],
  ["bijli vibhag ko avedan likhna hai", "application"],
  ["sub registrar ne registry lauta di jawab likhna hai", "office-reply"],
  ["kam stamp ka notice mila hai jawab dena hai", "office-reply"],
  ["nagar nigam ka notice aaya hai", "reply"],
  ["kirayedar ko notice dena hai", "notice"],
  ["legal notice bhejna hai", "notice"],
  // a paper that is in no row
  ["supurdnama banana hai", "other"],
  ["experience letter likhna hai", "other"],
  // everything else is no order
  ["jati praman patra banwana hai", "-"],
  ["shadi ka nimantran patra banana hai", "-"],
  ["i will cancel it tomorrow", "-"],
  ["service provider ko notice kab aata hai", "-"],
  ["vasiyat kya hoti hai", "-"],
  ["gift deed ka kharcha kitna", "-"],
  ["agreement karna chahiye ya registry", "-"],
  ["makan kiraye par dena hai", "-"],
  ["registry ho gayi ab namantaran karwana hai", "-"],
  ["makan ki registry ki nakal chahiye", "-"],
  ["samagra id band ho gayi", "-"],
  ["driving licence cancel ho gaya", "-"],
  ["aadhar me naam galat hai theek karna hai", "-"],
  ["marriage registration karwana hai", "-"],
  ["office ka pata", "-"],
  ["nahi pata", "-"],
  ["gift aaya", "-"],
  ["sir please help", "-"],
  ["registry ka slot cancel karna hai", "-"],
  ["draft cancel karna hai", "-"],
];

describe("which paper a sentence asks for", () => {
  it.each(WISHES)("'%s' → %s", (text, id) => expect(wantsDeedMade(text)?.id ?? "-").toBe(id));

  it("where the property came from is not what he wants", () => {
    expect(detectDeedIntent("gift me mila plot bechna hai")).toBe("sale");
    expect(detectDeedIntent("vasiyat me mila makan bechna hai")).toBe("sale");
    expect(namedKind("वसीयत से मिला मकान बेटे को दान करना है")?.id).toBe("gift");
    expect(detectDeedIntent("sir please help")).toBeNull();
  });

  it("in the middle of one paper only a short order starts another", () => {
    const rent = documentById("rent")!;
    expect(ordersAnother("nahi, vasiyat banwani hai", rent)?.id).toBe("will");
    expect(ordersAnother("registry karwani hai", rent)?.id).toBe("sale");
    expect(ordersAnother("kirayanama banwana hai", rent)).toBeNull();
    expect(ordersAnother("dukan pehle mere pitaji ki vasiyat se mili thi aur ab main hi iska malik hu", rent)).toBeNull();
    expect(ordersAnother("customer registry karwane aaya tha uska paisa wapas kar diya", documentById("licence-reply")!)).toBeNull();
  });

  it("court papers are an advocate's; no paper with an old date; the list for who asks what is made", () => {
    for (const t of ["court me dawa lagana hai draft bana do", "talaq ka draft banana hai", "bail ka avedan banana hai", "court ka notice aaya hai jawab banana hai"]) expect(refusedDraft(t), t).toBe(ADVOCATE_WORK);
    for (const t of ["purani date me agreement banana hai", "बैक डेट में किरायानामा बनवाना है"]) expect(refusedDraft(t), t).toBe(NO_BACKDATE);
    for (const t of ["court ke liye affidavit banwana hai", "purani date ki registry me sudhar karna hai", "talaq kaise hota hai", "agreement banwana hai"]) expect(refusedDraft(t), t).toBeNull();
    for (const t of ["kaun kaun se draft bante hai", "sare draft ki list", "aap kya kya document banate ho"]) expect(asksAllDrafts(t), t).toBe(true);
    for (const t of ["draft kab milega", "sab draft mil gaye", "gift deed ka draft banana hai"]) expect(asksAllDrafts(t), t).toBe(false);
    expect(ALL_DRAFTS.length).toBeLessThan(1500);
  });
});

describe("the language: Hindi or English, nothing between", () => {
  it("read from his words, and only as a number where it was asked", () => {
    for (const t of ["1", "१", "hindi", "हिंदी", "Hindi me", "shuddh hindi", "हिन्दी में चाहिए", "pure hindi me bana do"]) expect(readLang(t), t).toBe("hi");
    for (const t of ["2", "english", "English me chahiye", "अंग्रेज़ी में", "इंग्लिश", "pure english", "angrezi me"]) expect(readLang(t), t).toBe("en");
    for (const t of ["3", "dono", "ok", "kiraya 5000", "hindi me kiraya 5000 likhna"]) expect(readLang(t), t).toBeNull();
    expect(readLang("1", false)).toBeNull();
    expect(langInside("mujhe english me rent agreement chahiye")).toBe("en");
    expect(langInside("हिंदी में दान पत्र बनवाना है")).toBe("hi");
    expect(langInside("hindi me ya english me dono chalega")).toBeNull();
    expect(langInside("kirayanama chahiye")).toBeNull();
    expect(choicesOf(LANG_ASK)?.choices.map((c) => c.label)).toEqual(["हिंदी", "English"]);
    expect(choicesOf(`और पन्ने या बातें हों तो पहले वे भी भेज दें।\n${LANG_ASK}\nड्राफ्ट का शुल्क ₹99 है।`)?.choices).toHaveLength(2);
  });

  it("the instructions are for one language only, and name no paper of their own", () => {
    expect(draftSystem("hi")).toContain("PURE HINDI");
    expect(draftSystem("hi")).not.toContain("PURE ENGLISH");
    expect(draftSystem("en")).toContain("PURE ENGLISH");
    expect(draftSystem("en")).not.toContain("यह कि,");
    for (const lang of ["hi", "en"] as const) {
      expect(draftSystem(lang)).toContain("never an earlier date than today");
      expect(draftSystem(lang)).toContain("hold true facts alone");
    }
    const notice = paperNotes(documentById("licence-reply")!);
    expect(notice).toContain("मध्यप्रदेश स्टाम्प नियम, 1942 का नियम 27");
    expect(notice).toContain("personal hearing before any order");
    expect(paperNotes(documentById("rent")!)).not.toContain("नियम 27");
    // "notice aaya hai" may be about his licence: the notice itself decides.
    expect(paperNotes(documentById("reply")!)).toContain("मध्यप्रदेश स्टाम्प नियम, 1942 का नियम 27");
    for (const d of DOCUMENTS) expect(paperNotes(d).length, d.id).toBeLessThan(20_000);
  });

  it("words of the other language left in the draft are found, codes are not", () => {
    expect(strayWords("विक्रेता - श्री क (पेन नं. ABCDE1234F) प्लॉट A-12, UTR 123, आ.नं. XXXX XXXX 1234, ईमेल a.b@c.com, RTGS", "hi")).toEqual([]);
    expect(strayWords("यह Agreement आज Owner और किरायेदार के बीच", "hi")).toEqual(["Agreement", "Owner"]);
    expect(strayWords("SELLER: Shri A, son of Shri B, khasra (survey number) 12", "en")).toEqual([]);
    expect(strayWords("RENT AGREEMENT between मालिक and Tenant", "en")).toEqual(["मालिक"]);
  });

  it("the owner asks for the other language", () => {
    expect(parseDraftCommand("ड्राफ्ट AB12CD English")).toMatchObject({ kind: "change", ref: "AB12CD", lang: "en" });
    expect(parseDraftCommand("draft ab12cd hindi me")).toMatchObject({ kind: "change", ref: "AB12CD", lang: "hi" });
    expect(parseDraftCommand("ड्राफ्ट AB12CD बदलो अंग्रेज़ी में करो")).toMatchObject({ kind: "change", lang: "en" });
    expect(parseDraftCommand("ड्राफ्ट AB12CD बदलो किराया 6000 लिखो")).toEqual({ kind: "change", ref: "AB12CD", change: "किराया 6000 लिखो" });
    expect(parseDraftCommand("ड्राफ्ट AB12CD भेजो")).toEqual({ kind: "send", ref: "AB12CD" });
  });
});

describe("short answers in the talk", () => {
  it("done / no papers / the number of a card", () => {
    for (const t of ["ho gaya", "हो गया", "bas", "sab bhej diya", "itna hi", "done", "ok", "bana do", "पूरा हो गया"]) expect(saysDone(t), t).toBe(true);
    for (const t of ["agreement ho gaya tha pichhle saal", "5000 kiraya", "nahi"]) expect(saysDone(t), t).toBe(false);
    for (const t of ["nahi hai", "नहीं है", "kagaz abhi nahi hai", "registry baad me dunga", "mere paas nahi hai"]) expect(saysNoPapers(t), t).toBe(true);
    for (const t of ["ho gaya", "kiraya nahi badhega 2 saal tak", "makan mere naam nahi pita ke naam hai"]) expect(saysNoPapers(t), t).toBe(false);
    // 2345 6789 0124 is a made-up number with a right check digit.
    expect(safeWords("aadhaar 2345 6789 0124 hai")).toBe("aadhaar XXXX XXXX 0124 hai");
    expect(safeWords("UTR 234567890124 se diya")).toBe("UTR 234567890124 se diya");
    expect(safeWords("kiraya 5000, 11 mahine, mobile 9000005648")).toBe("kiraya 5000, 11 mahine, mobile 9000005648");
  });

  it("asks for what is missing, one thing at a time", () => {
    const gift = { doc: "gift", requested: "daan patra banwana hai" };
    expect(askNext(gift).step).toBe("papers");
    expect(askNext({ ...gift, noPapers: true }).step).toBe("detail");
    expect(askNext({ ...gift, detail: "x", noPapers: true }).step).toBe("lang");
    expect(askNext(gift, { files: true }).step).toBe("detail");
    expect(askNext({ ...gift, detail: "" }, { files: true }).step).toBe("lang"); // he knows nothing more, the papers say it
    expect(askNext({ ...gift, detail: "", noPapers: true }).step).toBe("detail"); // neither papers nor words: nothing to write from
    expect(askNext({ ...gift, detail: "x", lang: "hi" }, { files: true, done: true }).step).toBe("go");
    expect(askNext({ doc: "rent", requested: "", detail: "x", lang: "en" }).step).toBe("more");
  });
});

describe("the model's answer", () => {
  const deed = `किरायानामा\n${"यह कि, किरायेदार हर माह किराया देगा। ".repeat(8)}`;
  it("four blocks; the cards by their number", () => {
    const a = parseDraftAnswer(`<DEED>\n${deed}\n</DEED>\n<FILL>\n- तारीख\n</FILL>\n<NOTES>\n</NOTES>\n<CARDS>\n2, 3\n</CARDS>`)!;
    expect(a).toMatchObject({ fill: ["तारीख"], notes: [], cards: [2, 3] });
    expect(parseDraftAnswer(`<DEED>\n${deed}\n</DEED>`)).toMatchObject({ cards: [] });
  });
  it("a paper that must not be written comes back empty with its reason; an empty answer is no answer", () => {
    expect(parseDraftAnswer("<DEED>\n</DEED>\n<FILL>\n</FILL>\n<NOTES>\nयह न्यायालय का समन है, वकील जवाब देगा।\n</NOTES>")).toMatchObject({ deed: "", notes: ["यह न्यायालय का समन है, वकील जवाब देगा।"] });
    expect(parseDraftAnswer("<DEED>\n</DEED>\n<NOTES>\n</NOTES>")).toBeNull();
    expect(parseDraftAnswer("माफ़ कीजिए")).toBeNull();
  });
});
