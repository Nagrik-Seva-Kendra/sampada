/**
 * "आदमी कुछ भी पूछे, सही जवाब मिले": who the bot is, small talk, what the book does not hold (government websites),
 * the second reader, questions in the middle of the bot's own questions, and the owner asking on his own number.
 * Claude is played by the test; no message and no request leaves.
 */
import { Logger } from "@nestjs/common";
import { DEFAULT_ATTENDANCE_SETTINGS } from "@sampada/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnswerAllService, lookUpState } from "./answer-all.service.js";
import { CustomerQuestionsService } from "./customer-questions.service.js";
import { matchLearned, questionKeys } from "./customer-questions.js";
import { FrontDoorService, GO_ON, LOOKING, NOT_FOUND, NOT_SURE, WRONG_NOTED } from "./front-door.service.js";
import { ANSWER_ALL_SYSTEM, asksWho, CHECK_SYSTEM, checkAsk, nearLines, nowInIndia, plainTalk, readCheck, strayFigures, tongueOf, whoIAm, withoutToday, wrongScript } from "./law-answer.js";
import { isOfficial, LOOK_FIRST, LOOK_SITES, LOOK_SITES_NAMED, lookOtherwise, lookTail, lookTool, type LookWith, OFFICIAL_SITES, readLook } from "./look-up.js";
import { OWNER_DRAFT_HELP, OWNER_NOT_NOTED, OwnerAssistantService } from "./owner-assistant.service.js";
import { asksOffice, forAssistant, forCalculator } from "./rule-or-ask.js";
import { parseMenuChoice } from "./wa-smart.js";
import { asksAround, hasTaskInstruction, isOwnersQuestion, isOwnersWork, OWNER_HELP, OWNER_UNCLEAR, OWNER_WAITING, QUESTION_HELP, TASK_OR_QUESTION } from "../tasks/task-rules.js";
import { TongueService } from "./tongue.service.js";
import { WhatsappService } from "./whatsapp.service.js";

const P = "919000001111";
const OWNER = "919000002222";
/** Saturday 26-12-2026, 5:16 am in Gwalior. */
const NOW = Date.UTC(2026, 11, 25, 23, 46);
beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "k");
  vi.stubEnv("WA_ANSWER_ALL", "on");
  vi.stubEnv("WA_OWNER_NUMBERS", "9000002222");
  vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
  vi.stubEnv("WA_DEBOUNCE_MS", "0");
  vi.stubEnv("WA_ACCESS_TOKEN", "t");
  vi.stubEnv("WA_PHONE_NUMBER_ID", "111");
  vi.stubEnv("WA_TAP_CHOICES", "off");
  for (const l of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, l).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const said = (t: string) => ({ ok: true, status: 200, json: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] }) }) as Response;
/** The API says no, in its own words. */
const refused = (why: string, status = 400) => ({ status, why });
/** Claude: `book` answers from the law book in order, `check` the second reader (OK when empty), `look` the web search. */
function claude(book: string[], check: string[] = [], look: (any | number)[] = []) {
  const asks: any[] = [];
  const checks: any[] = [];
  const looks: any[] = [];
  let b = 0;
  const f = async (_u: any, init: any) => {
    const body = JSON.parse(init.body);
    if (body.system === CHECK_SYSTEM) {
      checks.push(body);
      return said(check.shift() ?? "OK");
    }
    if (body.tools) {
      looks.push(body);
      const r = look.shift() ?? { stop_reason: "end_turn", content: [{ type: "text", text: "NOTHING" }] };
      if (typeof r === "number") return new Response("", { status: r });
      if (r.why) return { ok: false, status: r.status, json: async () => ({ type: "error", error: { type: "invalid_request_error", message: r.why } }) } as Response;
      return { ok: true, status: 200, json: async () => r } as Response;
    }
    asks.push(body);
    return said(book[Math.min(b++, book.length - 1)] ?? "");
  };
  return { f: f as any, asks, checks, looks };
}
const LINK = "https://webgis2.mpbhulekh.gov.in/";
const found = (text: string, cited: string, url = LINK) => ({
  stop_reason: "end_turn",
  content: [
    { type: "text", text: "Dekhta hoon." },
    { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "q" } },
    { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url, title: "भू-अभिलेख", encrypted_content: "x", page_age: "4 August 2026" }] },
    { type: "text", text, citations: [{ type: "web_search_result_location", url, title: "भू-अभिलेख", encrypted_index: "y", cited_text: cited }] },
  ],
});
const LOOK = "Patwari ya tehsil mein poochhiye.\n===\nlaw: none\ndo: look\nfind: मध्यप्रदेश खसरा नकल शुल्क";

describe("who are you", () => {
  it.each([
    "Apka naam kya hai ...??", "What is your name ?", "Okay thanks\nApka naam kya hai ...??", "Apka naam kya hai ...??\nWhat is your name ?", "aapka naam?", "तुम्हारा नाम क्या है", "आपका नाम बताइए",
    "aap kaun ho", "tum kon ho bhai", "आप कौन हैं?", "who are you", "who r u", "kisse baat kar raha hu", "kaun bol raha hai", "aap robot ho kya", "kya aap insaan ho?", "are you a bot?", "is this a robot", "ye bot hai kya", "tell me your name",
    "naam kya hai aapka", "अपना नाम तो बताओ", "क्या आप रोबोट हैं?",
  ])("%s", (t) => expect(asksWho(t)).toBe(true));

  it.each([
    "seller ka naam kya likhna hai", "registry me naam galat hai", "ye registry asli hai kya", "ye asli hai ya nakli", "mera naam Ramesh hai", "malik kaun hai is plot ka", "plot kiske naam hai", "gawah kaun ban sakta hai",
    "in your name", "aapka naam registry me kaise aayega aur TDS kitna lagega", "naam badalna hai", "kaun kaun se kagaz lagenge", "aap kaun kaun se din khule ho", "bete ka naam kaise judega", "hello", "2",
  ])("not: %s", (t) => expect(asksWho(t)).toBe(false));

  it("a name, never a pretended person; the owner is not told his own number", () => {
    expect(whoIAm("hinglish")).toMatch(/^🙏 Main \*Munshi ji\* hoon, Nagrik Seva Kendra ka digital sahayak\.[\s\S]*78984 75648$/);
    expect(whoIAm("en")).toContain("digital assistant");
    expect(whoIAm("hi")).toContain("डिजिटल सहायक");
    expect(whoIAm("hinglish", true)).not.toContain("78984");
  });
});

describe("the clock and small talk", () => {
  it("the time above the message", () => {
    expect(nowInIndia(NOW)).toBe("Saturday, 26-12-2026, 5:16 am");
    expect(nowInIndia(Date.UTC(2026, 11, 26, 6, 35))).toBe("Saturday, 26-12-2026, 12:05 pm");
  });
  it.each(["आज 26 दिसंबर 2026, शनिवार है।", "Aaj 26-12-2026 hai, kal 27 December.", "Today is December 26, 2026.", "अभी सुबह के 5:16 बजे हैं।", "Agla somwar 28 dec ko hai."])("known from the clock: %s", (t) =>
    expect(withoutToday(t, NOW).match(/\d/g)).toBeNull(),
  );
  it("a bare figure of today's date is still a figure", () => {
    expect(withoutToday("26% TDS, 30 दिन में, 12 साल", NOW)).toBe("26% TDS, 30 दिन में, 12 साल");
    expect(withoutToday("26 दिन में दिसंबर तक", NOW)).toContain("26");
  });
  it("what the book must answer for, and what it need not", () => {
    expect(plainTalk("Bharat kab azad hua?", "15 August 1947 ko.")).toBe(true);
    expect(plainTalk("joke sunao", "Ek joke: ...")).toBe(true);
    for (const t of ["registry kitne din me", "₹500 lagenge", "2% katega", "plot ka kya", "वसीयत कैसे", "30 दिन के अंदर", "tax lagega"]) expect(plainTalk(t), t).toBe(false);
  });
});

