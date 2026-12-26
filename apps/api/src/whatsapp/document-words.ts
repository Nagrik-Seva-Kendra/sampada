/**
 * Which paper a customer's sentence means (documents.spec.ts): "gift deed cancel karna hai" is a cancellation, not a
 * gift; "daan patra me naam galat hai" a correction; "service provider ka notice aaya hai" a reply. Pure.
 */
import { DOCUMENTS, documentById, type DocumentRow, type DraftKind, named, plain } from "./documents.js";

const ROW = new Map(DOCUMENTS.map((d) => [d.id, d]));
const get = (id: string): DraftKind => documentById(id)!;
/** `t` names this paper. */
const names = (id: string, t: string): boolean => ROW.get(id)!.re.test(t);

// ---------------------------------------------------------------- the wish

/** Words of asking for a paper to be made. All patterns here read plain(). */
const ORDERS =
  /ड्राफ्ट|फॉर्मेट|फार्मेट|बनव|बनान|बना\s*(?:द|कर|क|ओ|ई)|बनाओ|(?<![a-z])(?:dra+f+t\w*|draf|formate?|ban[wv]\w*|bna\w*|bnw\w*|bana\w*|ban\s*(?:jay|ja|sak)\w*|chahi\w*|cha[iy]y?e\w*|chaheye|chiye|likh\w*|taiya?r\w*|taya?r\w*|tyar\w*|prepare\w*|make|need|want|require\w*)(?![a-z])|चाहिए|चाहिये|लिखव|लिखन|लिख\s*द|तैयार/i;
const WANT = new RegExp(`${ORDERS.source}|करवा|करान|करन|सुधार|ठीक|बदल|जोड|जुड|(?<![a-z])(?:jod\\w*|jud\\w*|add|kar[wv]\\w*|kr[wv]\\w*|kara[nw]\\w*|kra[nw]\\w*|karn\\w*|krn\\w*|sudha?a?r\\w*|thee?k|thik|tik|badal\\w*|badl\\w*)(?![a-z])`, "i");
/** Something made before is taken back or ended. */
const UNDOES = new RegExp(`${WANT.source}|लेना|लेनी|तोड|(?<![a-z])(?:len[aei]|tod\\w*)(?![a-z])`, "i");
/** A letter is sent, given or handed in. */
const SENDS = new RegExp(`${WANT.source}|भेज|देना|देनी|लगान|(?<![a-z])(?:bhej\\w*|den[aei]|laga\\w*|send\\w*|give)(?![a-z])`, "i");
/** A notice that came, a licence that was stopped: a thing to answer, asked for or not. */
const HAPPENED = new RegExp(`${SENDS.source}|आया|आई|आयी|आ\\s*गय|मिला|मिली|दिया|दी\\s*है|बंद|निलंब|निरस्त|जवाब|(?<![a-z])(?:aa?ya|aa?yi|aa?\\s*gay[ai]|mil\\w*|diya|d[iy]\\s*hai|band|block\\w*|suspend\\w*|cancel\\w*|jawaa?b\\w*|javaa?b\\w*|reply)(?![a-z])`, "i");
/** "sansodhan kya hota hai?", "daan patra me kitna kharcha": a question or a cost, not "make one". */
const ASKS_WHAT = /kya\s*hot|क्या\s*होत|kise\s*k[ae]ht|किसे\s*कहत|(?<![a-z])(?:matlab|meaning|kitn\w*|kharch\w*|cost)(?![a-z])|मतलब|कितन|खर्च/i;
const COSTS = /(?<![a-z])(?:fees?|duty)(?![a-z])|फीस|ड्यूटी/i;
const STAMP = /(?<![a-z])stamp\w*|स्टाम्प|स्टांप/i;
/** "agreement karna chahiye ya registry": advice, not an order. */
const ADVICE =
  /(?:kar|kara|kar[wv]a|le|de|ban[wv]a)n[aei]\s*(?:chahiye|chaiye|chahie|sahi|thee?k|thik)\s*(?:kya|ya|hoga|hai\s*kya|\?)|(?<![a-z])(?:kya|kau?ns?\s*sa|konsa|kaunsa)\s+(?:\w+\s+){0,3}(?:kar|kara|kar[wv]a|ban[wv]a)n[aei]\s*(?:chahiye|chaiye)|(?:करना|कराना|करवाना|बनवाना|लेना|देना)\s*चाहिए\s*(?:या|क्या|\?)|(?:क्या|कौन\s*सा)\s+(?:\S+\s+){0,3}(?:करना|कराना|करवाना|बनवाना)\s*चाहिए/i;
