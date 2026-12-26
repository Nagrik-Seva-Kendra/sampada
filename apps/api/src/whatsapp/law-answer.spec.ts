import { describe, expect, it } from "vitest";
import { conveyanceParts, partsTotal } from "./guideline/calculator.js";
import { kinDeedDuty } from "./guideline/deed-duty.js";
import { ANSWER_ALL_SYSTEM, answerAllFor, answerFromBook, askAgain, commas, fillSums, lawAsk, lawTail, lawText, linesWith, parseAnswer, plainDigits, strayFigures, tongueAsked, tongueOf, workOut } from "./law-answer.js";
import { LAW_BOOK, type LawId, lawNote } from "./law-book.js";

const IDS = Object.keys(LAW_BOOK) as LawId[];

describe("who gets it", () => {
  const key = { ANTHROPIC_API_KEY: "k" };
  it("test (or a word it does not know) = only the owner and the test numbers", () => {
    const test = { ...key, WA_ANSWER_ALL: "test" };
    expect(answerAllFor("919000001111", test)).toBe(false);
    expect(answerAllFor("919000001111", { ...key, WA_ANSWER_ALL: "onn" })).toBe(false);
    expect(answerAllFor("919000001111", { ...test, WA_AI_TEST_NUMBERS: "90000 01111" })).toBe(true);
    expect(answerAllFor("919000002222", { ...test, WA_OWNER_NUMBERS: "+91 90000 02222" })).toBe(true);
    expect(answerAllFor("919000002222", { ...test, WA_ALERT_NUMBERS: "9000002222" })).toBe(true);
  });
  it("unset or on = everybody, off = nobody, no key = nobody", () => {
    expect(answerAllFor("919000001111", key)).toBe(true);
    expect(answerAllFor("919000001111", {})).toBe(false);
    expect(answerAllFor("919000001111", { ...key, WA_ANSWER_ALL: "on" })).toBe(true);
    expect(answerAllFor("919000001111", { ...key, WA_ANSWER_ALL: "off", WA_AI_TEST_NUMBERS: "9000001111" })).toBe(false);
    expect(answerAllFor("919000001111", { WA_ANSWER_ALL: "on" })).toBe(false);
  });
});

describe("the language somebody writes", () => {
  it.each([
    ["बेटी का पिता की जमीन में कितना हिस्सा है?", "hi"],
    ["beti ka papa ki zameen me kitna hissa hai", "hinglish"],
    ["registry ke baad namantaran kitne din me hota h", "hinglish"],
    ["What is the TDS on buying a house?", "en"],
    ["how much tax do I have to pay after selling my plot", "en"],
    ["माझ्या जमिनीचा सातबारा कसा मिळेल? मला सांगा", "mr"],
    ["મકાન વેચવા પર કેટલો ટેક્સ લાગે?", "gu"],
    ["ਮਕਾਨ ਦੀ ਰਜਿਸਟਰੀ ਕਿਵੇਂ ਹੋਵੇਗੀ?", "pa"],
    ["வீடு விற்றால் எவ்வளவு வரி?", "ta"],
    ["ఇల్లు అమ్మితే పన్ను ఎంత?", "te"],
    ["বাড়ি বিক্রি করলে কত কর?", "bn"],
    ["مکان بیچنے پر کتنا ٹیکس لگتا ہے", "ur"],
    ["Registry karwani hai, documents kya lagenge", "hinglish"],
  ])("%s", (t, want) => expect(tongueOf(t)).toBe(want));
  it.each(["ok", "2", "Murar 1200 sqft", "Hello", "👍", "Ramesh Kumar", "9876543210"])("%s does not tell", (t) => expect(tongueOf(t)).toBeNull());
  it.each([
    ["english me batao", "en"],
    ["Please reply in English", "en"],
    ["हिंदी में बताइए", "hi"],
    ["hindi me likho", "hi"],
    ["मराठी मध्ये सांगा", "mr"],
    ["gujarati ma bolo", "gu"],
  ])("asked for: %s", (t, want) => expect(tongueAsked(t)).toBe(want));
  it.each(["मेरा नाम हिंदी प्रसाद है", "registry kab hogi", "beti ka hissa"])("%s asks for none", (t) => expect(tongueAsked(t)).toBeNull());
});

describe("a question for the law book", () => {
  it.each(["TDS kitna lagega 60 lakh ke makan par", "दान पत्र पर इनकम टैक्स कितना लगेगा?", "धारा 47 क्या है", "capital gain kaise bachaye", "is there any tax on gift from father", "RERA me shikayat kaise kare"])("%s = strong", (t) => expect(lawAsk(t)).toBe("strong"));
  it.each(["बेटी का पुश्तैनी जमीन में हिस्सा होता है क्या", "kirayedar makan khali nahi kar raha kya kare", "namantaran kitne din me hota hai", "can my brother sell his share without me"])("%s = soft", (t) => expect(lawAsk(t)).toBe("soft"));
  it.each(["रजिस्ट्री का खर्च कितना लगेगा", "दान पत्र का खर्च", "मुरार का रेट क्या है", "haan", "Ramesh Sharma", "1200 sqft plot murar", "2", "mera kaam kab tak hoga", "नमस्ते"])("%s = not", (t) => expect(lawAsk(t)).toBeNull());
});