function service(...a: Parameters<typeof claude>) {
  const s = new AnswerAllService();
  const c = claude(...a);
  s.fetchImpl = c.f;
  return { s, ...c };
}

describe("one answer", () => {
  it("a school fact keeps its own figures", async () => {
    const { s, checks } = service(["Bharat 15 August 1947 ko azad hua.\n===\nlaw: none\ndo: none"]);
    expect((await s.answer(P, "Bharat kab azad hua tha?", "hinglish", NOW))?.text).toBe("Bharat 15 August 1947 ko azad hua.");
    expect(checks).toHaveLength(0);
  });
  it("a school fact with 'I am here for registry work' after it", async () => {
    const { s } = service(["Bharat 1947 me azad hua. Registry ka koi kaam ho to batayein.\n===\nlaw: none\ndo: none"]);
    expect((await s.answer(P, "Bharat kab azad hua tha?", "hinglish", NOW))?.text).toContain("1947");
  });
  it("a distance or a number to call is not told from memory", async () => {
    const { s, asks, looks } = service(["Gwalior se Bhopal 350 km hai.\n===\nlaw: none\ndo: none", "Gaadi se jaana sabse aasan hai.\n===\nlaw: none\ndo: look\nfind: ग्वालियर भोपाल दूरी"], [], [found("Gwalior se Bhopal 423 km hai.", "Bhopal 423 km", "https://gwalior.nic.in/how-to-reach/")]);
    expect((await s.answer(P, "gwalior se bhopal kitna dur hai", "hinglish", NOW))?.text).toContain("423 km");
    expect(asks[1].messages.at(-1).content).toContain('350. Name the right line in "law:", or leave the figure out, or use "do: look"');
    expect(looks).toHaveLength(1);
    for (const t of ["139 par call karein", "हेल्पलाइन नंबर 1800 है", "Everest 8848 metre hai", "abadi 7.8 crore hai", "5% log", "₹500 lagenge"]) expect(strayFigures(t, [], true), t).not.toEqual([]);
    for (const t of ["MP me 55 zile hain", "saal me 365 din hote hain", "1956 me bana", "1 November 1956"]) expect(strayFigures(t, [], true), t).toEqual([]);
    expect(strayFigures("55 zile", [])).toEqual(["55"]);
  });
  it("a figure about property without a line is not let go as small talk", async () => {
    const { s } = service(["Namantaran ki fees 700 rupaye hai.\n===\nlaw: none\ndo: none"]);
    expect(await s.answer(P, "namantaran ki fees kitni hai", "hinglish", NOW)).toMatchObject({ text: "", act: "ask", missed: true });
  });

  it("the second reader sees question, answer and lines; what he finds is put right", async () => {
    const { s, asks, checks } = service(
      ["Haan, beti ka hissa hai, lekin shaadi ke baad nahi.\n===\nlaw: DAUGHTER\ndo: none", "Haan, shaadi ke baad bhi beti ka barabar hissa hai.\n===\nlaw: DAUGHTER\ndo: none"],
      ["FIX: a married daughter has the same share."],
    );
    expect((await s.answer(P, "beti ka hissa hota hai kya", "hinglish", NOW))?.text).toContain("shaadi ke baad bhi");
    expect(checks).toHaveLength(1);
    expect(checks[0].messages[0].content).toMatch(/QUESTION\nbeti ka hissa hota hai kya[\s\S]*ANSWER\nHaan, beti[\s\S]*LINES\nDAUGHTER \| /);
    expect(asks[1].messages.at(-1).content).toContain("a married daughter has the same share");
  });
  it("only a clear FIX counts", () => {
    expect(readCheck("OK")).toBeNull();
    expect(readCheck(null)).toBeNull();
    expect(readCheck("The answer is fine.")).toBeNull();
    expect(readCheck("FIX")).toBeNull();
    expect(readCheck("**FIX:** wrong State")).toBe("wrong State");
  });
  it("the API is busy: asked once more after a moment; still busy: the usual flow goes on", async () => {
    const { s, f } = service(["हाँ, बराबर हिस्सा है।\n===\nlaw: DAUGHTER\ndo: none"]);
    s.wait = vi.fn(async () => undefined);
    let n = 0;
    s.fetchImpl = (async (u: any, i: any) => (n++ === 0 ? new Response("", { status: 529, headers: { "retry-after": "2" } }) : f(u, i))) as any;
    expect((await s.answer(P, "बेटी का हिस्सा होता है?", "hi", NOW))?.text).toContain("बराबर हिस्सा");
    expect(s.wait).toHaveBeenCalledWith(2000);
    s.fetchImpl = (async () => new Response("", { status: 429 })) as any;
    expect(await s.answer(P, "बेटी का हिस्सा होता है?", "hi", NOW)).toBeNull();
  });
  it("the second reader not reached: the answer goes", async () => {
    const { s, f } = service(["हाँ, बराबर हिस्सा है।\n===\nlaw: DAUGHTER\ndo: none"]);
    s.fetchImpl = (async (u: any, i: any) => {
      if (JSON.parse(i.body).system === CHECK_SYSTEM) throw new Error("timeout");
      return f(u, i);
    }) as any;
    expect((await s.answer(P, "बेटी का हिस्सा होता है?", "hi", NOW))?.act).toBe("none");
  });
});