const MORE_THAN_A_NAME = /[?？]|^\s*(?:noti[cs]e?|नोटिस)\s*$|(?<![a-z])(?:kya|kyu|kyo|kyun|kaise|kese|kab|kaun|kon|kaha|kahan|kitn\w*|ha[ie]n?|h|tha|thi|the|gay[aei]|raha|rahi|mil\w*|liya|li|diya|di|sakt\w*|hog[aei]|hota|hoti|what|how|why|when|is|are|was|se|galat|kho|aa?ya|aa?yi|aa?ye|bhej\w*|bata\w*|btao|number|no|time|size|copy|photo)(?![a-z])|भेज|बता|आया|आई|क्या|क्यों|कैसे|कब|कौन|कहां|है|हैं|था|थी|गया|गई|रहा|रही|मिल|लिया|दिया|सकत|होगा|होगी|होता|होती|गलत|खो/i;
const ENDS_IN_A_NAME = /(?:aa?veda[nm]|application|ar[zj]i|vilekh|patra?|nama|deed|agreement|anubandh|bond|draft|letter|will|vasiyat|jawaa?b|notice|आवेदन|अर्जी|विलेख|पत्र|नामा|डीड|अनुबंध|एग्रीमेंट|ड्राफ्ट|वसीयत|जवाब)[\s.!।]*$/i;
const WHAT_TO_DO = /kya\s*kar\w*|kya\s*kr\w*|क्या\s*कर/i;

// ---------------------------------------------------------------- notices, licences, offices

const NOTICE = named(
  "noti[cs]e?s?|notis|notish|karan\\s*bata\\w*|show\\s*-?\\s*cause\\w*|soochna\\s*patra?|suchna\\s*patra?|spashtikaran\\w*|jawaa?bdehi|javaa?bdehi",
  "नोटिस|कारण\\s*बताओ|सूचना\\s*पत्र|स्पष्टीकरण|जवाबदेही|शो\\s*कॉज",
);
const ANSWER = named("jawaa?b\\w*|javaa?b\\w*|repl[iy]\\w*|uttar|pratyuttar|answer\\w*|spashtikaran\\w*", "जवाब|उत्तर|प्रत्युत्तर|रिप्लाई|स्पष्टीकरण");
const CAME_IN = named("aa?ya|aa?yi|aa?ye|aa?\\s*gay[ai]|mila|mili|diya\\s*hai|di\\s*hai|jaari|jari", "आया|आई|आयी|आ\\s*गय|मिला|मिली|दिया\\s*है|जारी");
const GOES_OUT = named("bhej\\w*|bhij\\w*|den[aei]|dilwa\\w*|send\\w*|likhwa\\w*", "भेज|भिज|देना|देनी|दिलव|लिखव");
/** A service provider or document writer, his licence or ID. */
const LICENSEE = named(
  "service\\s*provi\\w*|servis\\s*provi\\w*|se[vw]a\\s*pra?da\\w*|s\\.?p\\.?\\s*(?:id|licen\\w*|ko|ka|ki)|licen[cs]e\\w*|lic[ae]nce\\w*|laisen?s\\w*|laysens|(?:stamp\\s*)?vend[eo]u?r\\w*|document\\s*writer\\w*|deed\\s*writer\\w*|dastaa?ve[jz]\\s*lekhak\\w*|anugya\\w*",
  "सेवा\\s*प्रदाता|सर्विस\\s*प्रोवाइडर|लाइसेंस|लायसेंस|अनुज्ञप्ति|वेंडर|दस्तावेज\\s*लेखक|डीड\\s*राइटर",
);
const ID = named("i\\.?d|aa?i\\s*di|aa?idi|login", "आईडी|आइडी|आई\\s*डी|लॉगिन");
/** Other IDs and licences than those of the registration department. */
const ELSEWHERE = named(
  "e?-?mail|gmail|samagra|voter\\w*|abha|apaar|facebook|fb|insta\\w*|upi|whats?\\s*app|bank\\w*|banking|aa?dhaa?r|aadhar|adhar|pan|uan|pf|ayushman|sim|driving|dl|arms|gun|bandook|food|fssai|trade|drug|medical|sharaa?b|liquor|excise|pesticide|khaa?d|beej|factory|nigam|passport",
  "ईमेल|जीमेल|समग्र|वोटर|फेसबुक|इंस्टा|यूपीआई|व्हाट्सएप|बैंक|आधार|पैन|ड्राइविंग|हथियार|शस्त्र|बंदूक|खाद|बीज|शराब|आबकारी|दवा|नगर\\s*निगम|निगम|पासपोर्ट",
);
const licensee = (t: string): boolean => !ELSEWHERE.test(t) && (LICENSEE.test(t) || ID.test(t));
/** Stopped already, not only threatened. */
const STOPPED = named(
  "(?:band|block\\w*|suspend\\w*|susp[ea]nd|nilambit|nilamban|cancel\\w*|nirast\\w*|radd|lock)\\s*(?:kar\\s*d[iey]\\w*|kr\\s*d[iey]\\w*|ho\\s*ga[iy]\\w*|hogai|hogayi|h[ou]?i|hai|h|pad[ai])|suspended|blocked|cancelled",
  "(?:बंद|ब्लॉक|सस्पेंड|निलंबित|कैंसिल|निरस्त|रद्द|लॉक)\\s*(?:कर\\s*द[िीे]|हो\\s*ग[ईय]|है|पडी)",
);
/** Not stopped yet, and it shall not be: "ID band na ho iske liye", "licence cancel hone se bachana hai". */
const TO_PREVENT = named(
  "(?:band|block\\w*|suspend\\w*|nilambit|cancel\\w*|nirast\\w*|radd)\\s*(?:na+|nahi+n?|nhi|hone|ho\\s*sak\\w*|ho\\s*ja[iey]\\w*|kar\\s*(?:deng[ei]|deg[ai]|sak\\w*|na)|karne)|bach(?:ana|ane|ani|aana)\\w*",
  "(?:बंद|ब्लॉक|सस्पेंड|निलंबित|कैंसिल|निरस्त|रद्द)\\s*(?:न(?![\\u0900-\\u097f])|ना(?![\\u0900-\\u097f])|नहीं|होने|हो\\s*(?:सक|जाए)|कर\\s*(?:देंगे|देगा|सक|न)|करने)|बचान",
);
/** The registration and stamp offices themselves. */
const REG_OFFICE = named(
  "registrar\\w*|regi?strar\\w*|up\\s*-?\\s*pan[jz]iyak|pan[jz]iyak|pan[jz]i?yan|sub\\s*-?\\s*registrar|sampada\\w*|collector\\s*of\\s*stamp\\w*|(?:kam\\s*)?stamp\\w*|igr|impound\\w*",
  "रजिस्ट्रार|उप\\s*-?\\s*पंजीयक|पंजीयक|पंजीयन|संपदा|सम्पदा|स्टाम्प|स्टांप|इम्पाउंड|महानिरीक्षक",
);
/** What one asks of them. */
const REG_MATTER = named("home\\s*visit|ghar\\s*(?:aa?ka?r|aa?ke|pa?r|pe|aa?ya)|e-?\\s*stamp\\w*|slot|rag[ie]*st\\w*|reg[ie]*st\\w*|rjst\\w*|certified\\s*copy|nakal|vaa?pasi|refund", "घर\\s*(?:आकर|आके|पर)|होम\\s*विजिट|स्लॉट|रजिस्ट्री|प्रमाणित\\s*(?:प्रति|नकल)|नकल|रिफंड");
const TEHSIL = named(
  "teh?si?l\\w*|tah?si?l\\w*|na+mantaran\\w*|namantran|mutation\\w*|see?ma+nka?n\\w*|naa?pti\\w*|naa?p\\s*jo[kh]\\w*|bata?nkan|kha?sr\\w*|khatauni|diversion\\w*|diva?rsan|patwari|na[zj]ul|rcms|sdm|sdo|faa?wti|fauti|girdawari|bhu\\s*-?\\s*abhilekh|b-?1",
  "तहसील|नामांतरण|नामान्तरण|फौती|सीमांकन|नपती|बटांकन|खसरा|खसरे|खतौनी|डायवर्सन|डायवर्जन|व्यपवर्तन|पटवारी|नजूल|एसडीएम|एसडीओ|गिरदावरी|भू\\s*-?\\s*अभिलेख",
);
const APPEAL = /(?<![a-z])ap+[ei]+a?l\w*|अपील/i;
const REVISION = named("punri?kshan\\w*|punariksh\\w*|revision", "पुनरीक्षण|रिवीजन");
/** "sub registrar ne registry lauta di". */
const RETURNED = named("lauta\\w*|lota\\s*di\\w*|(?:waa?pa?s|vaa?pa?s)\\s*kar\\s*d[iey]\\w*|return\\w*|reject\\w*|objection\\w*|aa?patt?i\\w*|rok\\s*(?:di|rakh)\\w*|hold\\w*", "लौटा|वापस\\s*कर\\s*द|रिजेक्ट|आपत्ति|रोक\\s*(?:दी|रख)|होल्ड");
const SOFTWARE = /(?<![a-z])(?:mobile|android|software|website|app|play\s*store|download\w*|install\w*)(?![a-z])/i;