describe("the reply in its parts", () => {
  it("the form's own words never reach the customer", () => {
    expect(parseAnswer("<message>\nहाँ, लगेगा।\n</message>\n===\nlaw: TDS\ndo: none").text).toBe("हाँ, लगेगा।");
    expect(parseAnswer("<the message to the customer>\nYes.\n===\nlaw: none\ndo: none").text).toBe("Yes.");
    expect(parseAnswer("दूरी < 2 किमी हो तो टैक्स लगेगा।\n===\nlaw: none\ndo: none").text).toBe("दूरी < 2 किमी हो तो टैक्स लगेगा।");
  });

  it("words, law, what to do", () => {
    expect(parseAnswer("हाँ, बराबर हिस्सा है।\n===\nlaw: DAUGHTER, HEIRS\ndo: none")).toEqual({ text: "हाँ, बराबर हिस्सा है।", law: ["DAUGHTER", "HEIRS"], act: "none", find: "" });
    expect(parseAnswer('तहसील में पूछिए।\n===\nlaw: none\ndo: look\nfind: "मध्यप्रदेश खसरा नकल शुल्क"')).toEqual({ text: "तहसील में पूछिए।", law: [], act: "look", find: "मध्यप्रदेश खसरा नकल शुल्क" });
    expect(parseAnswer("===\nlaw: none\ndo: none\nfind: none").find).toBe("");
  });
  it("without the line, with unknown names and odd words", () => {
    expect(parseAnswer("Yes.\nlaw: tds, NOSUCH\ndo: Ask")).toEqual({ text: "Yes.", law: ["TDS"], act: "ask", find: "" });
    expect(parseAnswer("Bas itna hi.")).toEqual({ text: "Bas itna hi.", law: [], act: "none", find: "" });
    expect(parseAnswer("===\nlaw: none\ndo: cost")).toEqual({ text: "", law: [], act: "cost", find: "" });
    expect(parseAnswer("a\n===\nlaw: none\ndo: hack")).toMatchObject({ act: "none" });
  });
  it("no markdown", () => expect(parseAnswer("## हाँ\n**1% TDS**\n- एक\n===\nlaw: TDS\ndo: none").text).toBe("हाँ\n*1% TDS*\n• एक"));
});

describe("sums are the program's", () => {
  it.each([
    ["6000000*1/100", 60000],
    ["(9000000-4000000)*12.5/100", 625000],
    ["60,00,000 * 1 / 100", 60000],
    ["2+3*4", 14],
    ["-5+10", 5],
  ])("%s", (e, v) => expect(workOut(e as string)).toBe(v));
  it.each(["process.exit(1)", "1/0", "2**3**9x", "", "(1+2", "1..2", "5 5 +"])("%s is no sum", (e) => expect(workOut(e)).toBeNull());
  it("Indian commas in the text", () => {
    expect(commas(6000000)).toBe("60,00,000");
    expect(fillSums("TDS ₹{=6000000*1/100} बनेगा।")).toEqual({ text: "TDS ₹60,000 बनेगा।", inputs: ["6000000", "1", "100"], results: ["60,000"], bad: false });
    expect(fillSums("₹{=60 lakh*1%}").bad).toBe(true);
  });
});

describe("no figure from nowhere", () => {
  const say = [lawText(["TDS"]), "60 lakh ke makan par TDS?"];
  it("figures of the named line and of the chat pass", () => {
    expect(strayFigures("50 लाख या ज़्यादा हो तो 1% TDS। Form 141, 30 दिन में।", say)).toEqual([]);
    expect(strayFigures("₹50,00,000 से ऊपर", say)).toEqual([]);
    expect(strayFigures("५० लाख, १%", say)).toEqual([]);
    expect(strayFigures("Your ₹60 lakh house", say)).toEqual([]);
  });
  it("others do not", () => {
    expect(strayFigures("2% TDS कटेगा", say)).toEqual(["2%"]);
    expect(strayFigures("30% कटेगा", say)).toEqual(["30%"]);
    expect(strayFigures("30 साल में जमा करें", say)).toEqual(["30"]);
    expect(strayFigures("7 दिन में जमा करें", say)).toEqual(["7"]);
    expect(strayFigures("धारा 194 देखिए", [lawText(["CASH"])])).toEqual(["194"]);
    expect(strayFigures("૨૦ લાખ", say)).toEqual(["20"]);
  });
  it("list numbers, small counts and the office's phone pass", () => {
    expect(strayFigures("1. रजिस्ट्री\n2. खसरा\nदो रास्ते: 2 तरीके हैं। फ़ोन 78984 75648", say)).toEqual([]);
    expect(strayFigures("3 साल", say)).toEqual(["3"]);
  });
  it("the second try is told where the figure stands", () => {
    expect(linesWith("20,000")).toContain("CASH");
    expect(askAgain(["20,000"], false)).toContain("CASH");
  });
  it("digits of every script", () => expect(plainDigits("५০૬੭௮౯೦൧٢۳")).toBe("5067890123"));
});