describe("what the book does not hold: government websites", () => {
  it("asked on official sites in Gwalior's words; the answer with its page under it", async () => {
    const onLook = vi.fn(async () => undefined);
    const { s, looks } = service([LOOK], [], [found("Khasre ki nakal online ₹30 mein milti hai.", "खसरा प्रतिलिपि शुल्क 30 रुपये प्रति पृष्ठ")]);
    const a = await s.answer(P, "khasre ki nakal ki fees kitni hai", "hinglish", NOW, { onLook });
    expect(a).toEqual({ text: `Khasre ki nakal online ₹30 mein milti hai.\n\n🔎 Yahan dekhein: ${LINK}`, act: "none" });
    expect(onLook).toHaveBeenCalledOnce();
    expect(looks[0].tools[0]).toMatchObject({ type: "web_search_20250305", name: "web_search", max_uses: 3, allowed_domains: LOOK_SITES });
    expect(looks[0].messages[0].content).toContain("Words to search: मध्यप्रदेश खसरा नकल शुल्क");
    expect(lookUpState()).toBe("ok");
  });
  it("the next one who asks the same gets it without a new search, for six hours; a bare question is not kept", async () => {
    const same = [found("₹30 hai.", "शुल्क 30 रुपये"), found("₹40 hai.", "शुल्क 40 रुपये")];
    const { s, looks } = service([LOOK, LOOK.replace("मध्यप्रदेश खसरा नकल शुल्क", "खसरा नकल शुल्क, मध्यप्रदेश"), LOOK], [], same);
    const first = await s.answer(P, "khasre ki nakal ki fees kitni hai", "hinglish", NOW);
    expect(await s.answer("919000001112", "khasra nakal ka kitna lagta hai", "hinglish", NOW + 60_000)).toEqual(first);
    expect(looks).toHaveLength(1);
    expect((await s.answer("919000001113", "khasre ki nakal ki fees", "hinglish", NOW + 7 * 3600_000))?.text).toContain("₹40");
    expect(looks).toHaveLength(2);

    const bare = service(["\n===\nlaw: none\ndo: look", "\n===\nlaw: none\ndo: look"], [], [found("₹30 hai.", "शुल्क 30 रुपये"), found("₹700 hai.", "शुल्क 700 रुपये")]);
    await bare.s.answer(P, "aur uski fees?", "hinglish", NOW);
    expect((await bare.s.answer("919000001112", "aur uski fees?", "hinglish", NOW))?.text).toContain("₹700");
  });
  it("a figure that stands in no passage: written again, then given up", async () => {
    const wrong = found("Fees ₹50 hai.", "खसरा प्रतिलिपि शुल्क 30 रुपये");
    const again = { stop_reason: "end_turn", content: [{ type: "text", text: "Fees ₹30 hai.", citations: [{ type: "web_search_result_location", url: LINK, title: "t", cited_text: "शुल्क 30 रुपये" }] }] };
    const ok = service([LOOK], [], [wrong, again]);
    expect((await ok.s.answer(P, "khasre ki fees?", "hinglish", NOW))?.text).toContain("Fees ₹30 hai.");
    expect(ok.looks[1].messages.at(-1).content).toContain("50");
    expect(ok.looks[1].messages[1].role).toBe("assistant");
    const no = service([LOOK], [], [wrong, { stop_reason: "end_turn", content: [{ type: "text", text: "Fees ₹50 hai.", citations: [{ type: "web_search_result_location", url: LINK, cited_text: "x" }] }] }]);
    expect(await no.s.answer(P, "khasre ki fees?", "hinglish", NOW)).toEqual({ text: "Patwari ya tehsil mein poochhiye.", act: "ask", missed: true });
  });
  it("nothing found, no source, an error: what was sure without a figure, and the office", async () => {
    for (const r of [
      { stop_reason: "end_turn", content: [{ type: "server_tool_use", id: "s", name: "web_search" }, { type: "web_search_tool_result", content: [] }, { type: "text", text: "NOTHING" }] },
      { stop_reason: "end_turn", content: [{ type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "unavailable" } }, { type: "text", text: "Fees ₹30 hai." }] },
      { stop_reason: "end_turn", content: [{ type: "text", text: "Mujhe pata hai: ₹30." }] },
      529,
    ])
      expect(await service([LOOK], [], [r]).s.answer(P, "khasre ki fees?", "hinglish", NOW)).toMatchObject({ act: "ask", missed: true });
  });
  it("a site that does not let Claude read it: asked again without it, and from then on", async () => {
    const no = refused("The following domains are not accessible to our user agent: ['aajtak.in', 'livelaw.in']. Read more at https://support.claude.com/x.");
    const { s, looks } = service([LOOK, LOOK.replace("खसरा", "नक्शा")], [], [no, found("₹30 hai.", "30 रुपये"), found("₹40 hai.", "40 रुपये")]);
    expect((await s.answer(P, "khasre ki fees?", "hinglish", NOW))?.text).toContain("₹30 hai.");
    const left = LOOK_SITES.filter((x) => x !== "aajtak.in" && x !== "livelaw.in");
    expect(looks.map((l) => l.tools[0].allowed_domains)).toEqual([LOOK_SITES, left]);
    expect(looks[1].messages).toHaveLength(1);
    await s.answer(P, "nakshe ki fees?", "hinglish", NOW);
    expect(looks[2].tools[0].allowed_domains).toEqual(left);
    expect(lookUpState()).toBe("ok");
  });
  it("refused without a word why: the government's sites, by name, without the place; then rest for half an hour", async () => {
    const { s, looks } = service([LOOK], [], [400, 400, 400, 400]);
    expect(await s.answer(P, "khasre ki fees?", "hinglish", NOW)).toMatchObject({ act: "ask", missed: true });
    expect(looks.map((l) => l.tools[0].allowed_domains)).toEqual([LOOK_SITES, OFFICIAL_SITES, LOOK_SITES_NAMED, LOOK_SITES_NAMED]);
    expect(looks.map((l) => !!l.tools[0].user_location)).toEqual([true, true, true, false]);
    expect(lookUpState()).toBe("refused (400, other)");
    await s.answer(P, "khasre ki fees kya hai?", "hinglish", NOW + 60_000);
    expect(looks).toHaveLength(4);
    await s.answer(P, "khasre ki fees kya hai?", "hinglish", NOW + 31 * 60_000);
    expect(looks[4].tools[0]).toMatchObject(lookTool(LOOK_FIRST));
  });
  it("search not switched on for the account: not asked again and again, and the health page says why", async () => {
    const { s, looks } = service([LOOK], [], [refused("Web search is not enabled for this organization.")]);
    expect(await s.answer(P, "khasre ki fees?", "hinglish", NOW)).toMatchObject({ act: "ask", missed: true });
    expect(looks).toHaveLength(1);
    expect(lookUpState()).toBe("refused (400, not enabled)");
  });
  it("what the API says no to is what changes; every way comes to an end", () => {
    expect(lookOtherwise(LOOK_FIRST, "tools.0.web_search_20250305.user_location.country: unsupported")).toEqual({ ...LOOK_FIRST, place: false });
    expect(lookOtherwise(LOOK_FIRST, 'does not support programmatic tool calling: set "allowed_callers": ["direct"]')).toEqual({ ...LOOK_FIRST, direct: true });
    expect(lookTool({ ...LOOK_FIRST, place: false, direct: true })).toEqual({ type: "web_search_20250305", name: "web_search", max_uses: 3, allowed_domains: LOOK_SITES, allowed_callers: ["direct"] });
    expect(lookOtherwise(LOOK_FIRST, "Your credit balance is too low to access the Claude API.")).toBeNull();
    // "mp.gov.in" is not "gov.in"
    expect(lookOtherwise({ sites: LOOK_SITES_NAMED, place: true }, "not accessible: ['mp.gov.in']")?.sites).toEqual(LOOK_SITES_NAMED.filter((x) => x !== "mp.gov.in"));
    for (const why of ["", "invalid domain", "gov.in, nic.in", "country", "allowed_callers", "x"]) {
      let w: LookWith | null = LOOK_FIRST;
      let n = 0;
      while (w && n < 20) (w = lookOtherwise(w, why)), n++;
      expect(n, why).toBeLessThan(7);
    }
  });
  it("no newspaper on the list that the API is known to refuse (tried on 26-12-2026)", () => {
    for (const site of ["patrika.com", "naidunia.com", "bhaskar.com", "amarujala.com", "jagran.com"]) expect([...LOOK_SITES, ...LOOK_SITES_NAMED]).not.toContain(site);
  });
  it("a long search that pauses is taken up where it stopped", async () => {
    const whole = found("₹30 hai.", "30 रुपये").content;
    const { s, looks } = service([LOOK], [], [{ stop_reason: "pause_turn", content: whole.slice(0, 2) }, { stop_reason: "end_turn", content: whole.slice(2) }]);
    expect((await s.answer(P, "khasre ki fees?", "hinglish", NOW))?.text).toContain("₹30 hai.");
    expect(looks[1].messages).toHaveLength(2);
    expect(looks[1].messages[1]).toEqual({ role: "assistant", content: whole.slice(0, 2) });
  });
  it("switched off, or the day's number used up: not asked", async () => {
    vi.stubEnv("WA_LOOK_UP", "off");
    const off = service([LOOK]);
    expect((await off.s.answer(P, "khasre ki fees?", "hinglish", NOW))?.act).toBe("ask");
    expect(off.looks).toHaveLength(0);
    vi.stubEnv("WA_LOOK_UP", "");
    vi.stubEnv("WA_LOOK_PER_DAY", "1");
    const one = service([LOOK]);
    await one.s.answer(P, "khasre ki fees?", "hinglish", NOW);
    await one.s.answer(P, "naksha ki fees?", "hinglish", NOW);
    expect(one.looks).toHaveLength(1);
    await one.s.answer(P, "naksha ki fees?", "hinglish", NOW + 86_400_000);
    expect(one.looks).toHaveLength(2);
  });
  it("the whole day's answers have an end", async () => {
    vi.stubEnv("WA_ANSWER_PER_DAY", "2");
    const { s } = service(["Theek hoon.\n===\nlaw: none\ndo: none"]);
    expect(await s.answer(P, "kaise ho aap", "hinglish", NOW)).not.toBeNull();
    expect(await s.answer(OWNER, "kaise ho aap", "hinglish", NOW)).not.toBeNull();
    expect(await s.answer(P, "kaise ho aap", "hinglish", NOW)).toBeNull();
    expect(await s.answer(P, "kaise ho aap", "hinglish", NOW + 86_400_000)).not.toBeNull();
  });
  it("official pages first, a long address only as its site", () => {
    expect(isOfficial("https://www.mpigr.gov.in/x")).toBe(true);
    expect(isOfficial("https://gov.in.example.com/x")).toBe(false);
    const long = `https://www.patrika.com/${"a".repeat(200)}`;
    expect(lookTail([{ url: long, title: "" }], "hi")).toBe("\n\n🔎 यहाँ देखें: https://patrika.com");
    const c = (url: string) => ({ type: "web_search_result_location", url, title: "", cited_text: "" });
    const got = readLook([{ type: "web_search_tool_result", content: [] }, { type: "text", text: "Haan.", citations: [c("https://www.patrika.com/a"), c("https://mp.gov.in/b")] }], "q", NOW);
    expect(got?.sources.map((x) => x.url)).toEqual(["https://mp.gov.in/b", "https://www.patrika.com/a"]);
  });
  it("a date from the page may be named: 'according to Patrika, 4 August 2026'", () => {
    const r = readLook(found("पत्रिका (4 अगस्त 2026) के अनुसार अभी नहीं।", "नामांतरण स्वतः नहीं होता").content, "q", NOW);
    expect(r?.stray).toEqual([]);
  });
});