// ---------------------------------------------------------------- deeds

const CANCEL = named(
  "cancel\\w*|can?ci?l|kensal|kansal|radd|rad|ni?rast\\w*|revoke\\w*|revocation|terminat\\w*|vikhandan|(?:waa?pa?s|vaa?pa?s)\\s*(?:le\\w*|kar\\w*|karwa\\w*)|(?:kha?ta?m|samaa?pt)\\s*(?:kar\\w*|kr\\w*)|tod\\s*(?:na|ne|ni)|todna",
  "निरस्त|रद्द|रद|कैंसिल|कैंसल|खारिज\\s*कर|वापस\\s*(?:ले|कर)|(?:खत्म|समाप्त)\\s*कर|विखंडन|तोडना|टर्मिनेट",
);
/** What is cancelled is a booking or a request here, no deed. */
const BOOKING = named("slot|appointment|booking|draft|request|anurodh|order|check?\\w*|cheque", "स्लॉट|अपॉइंटमेंट|बुकिंग|ड्राफ्ट|अनुरोध|ऑर्डर|चेक");
/** Which paper undoes which, asked in this order. */
const UNDO: [base: string, undo: string][] = [
  ["will", "will-cancel"],
  ["poa", "poa-cancel"],
  ["partnership", "partnership-end"],
  ["rent", "lease-surrender"],
  ["lease", "lease-surrender"],
  ["agreement-sale", "agreement-cancel"],
  ["agreement", "agreement-cancel"],
  ["gift", "gift-cancel"],
  ["reconveyance", "reconveyance"],
  ["mortgage", "reconveyance"],
  ["adoption", "adoption"], // says there that it cannot be undone
];
const DEAL = named("saud[ae]|deal|bayaa?n[ae]|biyaa?n[ae]", "सौदा|सौदे|बयाना|बयाने|डील");
const DECREE = named("dic?kree?\\w*|dikri|decree?\\w*|digri|nishpaa?dan|execution\\s*case", "डिक्री|डिग्री|निष्पादन");
const COURT = named("court|kort|adaa?lat|nyayaa?lay\\w*|judge|arbitrat\\w*", "न्यायालय|कोर्ट|अदालत|आर्बिट्रेटर|मध्यस्थ");
const COURT_SAID = named("aa?desh|order|faisl\\w*|nirnay|jeet\\w*|jit\\w*|degree", "आदेश|फैसल|निर्णय|जीत");
const REGISTRY_WORD = "rag[ie]*st[a-z]*|reg[ie]*st[a-z]*|raji+st[a-z]*|rjst[a-z]*";
const REGISTRY = named(REGISTRY_WORD, "रजिस्ट्री|रजिस्टी|रजिस्टर");
/** "registry karwani hai": the wish itself is a registry. */
const REGISTRY_WISH = named(
  `(?:${REGISTRY_WORD})\\s*(?:bhi\\s*)?(?:k[ae]?r(?:wa|va|a)?n[aeio]\\w*|kr(?:wa|va|a)?n[aeio]\\w*|kar(?:wa|va|a)?\\s*(?:do|dijiye|dena)|banw\\w*|banan\\w*|chah\\w*|chaiye|hona|honi|likhw\\w*)`,
  "रजिस्ट्री\\s*(?:भी\\s*)?(?:करवान|करान|करनी|करना|बनव|बनान|चाहि|होनी|लिखव)",
);
const COPY = named("nakal|copy|copies|certified|duplicate|kho\\s*ga[iy]\\w*|gum\\w*", "नकल|कॉपी|प्रतिलिपि|प्रमाणित|खो\\s*ग|गुम");
const DEED = named("vilekh|deed|patra?|bainama|dastaa?ve[jz]", "विलेख|डीड|दस्तावेज|पत्र|बैनामा");
/** A thing of another office with a mistake in it: no correction deed. */
const NOT_A_DEED = named(
  "aa?dhaa?r|aadhar|adhar|samagra|pan\\s*card|voter\\w*|ration|bijli|marksheet|mark\\s*sheet|passport|kha?sr\\w*|khatauni|bhulekh|naksh[ae]|janam|birth|ayushman|rc",
  "आधार|समग्र|पैन|वोटर|राशन|बिजली|अंकसूची|मार्कशीट|पासपोर्ट|खसरा|खसरे|खतौनी|भूलेख|नक्शा|नक्शे|जन्म",
);
/** A plot from the government, a certificate, a scheme: got, not drafted. */
const FROM_OFFICE = named(
  "sarkaa?ri|govt|government|abaa?di|aabaa?di|panchayat|van\\s*adhikaa?r|bhoo?mi\\s*heen|yojana|scheme",
  "सरकारी|शासकीय|आबादी|पंचायत|वन\\s*अधिकार|भूमिहीन|योजना",
);
const PROPERTY = named(`${REGISTRY_WORD}|makaa?n|plots?|zam[ie]+n|jam[ie]+n|property|sampatti|ghar|dukaa?n|flat|khet|maa?lik`, "रजिस्ट्री|मकान|प्लॉट|प्लाट|जमीन|संपत्ति|सम्पत्ति|घर|दुकान|फ्लैट|खेत|मालिक");
const HER = ["patni|biwi|bivi|wife|beti\\w*|putri|daughter\\w*", "पत्नी|बीवी|बेटी|बेटियों|पुत्री"] as const;
const OTHERS = [
  "bet[ae]|beton|ladk[ae]|putra|sons?|bhai\\w*|brothers?|pati|husband|bahu|pot[aei]|maa|mata|mummy|papa|pita|father|mother|bahan|behen|sister",
  "(?:बेटे|बेटा|बेटों|लडके|लडका|पुत्र|भाई|भाइयों|पति|बहू|पोते|पोता|पोती|माँ|मां|माता|पिता|पापा|बहन)(?![\\u0900-\\u097f])",
] as const;
/** "patni ka naam registry me jodna hai", "patni ko makan me hissedar banana hai". */
const adds = ([latin, hindi]: readonly [string, string]) =>
  named(
    `(?:${latin})\\s*(?:ka|ki|ko)?\\s*(?:bhi\\s*)?(?:(?:naam|nam|name|share|hissedar|malik)\\s*(?:\\w+\\s+){0,5}(?:jod\\w*|jud\\w*|add|shaa?mil\\w*)|(?:\\w+\\s+){0,4}(?:hissedar|bhagidaa?r|saa?jhedaa?r)\\s*ban\\w*)`,
    `(?:${hindi})\\s*(?:का|की|को)\\s*(?:भी\\s*)?(?:(?:नाम|हिस्सेदार|मालिक)\\s*(?:[\\u0900-\\u097f]+\\s+){0,5}(?:जोड|जुड|शामिल|ऐड)|(?:[\\u0900-\\u097f]+\\s+){0,4}(?:हिस्सेदार|भागीदार|साझेदार)\\s*बन)`,
  );