describe("the law book", () => {
  it("no PAN: the customer hears the form's name as SAMPADA has it", async () => {
    expect(lawNote("PAN").says).toContain("Form 60 (फ़ॉर्म 60) is filled for him on SAMPADA");
    const say = async (text: string) => answerFromBook(async () => `${text}\n===\nlaw: PAN\ndo: none`, [], "PAN नहीं है, रजिस्ट्री हो जाएगी?", "hi");
    expect(await say("हाँ, हो जाएगी। PAN न हो तो SAMPADA पर फ़ॉर्म 60 भरा जाता है। सौदा ₹45 लाख से ऊपर हो तो PAN के लिए आवेदन भी करना होगा।")).toMatchObject({ tries: 1, law: ["PAN"] });
    expect(await say("हाँ, फ़ॉर्म 69 भर दीजिए।")).toMatchObject({ text: "", act: "look", find: "PAN नहीं है, रजिस्ट्री हो जाएगी?" });
  });

  it("names of laws: Hindi for Hindi, English for the rest", () => {
    expect(lawTail(["TDS"], "hi")).toBe("\n\n📖 आयकर अधिनियम, 2025 की धारा 393(1)");
    expect(lawTail(["TDS", "TDSRENT"], "hinglish")).toBe("\n\n📖 Income-tax Act, 2025, s. 393(1)");
    expect(lawTail(["OWITNESS"], "hi")).toBe("");
  });
  it("every line is short, sourced or marked as not re-read, and named in both languages or in none", () => {
    for (const id of IDS) {
      const n = lawNote(id);
      expect(n.says.length, id).toBeLessThan(700);
      expect(!!n.hi, id).toBe(!!n.en);
      if (n.read) expect(n.src, id).toMatch(/^https:\/\//);
      if (n.read) expect(n.read, id).toMatch(/^\d\d-\d\d-\d{4}$/);
      expect(/[\u0900-\u097F]/.test(n.en), id).toBe(false);
      expect(n.says.includes("|"), id).toBe(false);
    }
  });
  it("the names of sections agree between the two languages", () => {
    for (const id of IDS) {
      const nums = (s: string) => (s.match(/\d+/g) ?? []).sort().join();
      expect(nums(lawNote(id).hi), id).toBe(nums(lawNote(id).en));
    }
  });
  it("all of it is in the instructions; a deed's percentages only in their own lines", () => {
    for (const id of IDS) expect(ANSWER_ALL_SYSTEM).toContain(`${id} | `);
    const rest = ANSWER_ALL_SYSTEM.split("\n").filter((l) => !/^RATE/.test(l)).join("\n");
    expect(rest).not.toMatch(/9\.5\s*%|6\.75\s*%|6\.5\s*%/);
    expect(ANSWER_ALL_SYSTEM.length).toBeLessThan(62_000);
  });
  it("the percentages are the calculator's", () => {
    const pct = (part: number, whole: number) => `${Math.round((part / whole) * 100000) / 1000}%`;
    const V = 10_000_000;
    const sale = (urban: boolean, price = 0) => partsTotal(conveyanceParts(V, urban, price));
    const rate = lawNote("RATE").says;
    expect(rate).toContain(`stamp duty ${pct(sale(true), V)} in a town`);
    expect(rate).toContain(`${pct(sale(false), V)} in a village`);
    expect(rate).toContain(`extra duty of ${pct(sale(true, 2 * V) - sale(true), V)} in a town, ${pct(sale(false, 2 * V) - sale(false), V)} in a village`);
    const gift = (urban: boolean) => kinDeedDuty("gift", V, true, urban);
    const kin = lawNote("RATEKIN").says;
    expect(kin).toContain(`stamp duty ${pct(gift(true).stamp, V)} in a town, ${pct(gift(false).stamp, V)} in a village, registration fee ${pct(gift(true).registration, V)}`);
    const release = kinDeedDuty("release", V, true, true);
    expect(kin).toContain(`stamp duty ${pct(release.stamp, V)}, at least ₹1,000, registration fee ${pct(release.registration, V)}`);
    expect(kinDeedDuty("release", 100, true, true).stamp).toBe(1000);
    expect(kinDeedDuty("gift", V, false, true)).toMatchObject({ stampPct: 9.5, regPct: 3 });
  });
  it("a sum from those percentages is not sent: the calculator does it", async () => {
    const a = await answerFromBook(async () => "₹{=4000000*9.5/100} स्टाम्प लगेगा।\n===\nlaw: RATE\ndo: none", [], "40 लाख की रजिस्ट्री पर स्टाम्प?", "hi");
    expect(a).toMatchObject({ act: "cost", text: "" });
  });
});