/** The whole bot, with the real owner's assistant; `texts()` = what WhatsApp was sent. */
function bot(book: string[], check: string[] = [], look: any[] = [], reviewing = false) {
  const posts: any[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    if (b.type) posts.push(b);
    return new Response(JSON.stringify({ messages: [{ id: "w" }] }), { status: 200 });
  }));
  const contacts = new Map<string, any>();
  const learned: any[] = [];
  const asked: any[] = [];
  const prisma: any = {
    waInboundMessage: { create: async () => ({}) },
    waContact: {
      findUnique: async ({ where }: any) => contacts.get(where.phone) ?? null,
      upsert: async ({ where, create, update }: any) => {
        const c = contacts.get(where.phone);
        contacts.set(where.phone, c ? { ...c, ...update } : { gibberishStreak: 0, ...create });
      },
      update: async ({ where, data }: any) => contacts.set(where.phone, { ...(contacts.get(where.phone) ?? {}), ...data }),
      updateMany: async ({ where, data }: any) => {
        if (contacts.has(where.phone)) contacts.set(where.phone, { ...contacts.get(where.phone), ...data });
        return { count: 1 };
      },
    },
    waQuestion: {
      count: async () => 0,
      findFirst: async () => asked.at(-1) ?? null,
      create: async ({ data }: any) => (asked.push(data), { number: data.number }),
    },
    waLearnedAnswer: { findMany: async () => learned, update: async () => ({}), create: async ({ data }: any) => (learned.push({ id: `l${learned.length}`, ...data }), {}) },
    draftIntake: { findMany: async () => [], findFirst: async () => null },
    waOfficeFeeConfig: { findUnique: async () => null },
  };
  const outbox = { alertOwners: vi.fn(async (_t: string) => 1), post: async () => ({ ok: false }), touchContact: async () => undefined, inWindow: async () => true };
  const questions = new CustomerQuestionsService(prisma, outbox as any);
  const all = new AnswerAllService();
  const c = claude(book, check, look);
  all.fetchImpl = c.f;
  const tongues = new TongueService();
  tongues.say = vi.fn(async (_t: any, x: string[]) => x);
  const attendance = { settings: async () => DEFAULT_ATTENDANCE_SETTINGS, holidays: async () => [], todayReport: async () => "हाज़िरी" };
  const front = new FrontDoorService(prisma, outbox as any, {} as any, { lookup: async () => null } as any, { create: async () => ({ number: 7 }) } as any, { reply: async () => null } as any, attendance as any, undefined, undefined, questions, undefined, all, tongues);
  const extractor = { extract: vi.fn(async (t: string) => ({ title: t.slice(0, 40), partyName: null, partyPhone: null, workType: "OTHER", place: null, dueAt: null, note: null })) };
  const owner = new OwnerAssistantService(prisma, { openTasks: async () => [] } as any, {} as any, extractor as any, outbox as any, attendance as any, undefined, questions);
  const intake = { hasActive: vi.fn(async () => false), handleText: vi.fn(async () => ["अगला सवाल"]) };
  const wa = new WhatsappService(prisma, intake as any, outbox as any, { handleReply: async () => (reviewing ? ["सुधार दर्ज"] : null), awaiting: async () => reviewing, flushPending: async () => undefined } as any, front, owner, { handle: async () => null, ownerText: async () => null, ownerButton: async () => null } as any, undefined, undefined, tongues);
  let n = 0;
  const say = async (body: string, from = P) => {
    const before = posts.length;
    await wa.handlePayload({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [{ id: `m${++n}`, from, type: "text", text: { body } }] } }] }] });
    return posts.slice(before).map((p) => p.text.body as string);
  };
  return { say, contacts, outbox, asked, learned, extractor, intake, ...c };
}