const ADDS_HER = adds(HER);
const ADDS_OTHER = adds(OTHERS);
const HER_NAMED = named(...HER);
const OTHER_NAMED = named(...OTHERS);

const addsHerTo = (t: string): boolean => ADDS_HER.test(t) && PROPERTY.test(t) && !NOT_A_DEED.test(t);
/** The wife or a daughter is to be taken into the property's papers: a co-ownership deed. */
export const addsHer = (text: string): boolean => addsHerTo(plain(text));
/** Who gets a share of the owner's property: "her" = the wife or a daughter (co-ownership, a rate of its own), "other" = the gift of a share. */
export function shareFor(text: string, coowner: boolean): "her" | "other" | null {
  const t = plain(text);
  if (!coowner && !((ADDS_HER.test(t) || ADDS_OTHER.test(t)) && PROPERTY.test(t) && !NOT_A_DEED.test(t))) return null;
  return OTHER_NAMED.test(t) && !HER_NAMED.test(t) ? "other" : "her";
}

/** "gift me mila plot bechna hai", "vasiyat se aaya makan", "patte wali zameen": where the property comes from, not what is wanted. */
const ORIGIN = /^\s*(?:(?:me|mein|mai|se|में|मे|से)\s*(?:mil\w*|aa?y\w*|prapt|मिल|आय|आई|प्राप्त)|wal[aei]\s|वाल[ाेी]\s)/;
/** "marriage registration", "shop registration": no property's registry. */
const REGISTRATION = /^(?:reg[ie]*str?ation|registrat\w*)$/i;

