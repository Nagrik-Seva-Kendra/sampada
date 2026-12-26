/**
 * What the law book does not hold, looked up on the government's own websites with the web search tool of the
 * Claude API (answer-all.service.ts calls it). Pure: the instructions, the sites, and the check that every figure
 * of the answer stands in a passage the search really returned; the links under it are written by the program.
 */
import { nowInIndia, plainDigits, strayFigures, tidy, type Tongue, TONGUE_NAME, withoutToday } from "./law-answer.js";

/** Government and court sites (gov.in and nic.in with all below them), the RBI, the State's press office, then newspapers. */
export const LOOK_SITES = [
  "gov.in", "nic.in", "rbi.org.in", "mpinfo.org", "npci.org.in",
  "patrika.com", "bhaskar.com", "naidunia.com", "amarujala.com", "jagran.com", "freepressjournal.in", "livelaw.in",
];
/** Tried when the API does not take "gov.in" and "nic.in" as they stand. */
export const LOOK_SITES_NAMED = [
  "mp.gov.in", "mpigr.gov.in", "mpbhulekh.gov.in", "mponline.gov.in", "mpedistrict.gov.in", "mpenagarpalika.gov.in", "samagra.gov.in", "incometax.gov.in", "incometaxindia.gov.in",
  "indiacode.nic.in", "gwalior.nic.in", "mphc.gov.in", "sci.gov.in", "uidai.gov.in", "pmkisan.gov.in", "pib.gov.in", "myscheme.gov.in", "india.gov.in", "nalsa.gov.in",
  ...LOOK_SITES.slice(2),
];
export const LOOK_SEARCHES = 3;

export const lookTool = (sites: string[]) => ({
  type: "web_search_20250305",
  name: "web_search",
  max_uses: LOOK_SEARCHES,
  allowed_domains: sites,
  user_location: { type: "approximate", city: "Gwalior", region: "Madhya Pradesh", country: "IN", timezone: "Asia/Kolkata" },
});

export const LOOK_SYSTEM = `You are Munshi ji (मुंशी जी), the WhatsApp assistant of Nagrik Seva Kendra (NSK), Gwalior, a property registration office. A customer asked something that the office's own book does not hold. Find it with the web search tool and answer from what you find.

SEARCH
- At most ${LOOK_SEARCHES} times, with short queries as an official page would say it: Hindi for matters of Madhya Pradesh, English for central law. Start with the words given.
- Government pages come first. A newspaper only when no government page has it.

ANSWER
- Only what the results say, for Madhya Pradesh or for all of India, and as it is today. Every figure, date, fee, time limit, helpline and name of an office-holder must stand in a passage you cite. The newest counts: look at the dates. Never fill a gap from memory.
- Announced, proposed or a draft is not in force yet: say so. From a newspaper: say "according to <paper>, <date>".
- A page about another State, an old law that has been replaced, or one that is only near his question is no answer. Then, or when nothing is found, write only the word NOTHING.
- 2 to 6 short lines, under 700 characters. First line = the answer itself. Steps or papers: one per line, starting with "• ".
- No word about searching, no links (the program puts them under it), no section numbers he does not need, no heading.
- Never ask for an Aadhaar or PAN number or an OTP. Never help to cheat an office or a person.
- Write in the language and script that is given with the message, in everyday words.`;

export const lookAsk = (question: string, find: string, tongue: Tongue, now: number): string =>
  `[Now in Gwalior: ${nowInIndia(now)}. Write in: ${TONGUE_NAME[tongue]}. Words to search: ${find}]\n${question}`;

export interface Source {
  url: string;
  title: string;
}
export interface Looked {
  text: string;
  sources: Source[];
  /** Figures that stand in no passage it cited. */
  stray: string[];
  /** Searches that ran. */
  searches: number;
}

/**
 * The words after the last search of this reply, with the passages they cite; null = nothing found, or an answer
 * without a source. `before` = what came earlier in the same look-up (a second try cites pages found by the first).
 */
export function readLook(content: any[], question: string, now: number, before: any[] = []): Looked | null {
  const blocks = Array.isArray(content) ? content : [];
  const all = [...before, ...blocks];
  if (!all.some((b) => b?.type === "web_search_tool_result")) return null;
  let last = -1;
  blocks.forEach((b, i) => {
    if (b?.type === "web_search_tool_result") last = i;
  });
  const said = blocks.slice(last + 1).filter((b) => b?.type === "text");
  const text = tidy(said.map((b) => String(b.text ?? "")).join("")).replace(/https?:\/\/\S+/g, "").trim();
  if (!text || /^\W*NOTHING\b/i.test(text) || /\bNOTHING\W*$/.test(text)) return null;
  const cites = said.flatMap((b) => (Array.isArray(b.citations) ? b.citations : [])).filter((c) => c?.type === "web_search_result_location" && /^https?:\/\//.test(String(c.url ?? "")));
  if (!cites.length) return null;
  const sources: Source[] = [];
  for (const c of cites) if (!sources.some((x) => x.url === c.url)) sources.push({ url: String(c.url), title: String(c.title ?? "") });
  // Titles and page dates of all results may be used too: "according to Patrika, 4 August 2026".
  const pages = all.filter((b) => b?.type === "web_search_tool_result" && Array.isArray(b.content)).flatMap((b) => b.content as any[]);
  const allowed = [question, ...cites.map((c) => `${c.cited_text ?? ""} ; ${c.title ?? ""}`), ...pages.map((r) => `${r?.title ?? ""} ; ${r?.page_age ?? ""}`)];
  const searches = all.filter((b) => b?.type === "server_tool_use" && b.name === "web_search").length;
  return { text, sources: officialFirst(sources), stray: strayFigures(withoutToday(text, now), allowed), searches };
}

const hostOf = (url: string): string => url.replace(/^https?:\/\/(?:www\.)?/i, "").split(/[/?#]/)[0]!.toLowerCase();
const OFFICIAL = /(?:^|\.)(?:gov\.in|nic\.in|rbi\.org\.in|mpinfo\.org)$/;
export const isOfficial = (url: string): boolean => OFFICIAL.test(hostOf(url));
const officialFirst = (s: Source[]): Source[] => [...s.filter((x) => isOfficial(x.url)), ...s.filter((x) => !isOfficial(x.url))];

const SEE: Partial<Record<Tongue, string>> = { hi: "यहाँ देखें", mr: "येथे पहा", hinglish: "Yahan dekhein" };
/** "🔎 यहाँ देखें: https://..." under the answer: at most two, a very long address only as its site. */
export function lookTail(sources: Source[], tongue: Tongue): string {
  const links = [...new Set(sources.map((s) => (s.url.length <= 140 && !/%[0-9A-F]{2}.*%[0-9A-F]{2}/i.test(s.url) ? s.url : `https://${hostOf(s.url)}`)))].slice(0, 2);
  return links.length ? `\n\n🔎 ${SEE[tongue] ?? "Source"}: ${links.join("\n")}` : "";
}

export const lookAgain = (stray: string[]): string =>
  `[Program] That reply was not sent: ${stray.map(plainDigits).join(", ")} stand${stray.length === 1 ? "s" : ""} in no passage you cited. Write the whole reply again in the same language: cite the passage each figure stands in, or leave the figure out. If the answer cannot stand without it, write only NOTHING.`;