describe("a customer", () => {
  it("26-12-2026, 5:14 am: 'Apka naam kya hai ...??' and 'What is your name ?' are answered, nothing goes to the staff", async () => {
    const b = bot(["x"]);
    expect(await b.say("Apka naam kya hai ...??")).toEqual([whoIAm("hinglish")]);
    expect(await b.say("What is your name ?")).toEqual([whoIAm("en")]);
    expect(b.outbox.alertOwners).not.toHaveBeenCalled();
    expect(b.asks).toHaveLength(0);
  });
  it("anything else he asks: an answer here, not 'sent to the staff'", async () => {
    const b = bot(["Main badhiya hoon! Bataiye, kya kaam hai?\n===\nlaw: none\ndo: none", "Dilli.\n===\nlaw: none\ndo: none"]);
    expect(await b.say("aur kaise ho bhai kya chal raha hai")).toEqual(["Main badhiya hoon! Bataiye, kya kaam hai?"]);
    expect(await b.say("bharat ki rajdhani kya hai?")).toEqual(["Dilli."]);
    expect(b.asked).toHaveLength(0);
  });
  it("in the middle of the calculator's questions: answered, and they go on", async () => {
    const b = bot(["Haan, Sunday ko staff WhatsApp par milta hai.\n===\nlaw: none\ndo: none"]);
    await b.say("registry ka kharch batao");
    const open = b.contacts.get(P).state;
    expect(open.mode).toBe("guide");
    expect(await b.say("aap kaun ho")).toEqual([whoIAm("hinglish"), GO_ON]);
    expect(await b.say("aap log chhutti ke din bhi kaam karte ho kya?")).toEqual([expect.stringContaining("Sunday"), GO_ON]);
    expect(b.contacts.get(P).state).toEqual(open);
  });
  it("an answer to the calculator's question is no question of his", async () => {
    const b = bot(["x"]);
    await b.say("registry ka kharch batao");
    await b.say("Murar me hai kya kar sakte ho?");
    expect(b.asks).toHaveLength(0);
  });
  it("what is looked up: he is told at once, then the answer; not found: the office gets it", async () => {
    const ok = bot([LOOK], [], [found("₹30 mein milti hai.", "30 रुपये")]);
    expect(await ok.say("khasre ki certified nakal ki fees kitne rupaye hai")).toEqual([LOOKING, `₹30 mein milti hai.\n\n🔎 Yahan dekhein: ${LINK}`]);
    expect(ok.asked).toHaveLength(0);
    const no = bot([LOOK]);
    expect(await no.say("khasre ki certified nakal ki fees kitne rupaye hai")).toEqual([LOOKING, "Patwari ya tehsil mein poochhiye.", NOT_SURE]);
    expect(no.asked).toHaveLength(1);
  });
  it("'ye jawab galat hai': the office gets question and answer", async () => {
    const b = bot(["Dilli.\n===\nlaw: none\ndo: none"]);
    await b.say("bharat ki rajdhani kya hai?");
    expect(await b.say("ye galat hai")).toEqual([WRONG_NOTED]);
    expect(b.asked[0].text).toMatch(/गलत कहा[\s\S]*rajdhani[\s\S]*Dilli/);
  });
  it("'galat hai' with nothing before it is no complaint about an answer", async () => {
    const b = bot(["Kya galat hai? Bataiye.\n===\nlaw: none\ndo: none"]);
    expect(await b.say("ye galat hai")).toEqual(["Kya galat hai? Bataiye."]);
  });
  it("in the middle of a draft request: his question is answered, a name is still the draft's", async () => {
    const b = bot(["Haan, photo chalegi.\n===\nlaw: OCOME\ndo: none"]);
    b.intake.hasActive.mockResolvedValue(true);
    expect(await b.say("kya aadhaar ki photo chalegi?")).toEqual([expect.stringContaining("photo chalegi"), GO_ON]);
    expect(await b.say("tum kaun ho")).toEqual([whoIAm("hinglish"), GO_ON]);
    expect(await b.say("रमेश कुमार पुत्र श्री मोहन लाल")).toEqual(["अगला सवाल"]);
  });
});

describe("while his draft is being checked", () => {
  it("a question is answered; a correction with a question mark is still the correction", async () => {
    const b = bot(["Slot milte hi.\n===\nlaw: OSLOT\ndo: none"], [], [], true);
    expect(await b.say("registry kab tak ho jayegi?")).toEqual(["Slot milte hi.", GO_ON]);
    expect(await b.say("pita ka naam galat hai kya aap theek kar doge?")).toEqual(["सुधार दर्ज"]);
    expect(await b.say("क्या पता बदल सकते हैं?")).toEqual(["सुधार दर्ज"]);
  });
});