/** To the end of the word that a match stops in. */
const wordEnd = (t: string, at: number): number => at + (/^[a-z\u0900-\u097f]*/.exec(t.slice(at))?.[0].length ?? 0);
/** Every row named in the sentence, with its place. */
function found(t: string): { row: DocumentRow; at: number; end: number; order: number }[] {
  const out: { row: DocumentRow; at: number; end: number; order: number }[] = [];
  DOCUMENTS.forEach((row, order) => {
    for (const m of t.matchAll(new RegExp(row.re.source, "gi"))) if (m[0] && !ORIGIN.test(t.slice(m.index + m[0].length))) out.push({ row, at: m.index, end: wordEnd(t, m.index + m[0].length), order });
  });
  // "gift deed ki registry karwani hai" registers the gift deed; "daan ki zameen ki registry" is a sale.
  for (const m of t.matchAll(new RegExp(REGISTRY_WISH.source, "gi"))) {
    const word = new RegExp(`(?:${REGISTRY_WORD}|रजिस्ट्री)`, "i").exec(m[0])!;
    const at = m.index + word.index;
    if (REGISTRATION.test(word[0]) && !PROPERTY.test(t.replace(word[0], " "))) continue;
    if (!out.some((f) => f.end <= at && /^\s*(?:ki|ka|ke|की|का|के)?\s*$/.test(t.slice(f.end, at)))) out.push({ row: ROW.get("sale")!, at, end: wordEnd(t, at + word[0].length), order: DOCUMENTS.length });
  }
  return out;
}

/** "makan bechna hai agreement banana hai": only "agreement" is named, the rest of the sentence says which. */
const AGREEMENT_ON: [about: RegExp, id: string][] = [
  [named("bata[iy]\\w*|adhiya|thek[ae]\\s*par", "बटाई|अधिया|ठेके\\s*पर"), "farm-lease"],
  [named("kira[iy]\\w*|rent\\w*|bhaa?d[ae]", "किराय|किराए|रेंट|भाडे|भाडा"), "rent"],
  [named("builder\\w*|flat\\s*bana\\w*", "बिल्डर"), "builder"],
  [named("thek[ae]\\w*|contractor\\w*|mistri|makaa?n\\s*bana?w\\w*|construction|nirmaa?n", "ठेके|ठेका|मिस्त्री|मकान\\s*बनव|निर्माण"), "work-contract"],
  [named("gaa?di|gaa?ri|car|bike|scooter|scooty|tractor|truck|auto", "गाडी|कार(?![\\u0900-\\u097f])|बाइक|स्कूटर|ट्रैक्टर|ट्रक"), "vehicle"],
  [named("(?:bech|bik|khari+d|sell|sale|saud|bayaa?n|biyaa?n|advance)\\w*", "बेच|बिक|खरीद|सौद|बयान|एडवांस"), "agreement-sale"],
  [named("partner\\w*|sa+jh[aei]\\w*", "पार्टनर|साझेदार|साझे"), "partnership"],
  [named("udhaa?r|karz\\w*|karj\\w*|loan|byaj|biyaj", "उधार|कर्ज|लोन|ब्याज"), "loan-agreement"],
];

/** "udhar diya hai uska kagaz banana hai", "gadi bech di likha padhi karni hai": only what it is about is said. */
const SOME_PAPER = named("kaa?ga[zj]\\w*|likha\\s*-?\\s*pa[dr]+h?i|likhapa[dr]+h?i|likhaa?wat|lekha", "कागज|लिखा\\s*-?\\s*पढी|लिखापढी|लिखावट");

/** The paper named in his words; null when none is. */
export function namedKind(said: string): DraftKind | null {
  const t = plain(said);
  const applies = names("application", t) && !SOFTWARE.test(t);
  // ---- a notice, or a licence that was stopped
  if (NOTICE.test(t) && !applies) {
    if (GOES_OUT.test(t) && !ANSWER.test(t) && !CAME_IN.test(t)) return get("notice");
    if (licensee(t)) return get(STOPPED.test(t) ? "licence-revision" : "licence-reply");
    if (COURT.test(t)) return null; // an advocate answers a court
    if (REG_OFFICE.test(t)) return get("office-reply");
    return get(ANSWER.test(t) || CAME_IN.test(t) ? "reply" : "notice");
  }
  if (licensee(t) && TO_PREVENT.test(t) && !applies) return get("licence-reply");
  if (licensee(t) && STOPPED.test(t) && !applies) return get("licence-revision");
  if (RETURNED.test(t) && REG_OFFICE.test(t) && !applies) return get("office-reply");
  // ---- letters to an office
  if (APPEAL.test(t) && (REG_OFFICE.test(t) || REG_MATTER.test(t))) return get("appeal-refusal");
  if (REVISION.test(t) && (licensee(t) || REG_OFFICE.test(t))) return get("licence-revision");
  if (applies) return get(LICENSEE.test(t) && !ELSEWHERE.test(t) ? "application-registrar" : TEHSIL.test(t) ? "application-tehsil" : REG_OFFICE.test(t) || REG_MATTER.test(t) ? "application-registrar" : "application");
  // ---- a deed that a court has ordered
  if ((DECREE.test(t) || (COURT.test(t) && COURT_SAID.test(t))) && (names("sale", t) || REGISTRY.test(t)) && !CANCEL.test(t)) return get("court-sale");
  // ---- undoing what was made
  if (CANCEL.test(t) && !BOOKING.test(t)) {
    for (const [base, undo] of UNDO) if (names(base, t)) return get(undo);
    if (DEAL.test(t)) return get("agreement-cancel");
    if (REGISTRY.test(t) || DEED.test(t) || ["sale", "release", "partition", "exchange", "family-settlement", "coownership"].some((id) => names(id, t))) return get("deed-cancel");
  }
  if (addsHerTo(t)) return get("coownership");
  // ---- else what stands before the wish, the last of it: "trust ke liye zameen ka daan patra banwana hai" = the gift
  const all = found(t).filter(({ row }) => {
    if (row.id === "amendment") return !NOT_A_DEED.test(t) || REGISTRY.test(t) || DEED.test(t);
    if (row.id === "lease") return !FROM_OFFICE.test(t);
    if (row.id === "sale") return !COPY.test(t);
    if (row.id === "application") return applies;
    if (row.id === "exchange") return /exchange/.test(t) ? PROPERTY.test(t) || DEED.test(t) : true;
    return true;
  });
  if (!all.length) {
    // A house or a field sold is a registry or an agreement: he has to say which.
    const about = SOME_PAPER.test(t) && WANT.test(t) ? AGREEMENT_ON.find(([re]) => re.test(t))?.[1] : null;
    return about && about !== "agreement-sale" ? get(about) : null;
  }
  const wish = t.search(ORDERS) >= 0 ? t.search(ORDERS) : t.search(WANT);
  const before = wish < 0 ? all : all.filter((f) => f.at < wish);
  const longer = (a: (typeof all)[number], b: (typeof all)[number]) => a.at - b.at || b.end - a.end || a.order - b.order;
  const best = before.length ? before.sort((a, b) => b.end - a.end || longer(a, b))[0]! : all.sort(longer)[0]!;
  if (best.row.id === "agreement") return get(AGREEMENT_ON.find(([about]) => about.test(t))?.[1] ?? "agreement");
  return get(best.row.id);
}

const QUESTION = /[?？]|(?<![a-z])(?:kya|kaise|kese|kab|kyu\w*|kyo\w*|kitn\w*|kaun|kon|kaha|kahan|how|when|why|what)(?![a-z])|क्या|कैसे|कब|क्यों|कितन|कौन|कहां/;
/** A letter or bond that is in no row: "supurdnama banana hai", "experience letter likhna hai". */
const ANY_PAPER = named("[a-z]+\\s*(?:letter|patra?|nama)|[a-z]{3,}nama", "[\\u0900-\\u097f]+\\s*(?:पत्र|नामा|लेटर)");
/** Given by an office, a printer or the heart, not drafted here. */
const NOT_WRITTEN = named(
  "pra?maa?n\\s*-?\\s*patra?|certificat\\w*|nimantran\\w*|invitation|prem|love|samaa?chaa?r|prashn\\w*|question|admit|mark\\w*|visiting|prescription",
  "प्रमाण\\s*-?\\s*पत्र|प्रमाणपत्र|निमंत्रण|आमंत्रण|प्रेम|समाचार|प्रश्न",
);
/** `t` = plain words without a row of their own. */
function otherPaper(t: string): DraftKind | null {
  const fits = t.trim().split(/\s+/).length <= 10 && ORDERS.test(t) && ANY_PAPER.test(t) && !NOT_WRITTEN.test(t) && !NOT_A_DEED.test(t) && !COPY.test(t) && !NOTICE.test(t);
  return fits ? documentById("other", t) : null;
}