describe("the owner on his own number", () => {
  it("26-12-2026, 5:11 am: 'Okay thanks / Apka naam kya hai ...??' is answered, not taken for work", async () => {
    const b = bot(["x"]);
    expect(await b.say("Okay thanks\nApka naam kya hai ...??", OWNER)).toEqual([whoIAm("hinglish", true)]);
    expect(b.contacts.get(OWNER)?.state ?? null).toBeNull();
  });
  it("a law question, also one with 'dena hai' in it", async () => {
    const b = bot(["1% TDS, 50 लाख या ज़्यादा पर।\n===\nlaw: TDS\ndo: none", "Papa se beti ko, koi income tax nahi.\n===\nlaw: GIFTTAX\ndo: none"]);
    expect((await b.say("मकान की खरीद पर TDS कब कटता है?", OWNER))[0]).toContain("1% TDS");
    expect((await b.say("papa ko beti ko makan dena hai to income tax lagega kya?", OWNER))[0]).toContain("koi income tax nahi");
    expect(b.extractor.extract).not.toHaveBeenCalled();
    expect(b.asks[0].messages[0].content).toContain("The owner of NSK himself writes");
  });
  it("his work stays work, no request is made for it", async () => {
    const b = bot(["x"]);
    for (const t of ["रमेश शर्मा की रजिस्ट्री सोमवार तक", "कल रमेश की रजिस्ट्री का नामांतरण करना है", "क्या रमेश की रजिस्ट्री सोमवार तक बनानी है?", "रमेश को कागज़ भेज दो", "Suresh ko bolo 9812345678 par call kare"]) {
      b.contacts.delete(OWNER);
      expect((await b.say(t, OWNER)).at(-1), t).toContain("ठीक?");
    }
    expect(b.asks).toHaveLength(0);
  });
  it("a matter of the office's own files: asked as before; '2' does not ask the assistant again", async () => {
    const b = bot(["===\nlaw: none\ndo: staff"]);
    expect(await b.say("रमेश की फाइल किसके पास है?", OWNER)).toEqual([TASK_OR_QUESTION]);
    expect(await b.say("2", OWNER)).toEqual([QUESTION_HELP]);
    expect(b.asks).toHaveLength(1);
  });
  it("a task waiting for हाँ still waits after his question", async () => {
    const b = bot(["Dilli.\n===\nlaw: none\ndo: none"]);
    await b.say("रमेश शर्मा की रजिस्ट्री सोमवार तक", OWNER);
    expect(await b.say("bharat ki rajdhani kya hai?", OWNER)).toEqual(["Dilli.", OWNER_WAITING]);
    expect(b.contacts.get(OWNER).state.mode).toBe("task-confirm");
  });
  it("a trouble told without a question: answered, and he is told how to note it down", async () => {
    const b = bot(["Tahsildar ko aavedan dijiye.\n===\nlaw: GRABBED\ndo: none"]);
    const r = await b.say("padosi ne meri zameen par kabza kar liya", OWNER);
    expect(r).toEqual([expect.stringContaining("Tahsildar ko aavedan"), OWNER_NOT_NOTED]);
    expect(b.extractor.extract).not.toHaveBeenCalled();
  });
  it("a party and its work without a day: the assistant hands it back, it is a task", async () => {
    const b = bot(["===\nlaw: none\ndo: staff"]);
    expect((await b.say("रमेश शर्मा की रजिस्ट्री सिटी सेंटर", OWNER)).at(-1)).toContain("ठीक?");
    expect(b.asks).toHaveLength(1);
  });
  it("'काम: ...' makes anything a task", async () => {
    const b = bot(["x"]);
    expect((await b.say("काम: रमेश से पूछना है TDS कटा क्या?", OWNER)).at(-1)).toContain("ठीक?");
    expect(b.extractor.extract.mock.calls[0]![0]).toBe("रमेश से पूछना है TDS कटा क्या?");
    expect(b.asks).toHaveLength(0);
  });
  it("'kam stamp lagaya to kya hoga' is no question about attendance", async () => {
    const b = bot(["Kami aur penalty lagegi.\n===\nlaw: UNDER\ndo: none"]);
    expect((await b.say("kam stamp lagaya to kya hoga", OWNER))[0]).toContain("penalty");
    expect(await b.say("aaj haziri kisne nahi lagayi", OWNER)).toEqual(["हाज़िरी"]);
  });
  it("a cost: the calculator asks and answers on his number too; a task in between is a task", async () => {
    const b = bot(["x"]);
    const first = await b.say("makan ki registry ka kharcha kitna lagega", OWNER);
    expect(b.contacts.get(OWNER).state.mode).toBe("guide");
    expect(first[0]).not.toContain("ठीक?");
    const next = await b.say("Murar", OWNER);
    expect(next[0]).not.toBe(OWNER_HELP);
    expect(b.extractor.extract).not.toHaveBeenCalled();
    expect((await b.say("रमेश शर्मा की रजिस्ट्री सोमवार तक", OWNER)).at(-1)).toContain("ठीक?");
    expect(b.asks).toHaveLength(0);
  });
  it("'1' under an estimate does not start a customer's draft", async () => {
    const b = bot(["x"]);
    b.contacts.set(OWNER, { phone: OWNER, state: { mode: "done", at: Date.now(), doc: "will", note: "x" } });
    expect(await b.say("1", OWNER)).toEqual([OWNER_DRAFT_HELP]);
  });
  it("not found on the websites: said so, nobody is asked", async () => {
    const b = bot(["===\nlaw: none\ndo: look\nfind: x"]);
    expect(await b.say("naksha pass karane ki fees kitni hai?", OWNER)).toEqual([LOOKING, NOT_FOUND]);
    expect(b.asked).toHaveLength(0);
  });
  it("'मुंशी जी, ...' makes anything a question; a joke too", async () => {
    const b = bot(["Zaroor.\n===\nlaw: none\ndo: none"]);
    expect(await b.say("मुंशी जी, बेटे को मकान देना है", OWNER)).toEqual(["Zaroor."]);
    expect(b.asks[0].messages.at(-1).content).toMatch(/\nबेटे को मकान देना है$/);
    expect(await b.say("ek joke sunao", OWNER)).toEqual(["Zaroor."]);
    expect(await b.say("hello", OWNER)).toEqual([OWNER_HELP]);
  });
  it("'सही जवाब: ...' teaches the bot: the next customer gets his words", async () => {
    const b = bot(["Gwalior mein.\n===\nlaw: none\ndo: none"]);
    await b.say("aapka doosra office kahan par hai bataiye", OWNER);
    expect((await b.say("सही जवाब: दूसरा ऑफिस नहीं है, सिर्फ़ गोविंदपुरी में है।", OWNER))[0]).toContain("भूल जाओ 1");
    expect((await b.say("aapka doosra office kahan hai?"))[0]).toContain("सिर्फ़ गोविंदपुरी में है");
    expect(b.asks).toHaveLength(0); // the office's own address: the program says it, to him too
  });
  it("29-12-2026: 'Office address' gets the address, and his own words after it are kept, never noted as work", async () => {
    const b = bot(["x"]);
    const told = (await b.say("Office address", OWNER)).join("\n");
    expect(told).toContain("गोविंदपुरी");
    expect(told).toContain("समय:");
    expect(told).toContain("ड्यूक शोरूम के पीछे");
    expect((await b.say("address", OWNER)).join("\n")).toBe(told);
    expect(b.asks).toHaveLength(0);
    await b.say("Office address", OWNER);
    const kept = (await b.say("Iska sahi jawab hai\nG 11 12, Millennium Plaza, Duke showroom ke piche, Govindpuri, Gwalior, Madhya Pradesh.", OWNER))[0]!;
    expect(kept).toContain('"Office address"');
    expect(kept).toContain("G 11 12, Millennium Plaza");
    expect(kept).toContain("भूल जाओ 1");
    expect(b.extractor.extract).not.toHaveBeenCalled();
    expect((await b.say("office ka address kya hai"))[0]).toContain("G 11 12, Millennium Plaza");
  });
  it("his correction belongs to what he asked last, not to an older question, and never to a sum of the calculator", async () => {
    const b = bot(["Purana jawab.\n===\nlaw: none\ndo: none", "===\nlaw: none\ndo: staff"]);
    expect(await b.say("aapka doosra branch kahan par hai bataiye", OWNER)).toEqual(["Purana jawab."]);
    // nothing came back from the assistant: said so, and still the correction is for this one
    expect(await b.say("parking facility", OWNER)).toEqual([OWNER_UNCLEAR]);
    expect((await b.say("इसका सही जवाब है प्लाज़ा के नीचे पार्किंग है", OWNER))[0]).toContain('"parking facility"');
    await b.say("makan ki registry ka kharcha kitna lagega", OWNER);
    expect((await b.say("sahi jawab: 2 lakh", OWNER))[0]).toContain("कौन से सवाल का?");
    expect(b.extractor.extract).not.toHaveBeenCalled();
  });
  it("work about the office's address is still work; 'मदद' shows the whole help", async () => {
    const b = bot(["===\nlaw: none\ndo: staff"]);
    expect((await b.say("naya office address board par update karna hai", OWNER)).at(-1)).toContain("ठीक?");
    await b.say("रद्द", OWNER);
    expect(await b.say("मदद", OWNER)).toEqual([OWNER_HELP]);
    expect(await b.say("Hy", OWNER)).toEqual([OWNER_HELP]);
  });
  it("without the assistant everything is as before", async () => {
    vi.stubEnv("WA_ANSWER_ALL", "off");
    const b = bot(["x"]);
    expect(await b.say("Apka naam kya hai ...??", OWNER)).toEqual([TASK_OR_QUESTION]);
    expect(await b.say("2", OWNER)).toEqual([QUESTION_HELP]);
  });
});