/**
 * "draft bana doge kya sansodhan ka", "दान पत्र बनवाना है", "service provider ka notice aaya hai": a paper that he wants
 * made. A usual sale or mortgage too (`usual`): the intake has its own questions for them.
 */
export function wantsDeedMade(text: string): DraftKind | null {
  const kind = namedKind(text);
  const t = plain(text);
  if (ASKS_WHAT.test(t) || ADVICE.test(t)) return null;
  if (!kind) return otherPaper(t);
  if (kind.group === "reply" && WHAT_TO_DO.test(t) && !ANSWER.test(t)) return null;
  if (kind.group === "deed" && (COSTS.test(t) || (STAMP.test(t) && !ORDERS.test(t.replace(/(?:stamp\w*|स्टा(?:म्|ं)प)\s*(?:paper|पेपर)?\s*(?:chahi\w*|चाहि\S*)/g, " "))))) return null;
  // "trust deed", "seemankan ke liye avedan": the name alone, as an answer to "what do you need?".
  const count = t.trim().split(/\s+/).length;
  if ((count <= 4 || (count <= 7 && (ENDS_IN_A_NAME.test(t) || names("application", t)))) && /[a-z\u0900-\u097f]{4}/.test(t) && !MORE_THAN_A_NAME.test(t)) return kind;
  // "DR office ka notice hai meri ID ke liye": told, not asked.
  if (kind.group === "reply" && !QUESTION.test(t)) return kind;
  const words = kind.group === "reply" ? HAPPENED : kind.group === "letter" ? SENDS : /-cancel$|-end$|-surrender$/.test(kind.id) ? UNDOES : WANT;
  return words.test(t) ? kind : null;
}

/** While the papers or details of one are awaited: a short, clear order for another one. */
export function ordersAnother(text: string, now: Pick<DraftKind, "id">): DraftKind | null {
  const t = plain(text);
  const count = t.trim().split(/\s+/).length;
  if (count > 7 || !(ORDERS.test(t) || (count <= 4 && REGISTRY_WISH.test(t)))) return null;
  const kind = wantsDeedMade(text);
  return kind && kind.id !== now.id ? kind : null;
}

/** Words that speak of the paper in his hands. */
const OF_THIS =
  /(?:इस|उस)\s*(?:में|मे|को|का|की|के|पर)|जगह|गलत|लिख|नाम|बदल|सुधार|हटा|जोड|(?<![a-z])(?:[iu]s\s*(?:me|mein|mai|ko|ka|ki|ke|par)|jagah|jgah|galat|galt|likh\w*|naam|name|badal\w*|badl\w*|sudha?a?r\w*|hata\w*|jod\w*)(?![a-z])/;
/** A finished draft lies with him: does he order a second paper, rather than correct that one? */
export function ordersNext(text: string, doc: string | null): boolean {
  const kind = ordersAnother(text, { id: doc ?? "" });
  return !!kind && !kind.usual && !OF_THIS.test(plain(text));
}

// ---------------------------------------------------------------- what this office does not write

/** Court pleadings, bail, divorce: an advocate's work. */
const PLEADING = named(
  "da+wa\\s*(?:patra?|pesh|daa?yar|laga\\w*)|(?:civil|court|kort)\\s*(?:me\\s*|mein\\s*|ka\\s*)?da+wa|vaa?d\\s*(?:patra?|pesh|daa?yar)|(?:case|kes|mukada?ma|mukadma)\\s*(?:file|daa?yar|laga\\w*|ka\\s*(?:draft|kaa?gaz))|written\\s*statement|jawaa?b\\s*daa?wa|petition\\w*|yaa?chika|writ|bail|jama?a?nat\\s*(?:yaa?chika|aa?vedan|ki\\s*ar[jz]i)|tala+[qk]\\w*|divorce|vakaa?latnama|wakaa?latnama|parivaa?d|fir|plaint|summon\\w*|(?:court|kort|adaa?lat|nyayaa?lay)\\s*(?:ka|ke|ki|se)\\s*(?:noti[cs]e?|saman|samman)",
  "दावा\\s*(?:पत्र|पेश|दायर|लगा)|(?:सिविल|कोर्ट)\\s*(?:में\\s*|का\\s*)?दावा|वाद\\s*(?:पत्र|दायर)|जवाब\\s*दावा|याचिका|रिट|जमानत\\s*(?:याचिका|आवेदन|की\\s*अर्जी)|तलाक|वकालतनामा|परिवाद|एफ\\s*आई\\s*आर|(?:केस|मुकदमा|मुकदमे)\\s*(?:लगान|दायर|का\\s*(?:ड्राफ्ट|कागज))|समन|(?:कोर्ट|अदालत|न्यायालय)\\s*(?:का|के|की|से)\\s*नोटिस",
);
/** The paper beside a case is ours: "केस के लिए शपथ पत्र", "तलाक का समझौता". */
const BESIDE = named("affida\\w*|shapath\\w*|samjh?au?t\\w*|agreement|vasiyat\\w*|kira[iy]\\w*", "शपथ|हलफ|समझौत|अनुबंध|वसीयत|किराय");
/** "पुरानी तारीख में बनवाना है". */
const BACKDATED = named(
  "back\\s*-?\\s*date\\w*|(?:pura?n[ie]|pichh?li|pehle\\s*ki)\\s*(?:taa?ri?kh|taa?reekh|date)\\s*(?:me|mein|mai|se|par|daa?l\\w*)",
  "बैक\\s*डेट|(?:पुरानी|पिछली|पहले\\s*की)\\s*(?:तारीख|डेट|दिनांक)\\s*(?:में|मे|से|पर|डाल)",
);