/** 26-12-2026, 3:40 pm: three answers that were not good enough. */
const COURT = "न्यायालय के आदेश पर डिग्री के पालन में विक्रय पत्र का पंजीयन करने हेतु डीड का ड्राफ्ट है किसी के पास जिसमें न्यायालय की ओर से एक आर्बिट्रेटर नियुक्त होता है";
describe("what was asked is what is answered", () => {
  const COURT_SAID = "हाँ, ऐसा विक्रय पत्र बनता है। विक्रेता की जगह न्यायालय का नियुक्त अधिकारी हस्ताक्षर करता है।\n===\nlaw: DECREEDEED\ndo: none";
  it("a deed writers' question passed on by the owner is answered, not noted as work", async () => {
    const b = bot([COURT_SAID]);
    const r = await b.say(COURT, OWNER);
    expect(r).toHaveLength(1);
    expect(r[0]).toContain("न्यायालय का नियुक्त अधिकारी");
    expect(r[0]).toContain("आदेश 21 नियम 34");
    expect(b.extractor.extract).not.toHaveBeenCalled();
    expect(b.contacts.get(OWNER)?.state ?? null).toBeNull();
  });
  it("a customer who asks it gets the answer too, not the list of papers of a usual sale", async () => {
    const b = bot([COURT_SAID]);
    expect((await b.say(COURT)).join("\n")).toContain("न्यायालय का नियुक्त अधिकारी");
    expect(b.asks).toHaveLength(1);
  });
  it("words like it that name no party and no day are read by the assistant before they are noted", async () => {
    const b = bot(["Registry radd nahi hoti, civil court jaana hota hai.\n===\nlaw: CANCEL\ndo: none"]);
    const r = await b.say("purani registry nirast karna ho aur doosra paksh na maane", OWNER);
    expect(r).toEqual([expect.stringContaining("civil court"), OWNER_NOT_NOTED]);
    expect(b.contacts.get(OWNER)?.state ?? null).toBeNull();
  });
  it("work without party and day comes back from it and is noted; it is asked once only", async () => {
    const b = bot(["===\nlaw: none\ndo: staff"]);
    expect((await b.say("बैंक से सैंक्शन लेटर लाना", OWNER)).at(-1)).toContain("ठीक?");
    expect(b.asks).toHaveLength(1);
  });
  it("a party or a day in it: noted at once, without the assistant", async () => {
    const b = bot(["x"]);
    b.extractor.extract.mockResolvedValue({ title: "फोन", partyName: "रमेश", partyPhone: null, workType: "other", place: null, dueAt: null, note: null } as any);
    expect((await b.say("रमेश को फोन करना", OWNER)).at(-1)).toContain("ठीक?");
    expect(b.asks).toHaveLength(0);
  });
  it("'करने हेतु', 'banane ke liye' order nothing; 'करने हैं', 'banane hai' do", () => {
    const at = new Date(NOW);
    for (const t of [COURT, "ड्राफ्ट बनाने के लिए क्या लगता है", "deed register karne ke liye kaun aata hai"]) expect(hasTaskInstruction(t, at), t).toBe(false);
    for (const t of ["तीन ड्राफ्ट बनाने हैं", "do registry karne hain", "रमेश को फोन करना है", "stamp lana"]) expect(hasTaskInstruction(t, at), t).toBe(true);
  });
  it.each([COURT, "kisi ke pass trust deed ka format hai", "कोई भाई बता दे सोसाइटी की जमीन कैसे बिकती है", "koi bata sakta hai kya", "किसी को पता है नजूल का एनओसी कहाँ मिलता है", "इसकी जानकारी चाहिए", "anyone has a will format"])("asked around: %s", (t) => {
    expect(asksAround(t)).toBe(true);
    expect(isOwnersQuestion(t, new Date(NOW))).toBe(true);
  });
  it.each(["रमेश की फाइल किसके पास है", "किसी ने फोन किया था", "sabko bata do kal chhutti hai", "Suresh ko bolo"])("not asked around: %s", (t) => expect(asksAround(t)).toBe(false));
  it("'रेट' inside another word asks for no rate", () => {
    for (const t of [COURT, "मजिस्ट्रेट के सामने शपथ पत्र होता है", "इस डिक्री का प्रभाव क्या होता है"]) {
      expect(forCalculator(t), t).toBe(false);
      expect(forAssistant(t, parseMenuChoice(t, false)) || parseMenuChoice(t, false) === null, t).toBe(true);
    }
    expect(forCalculator("मुरार का सरकारी रेट क्या है")).toBe(true);
    expect(forCalculator("सिटी सेंटर में भाव क्या चल रहा है")).toBe(true);
  });
  it("how long a mutation takes stands first in its line, and the second reader sees it whichever line was named", () => {
    const ask = checkAsk("रजिस्ट्री के बाद नामांतरण कितने दिन में होता है?", "6 महीने के अंदर सूचना देनी होती है।", ["MUTATEHOW"]);
    expect(ask).toMatch(/LINES NEAR THEM[\s\S]*MUTATE \| How long mutation \(नामांतरण\) takes: .{0,60}decides within 30 days/);
    expect(nearLines(["TDS"])).toContain("TDSNRI");
    expect(nearLines(["SPECIFIC"])).toEqual(["DECREEDEED"]);
    expect(CHECK_SYSTEM).toContain("leaves out just that although a line holds it");
    expect(ANSWER_ALL_SYSTEM).toContain("that figure stands in the first line");
  });
  it("told only by when to apply: sent back, and the days come", async () => {
    const b = bot(["Mutation ki soochna 6 mahine ke andar deni hoti hai, der par ₹5,000 tak lag sakta hai.\n===\nlaw: MUTATE\ndo: none", "Koi aapatti na ho to 30 din mein, aapatti ho to 5 mahine mein.\n===\nlaw: MUTATE\ndo: none"], ["FIX: He asks how long it takes; line MUTATE has 30 days, 5 months with an objection."]);
    const r = await b.say("registry ke baad namantaran kitne din me hota hai?");
    expect(r[0]).toContain("30 din");
    expect(b.asks).toHaveLength(2);
    expect(b.asks[1].messages.at(-1).content).toContain("line MUTATE has 30 days");
  });
});

describe("the owner's question or his work", () => {
  const at = new Date(NOW);
  it.each([
    "bete ko makan dena ho to kharcha kitna?", "TDS kab katta hai", "zameen bete ke naam kaise karu", "kya sunday ko registry hoti hai", "mujhe samjhao EM kya hota hai", "नामांतरण में कितने दिन लगते हैं", "what is stamp duty", "kal registry office khula rahega kya",
    "40 करोड़ की डील पर TDS कितना?", "kya karoon kirayedar nahi ja raha",
  ])("question: %s", (t) => expect(isOwnersQuestion(t, at)).toBe(true));
  it.each([
    "रमेश शर्मा की रजिस्ट्री सोमवार तक", "क्या रमेश की रजिस्ट्री सोमवार तक बनानी है?", "सुरेश को फाइल भेजो", "draft bana do ramesh ka", "yaad dila dena kal bank jana hai", "9812345678 par call karna hai kya", "3 हो गया", "काम", "सुरेश के सारे काम रद्द करो",
    "हाज़िरी किसने नहीं लगाई", "kal ramesh ki registry karni hai",
  ])("work: %s", (t) => {
    expect(isOwnersWork(t, at)).toBe(true);
    expect(isOwnersQuestion(t, at)).toBe(false);
  });
});

describe("remembered answers", () => {
  it("another amount is another question", () => {
    const old = [{ keys: questionKeys("60 lakh ke makan par TDS kitna katega") }];
    expect(matchLearned("60 lakh ke makan par TDS kitna katega?", old)).not.toBeNull();
    expect(matchLearned("80 lakh ke makan par TDS kitna katega?", old)).toBeNull();
    expect(matchLearned("makan par TDS kitna katega lakh", old)).toBeNull();
  });
});

describe("this office's hours and address", () => {
  it.each(["aapka office kahan hai", "office kitne baje khulta hai", "sunday ko khula rehta hai kya", "रविवार को खुला रहता है क्या", "address bhejo", "location bhej do", "ऑफिस कितने बजे खुलता है", "aaj chutti hai kya", "NSK office location", "office kaha pr h"])("the program tells it: %s", (t) => expect(asksOffice(t)).toBe(true));
  it.each(["registry office sunday ko khulta hai kya", "bank kab khulega", "tehsil kahan hai", "case kab khulega", "plot ka address galat hai", "kal registry ho jayegi kya", "office aana padega kya", "aaj kya tareekh hai", "rto office kahan hai", "dukan ki registry kab hogi", "deed me address badalna hai"])("not that: %s", (t) => expect(asksOffice(t)).toBe(false));
  it("'सर्कल रेट क्या होता है': what it is, then of which place", async () => {
    const [t] = await bot(["x\n===\nlaw: none\ndo: none"]).say("सर्कल रेट क्या होता है");
    expect(t).toMatch(/^गाइडलाइन \(कलेक्टर दर\) सरकार की तय की हुई[\s\S]*संपत्ति कहाँ है\?/);
  });
  it("told without the assistant; what the office taught comes first", async () => {
    const b = bot(["x\n===\nlaw: none\ndo: none"]);
    expect((await b.say("sunday ko khula rehta hai kya"))[0]).toContain("नागरिक सेवा केंद्र");
    expect(b.asks).toHaveLength(0);
  });
});

describe("the language somebody types", () => {
  it.each([
    ["joke sunao", "hinglish"], ["aapko kisne banaya", "hinglish"], ["registry me khasra number galat likh gaya", "hinglish"], ["seller ne loan chhupaya tha", "hinglish"], ["me gwalior se", "hinglish"],
    ["is stamp duty lower for women", "en"], ["how much time does mutation take", "en"], ["can i sell my share without brother permission", "en"], ["I want to sell my house", "en"],
    ["Murar 1200 sqft", null], ["property tax", null], ["ok", null],
  ] as const)("%s → %s", (t, tongue) => expect(tongueOf(t)).toBe(tongue));
  it("an answer in the other script is written once more; the second one goes as it is", async () => {
    expect(wrongScript("Court case chal raha ho to property bik sakti hai.", "hi")).toBe(true);
    expect(wrongScript("SAMPADA 2.0 पर स्लॉट मिलने पर PAN और Aadhaar के साथ आइए।", "hi")).toBe(false);
    expect(wrongScript("समग्र आईडी samagra.gov.in पर देखें", "hi")).toBe(false);
    expect(wrongScript("जोक नहीं सुना पाऊँगा, मैं रजिस्ट्री के काम के लिए हूँ", "hinglish")).toBe(true);
    expect(wrongScript("Main theek hoon, shukriya! Bataiye kya kaam hai?", "hinglish")).toBe(false);
    expect(wrongScript("ஆம், பத்திரம் பதிவு செய்ய வேண்டும்.", "ta")).toBe(false);
    expect(wrongScript("Haan 🙏", "hi")).toBe(false);
    const latin = "Haan, beti ka hissa bete ke barabar hota hai.\n===\nlaw: DAUGHTER\ndo: none";
    const { s, asks, checks } = service([latin, "हाँ, बेटी का हिस्सा बेटे के बराबर होता है।\n===\nlaw: DAUGHTER\ndo: none"]);
    expect((await s.answer(P, "बेटी का हिस्सा होता है क्या", "hi", NOW))?.text).toContain("हाँ, बेटी का हिस्सा");
    expect(asks[1].messages.at(-1).content).toContain("It has to be in Hindi, in Devanagari. Write the whole reply again in the same form.");
    expect(checks).toHaveLength(0);
    expect((await service([latin]).s.answer(P, "बेटी का हिस्सा होता है क्या", "hi", NOW))?.text).toContain("Haan, beti");
  });
  it("English letters and nothing else known: answered in them, not in Devanagari", async () => {
    const b = bot(["SAMPADA ki website par milega.\n===\nlaw: none\ndo: none"]);
    await b.say("sampada portal");
    expect(b.asks[0].messages.at(-1).content).toContain("Customer writes in: Hinglish");
  });
});

describe("a rule's word in another question", () => {
  const mine = (t: string) => forAssistant(t, parseMenuChoice(t));
  it.each([
    "naksha pass karane ki fees kitni hai", "khasre ki certified nakal ki fees kitni hai", "seemankan ki fees", "diversion ka kharcha kitna hai", "vakil ki fees kitni hoti hai", "court fees kitni lagti hai batware ke case me", "bijli connection ka kharcha kitna hai",
    "makan banane ka kharcha kitna aata hai", "namantaran ki fees kitni hai", "namantaran me aapatti lag gayi hai", "mera plot kisi aur ke naam chadh gaya", "pm kisan ka paisa nahi aaya", "patwari paise maang raha hai", "ladli behna ka paisa kab aayega",
    "sone ka rate kya hai", "aaj petrol ka rate kya hai", "guideline kab badhegi", "गाइडलाइन कब बढ़ेगी", "nayi guideline kab se lagu hogi", "stamp duty kaun deta hai", "who pays stamp duty buyer or seller", "खर्चा कौन देगा", "market rate aur guideline rate me kya antar hai", "guideline se kam me registry ho sakti hai kya", "100 rupaye ke stamp par makan kharida hai", "50 rupaye ka stamp chahiye", "stamp paper kitne din tak valid rehta hai",
    "vasiyat kaise banate hai", "vasiyat ko badal sakte hai kya", "खसरे में गलत नाम चढ़ गया है कैसे ठीक होगा", "नक्शा पास कराने की फीस कितनी है", "stamp vendor licence ki fees kitni hai", "registry ki copy ka kitna paisa lagega",
  ])("the assistant's: %s", (t) => expect(mine(t)).toBe(true));
  it.each([
    "murar me 1000 sqft plot ka kharcha", "city center ka rate kya hai", "sudamapuri ka rate", "registry ka kharcha kitna lagega", "kitna kharcha aayega", "stamp duty kitni hai", "stamp duty kitne percent hai", "guideline kya hoti hai", "सर्कल रेट क्या होता है", "thatipur ka circle rate kya hai", "patni ko gift karne pe kitna duty dena padega", "दान पत्र का खर्च कितना लगेगा", "hak tyag ka kharcha",
    "em ka kharcha", "vasiyat ka kharcha", "15 lakh ka stamp kitna hoga", "33 लाख की रजिस्ट्री का खर्च", "mere plot ka sarkari rate batao", "rent agreement ka kharcha", "मुरार में 800 फुट का मकान, खर्च?", "plot ka kharcha", "namantaran karwana hai", "नामांतरण करवाना है",
    "draft bana doge kya sansodhan ka", "daan patra banwana hai", "registry me khasra number galat likh gaya", "वसीयत बनवानी है", "2", "mera kaam kab hoga", "hello",
  ])("the rule's: %s", (t) => expect(mine(t)).toBe(false));
  it("the owner's cost questions go to the calculator, other fees do not", () => {
    expect(forCalculator("murar 1000 sqft ka kharcha")).toBe(true);
    expect(forCalculator("40 lakh ki registry ka kharcha")).toBe(true);
    expect(forCalculator("vakil ki fees kitni hoti hai")).toBe(false);
    expect(forCalculator("aap kaun ho")).toBe(false);
  });
});