export const ADVOCATE_WORK =
  "यह न्यायालय में दाखिल होने वाला कागज़ है। इसे वकील ही बनाते और दाखिल करते हैं, इसलिए इसका ड्राफ्ट हम नहीं बनाते।\n" +
  "महिला, SC/ST, दिव्यांग और कम आय वालों को जिला विधिक सेवा प्राधिकरण से मुफ़्त वकील मिलता है: हेल्पलाइन 15100।\n" +
  "इससे जुड़ा शपथ पत्र, समझौता पत्र, अनुबंध या संपत्ति का कोई दस्तावेज़ चाहिए तो वह यहीं बन जाएगा, उसका नाम लिखें।";
export const NO_BACKDATE =
  "पुरानी तारीख में दस्तावेज़ नहीं बनता: दस्तख़त की असली तारीख ही लिखी जाती है, नहीं तो कागज़ जाली माना जा सकता है।\n" +
  'जो बात पहले तय हुई थी, उसे आज की तारीख के दस्तावेज़ में "पूर्व में दिनांक ... को तय हुआ था" लिख कर दर्ज कर सकते हैं। ऐसा बनवाना हो तो दस्तावेज़ का नाम लिखें।';

/** The answer to a wish for a paper that this office must not write; null = nothing of that kind. */
export function refusedDraft(text: string): string | null {
  const t = plain(text);
  if (ASKS_WHAT.test(t)) return null;
  if (BACKDATED.test(t) && (ORDERS.test(t) || WANT.test(t)) && !COPY.test(t)) return NO_BACKDATE;
  // Only when the paper itself is wanted; "talaq kaise hota hai", "case lagana hai kya karu" are questions.
  const paper = /ड्राफ्ट|बनव|बनान|बना\s*द|लिखव|लिख\s*द|तैयार|(?<![a-z])(?:dra+f+t\w*|formate?|ban[wv]\w*|bana\s*d\w*|banan\w*|likhw\w*|likh\s*d\w*|taiya?r\w*)(?![a-z])/.test(t);
  return paper && PLEADING.test(t) && !BESIDE.test(t) ? ADVOCATE_WORK : null;
}

/** "kaun kaun se draft bante hain", "saare draft ki list". */
export function asksAllDrafts(text: string): boolean {
  const t = plain(text);
  return (
    t.split(/\s+/).length <= 12 &&
    /ड्राफ्ट|दस्तावेज|(?<![a-z])(?:draft\w*|dastaa?ve[jz]\w*|document\w*|deeds?)(?![a-z])/.test(t) &&
    /कौन|क्या\s*-?\s*क्या|सूची|लिस्ट|सारे|सभी|(?<![a-z])(?:ka?u?o?n\s*-?\s*ka?u?o?n|kya\s*-?\s*kya|ka?u?o?n\s*s[ei]|konse|kaunse|list|suchi|saa?re|sab|sabhi|all|which)(?![a-z])/.test(t) &&
    /बन|सूची|लिस्ट|लिख|(?<![a-z])(?:ban\w*|bna\w*|list|suchi|make|write|likh\w*)(?![a-z])/.test(t) &&
    !ASKS_WHAT.test(t) &&
    !namedKind(text)
  );
}
export const ALL_DRAFTS =
  "हम ये सब ड्राफ्ट बनाते हैं 📝\n" +
  "*संपत्ति:* विक्रय पत्र (रजिस्ट्री), दान पत्र, सह-स्वामित्व, हक त्याग, बंटवारा, पारिवारिक व्यवस्था, विनिमय (अदला-बदली), पट्टा / लीज, GDA पट्टा अंतरण, किरायानामा, बटाई, बंधक, बंधक मुक्ति, रास्ते का अधिकार, संशोधन, निरस्तीकरण, डिक्री पर विक्रय पत्र\n" +
  "*परिवार:* वसीयत, मुख्तारनामा, गोदनामा, और इन्हें रद्द करने के पत्र\n" +
  "*अनुबंध:* विक्रय अनुबंध (बयाना), बिल्डर, ठेका, उधार, समझौता, जमानतनामा, वाहन बिक्री, कोई भी एग्रीमेंट\n" +
  "*संस्था:* ट्रस्ट, साझेदारी, समिति, अधिकार पत्र\n" +
  "*कागज़:* शपथ पत्र, सहमति / NOC, घोषणा पत्र, रसीद, क्षतिपूर्ति बंध पत्र, कब्ज़ा पत्र\n" +
  "*सरकारी काम:* पंजीयन कार्यालय, तहसील या किसी भी दफ़्तर को आवेदन; नोटिस देना; नोटिस का जवाब (सेवा प्रदाता के लाइसेंस / ID वाला भी)\n" +
  "ड्राफ्ट शुद्ध हिंदी या शुद्ध अंग्रेज़ी में बनता है।\n" +
  "जो चाहिए उसका नाम लिख दीजिए।";
