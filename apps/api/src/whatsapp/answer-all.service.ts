import { Injectable, Logger } from "@nestjs/common";
import { type Act, ANSWER_ALL_SYSTEM, answerFromBook, CHECK_SYSTEM, type Said, type Tongue } from "./law-answer.js";
import { LOOK_FIRST, LOOK_SYSTEM, type Looked, lookAgain, lookAsk, lookOtherwise, lookTail, lookTool, readLook, refusal } from "./look-up.js";
import { keepAmounts } from "./tongue.js";
import { maskPhone } from "./webhook-diagnostics.js";

/** The words for the customer ("" = the program's own message is enough) and what to do next. */
export interface Answered {
  text: string;
  act: Act;
  /** Looked up and not found: the office has to answer. */
  missed?: boolean;
}

interface Turn {
  role: "user" | "assistant";
  text: string;
  at: number;
}

const MEMORY_MS = 2 * 60 * 60 * 1000;
const MEMORY_TURNS = 12;
const PER_HOUR = 40;
/** For everybody together, so that nobody can run up a bill: WA_ANSWER_PER_DAY, WA_LOOK_PER_DAY. */
const PER_DAY = 4000;
const LOOKS_PER_DAY = 300;
const LOOK_REST_MS = 30 * 60 * 1000;
/** What was found is told to the next one who asks the same, without a new search. */
const KEEP_FOUND_MS = 6 * 60 * 60 * 1000;
const findKey = (find: string, tongue: Tongue): string => `${tongue}:${[...new Set(find.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])].sort().join(" ")}`;
const limit = (v: string | undefined, usual: number) => (v?.trim() && Number.isFinite(Number(v)) ? Number(v) : usual);
const BUSY = new Set([429, 500, 502, 503, 529]);
const dayOf = (now: number) => Math.floor((now + 5.5 * 3600_000) / 86_400_000);

export interface HowAsked {
  /** The owner's own question. */
  owner?: boolean;
  /** Called once when the government websites are searched (it takes some seconds). */
  onLook?: () => Promise<void>;
}

export const ANSWER_MODEL = (env: NodeJS.ProcessEnv = process.env) => env.WA_ANSWER_MODEL || env.WA_AI_MODEL || "claude-haiku-5-5";

/** The look-up as the health page tells it: never used, working, or refused by the API (its HTTP status and why, in a word). */
let lookState = "not used yet";
export const lookUpState = (): string => lookState;

/**
 * One question → one answer from the law book (law-answer.ts), in the customer's language. What the book does not hold
 * is looked up on government websites (look-up.ts). An answer with a figure that is not in the line or passage it names
 * is written once more; if it still is not right, nothing of it goes out and the office is asked. Aadhaar, PAN, phone
 * numbers and e-mails never leave; amounts do (the sums need them). Logs: route and counts only.
 */
@Injectable()
export class AnswerAllService {
  private readonly log = new Logger("AnswerAll");
  private readonly memory = new Map<string, Turn[]>();
  private readonly calls = new Map<string, number[]>();
  private day = { n: 0, answers: 0, looks: 0 };
  /** Until when no look-up is tried after the API refused every way to ask; the way that it took last. */
  private lookRest = 0;
  private lookWith = LOOK_FIRST;
  private readonly found = new Map<string, { text: string; plain: string; at: number }>();
  /** Replaced in tests. */
  fetchImpl: typeof fetch = (...a) => fetch(...a);
  wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

  /** null = the assistant could not be reached: the usual flow goes on. */
  async answer(phone: string, text: string, tongue: Tongue, now = Date.now(), how: HowAsked = {}): Promise<Answered | null> {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key || !this.allowed(phone, now)) return null;
    const said = keepAmounts(text);
    try {
      const a = await answerFromBook(
        (m) => this.ask(key, m),
        this.recent(phone, now).map((t) => ({ role: t.role, content: t.text })),
        said,
        tongue,
        { owner: how.owner, now, check: (c) => this.second(key, c) },
      );
      if (!a) return null;
      if (a.act === "look") {
        const found = await this.look(key, said, a.find, tongue, now, how.onLook);
        this.log.log(`${maskPhone(phone)} act=look tries=${a.tries} found=${found ? "yes" : "no"}`);
        // Nothing found: what could be said without a figure, and the office is asked.
        const plain = found ? found.plain : a.plain;
        this.remember(phone, said, plain, now);
        return found ? { text: found.text, act: "none" } : { text: a.text, act: "ask", missed: true };
      }
      this.remember(phone, said, a.plain, now);
      this.log.log(`${maskPhone(phone)} act=${a.act} law=${a.law.join("+") || "-"} tries=${a.tries}`);
      return { text: a.text, act: a.act };
    } catch (e: any) {
      this.log.warn(`assistant not reached: ${e?.name ?? "error"}`);
      return null;
    }
  }

  private async ask(key: string, messages: Said[]): Promise<string | null> {
    const json = await this.post(key, {
      model: ANSWER_MODEL(),
      max_tokens: 3000,
      output_config: { effort: process.env.WA_ANSWER_EFFORT || "medium" },
      // The same long instructions every time: kept by the API for a few minutes, so they cost little.
      system: [{ type: "text", text: ANSWER_ALL_SYSTEM, cache_control: { type: "ephemeral" } }],
      messages,
    });
    return textOf(json);
  }

  /** The second reader: compares the answer with the lines it names. */
  private async second(key: string, content: string): Promise<string | null> {
    return textOf(await this.post(key, { model: ANSWER_MODEL(), max_tokens: 1200, output_config: { effort: "low" }, system: CHECK_SYSTEM, messages: [{ role: "user", content }] }, 12_000).catch(() => null));
  }

  /** The government websites; null = nothing (certain) found, switched off (WA_LOOK_UP=off) or refused. */
  private async look(key: string, question: string, find: string, tongue: Tongue, now: number, onLook?: () => Promise<void>): Promise<{ text: string; plain: string } | null> {
    if (/^(off|0|false|no)$/i.test(process.env.WA_LOOK_UP ?? "") || now < this.lookRest) return null;
    // The words to search stand for themselves; the bare question ("aur uski fees?") does not.
    const words = find !== question.slice(0, 160) ? findKey(find, tongue) : null;
    const kept = words ? this.found.get(words) : undefined;
    if (kept && now - kept.at < KEEP_FOUND_MS) return kept;
    this.newDay(now);
    if (this.day.looks >= limit(process.env.WA_LOOK_PER_DAY, LOOKS_PER_DAY)) return null;
    this.day.looks++;
    await onLook?.().catch(() => undefined);
    const messages: { role: "user" | "assistant"; content: unknown }[] = [{ role: "user", content: lookAsk(question, find, tongue, now) }];
    let before: any[] = []; // earlier tries of this look-up
    let current: any[] = []; // this reply, also when it came in pieces
    let refused: string | null = null; // the API's own words
    // Two answers at most; a long search may pause in between ("pause_turn") and is taken up where it stopped.
    for (let turn = 0, pauses = 0, refusals = 0; turn < 2; ) {
      const body = { model: process.env.WA_LOOK_MODEL || ANSWER_MODEL(), max_tokens: 4000, output_config: { effort: "medium" }, system: LOOK_SYSTEM, tools: [lookTool(this.lookWith)], messages };
      refused = null;
      const json = await this.post(key, body, 45_000, (status, why) => {
        refused = why;
        lookState = `refused (${status}, ${refusal(why)})`;
      }).catch(() => null);
      if (!json) {
        // Not reached, or refused only after it had answered: another list of sites would not help.
        if (refused === null || messages.length > 1) return null;
        const other = lookOtherwise(this.lookWith, refused);
        this.lookWith = other ?? LOOK_FIRST;
        if (other && ++refusals < 6) continue;
        this.lookRest = now + LOOK_REST_MS;
        return null;
      }
      lookState = "ok";
      const content: any[] = Array.isArray(json.content) ? json.content : [];
      current = [...current, ...content];
      messages.push({ role: "assistant", content });
      if (json.stop_reason === "pause_turn" && pauses++ < 2) continue;
      const got: Looked | null = readLook(current, question, now, before);
      if (!got) return null;
      if (!got.stray.length) {
        const it = { text: got.text + lookTail(got.sources, tongue), plain: got.text, at: now };
        if (words) this.found.set(words, it);
        if (this.found.size > 500) this.found.delete(this.found.keys().next().value as string);
        return it;
      }
      messages.push({ role: "user", content: lookAgain(got.stray) });
      before = [...before, ...current];
      current = [];
      turn++;
    }
    return null;
  }

  private async post(key: string, body: Record<string, unknown>, timeout = 30_000, onRefused?: (status: number, why: string) => void): Promise<any | null> {
    const send = () =>
      this.fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    let res = await send();
    // Busy or a passing fault: once more after a moment, so that the customer still gets his answer.
    if (BUSY.has(res.status)) {
      const after = Number(res.headers?.get?.("retry-after"));
      await this.wait(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 5000) : 1500);
      res = await send();
    }
    if (!res.ok) {
      const told: any = onRefused ? await res.json().catch(() => null) : null;
      const why = String(told?.error?.message ?? "");
      this.log.warn(`assistant failed: HTTP ${res.status}${body.tools ? ` (look-up) ${why.replace(/\d{6,}/g, "…").slice(0, 300)}` : ""}`);
      if (res.status === 400 || res.status === 403) onRefused?.(res.status, why);
      return null;
    }
    return res.json();
  }

  /** The last question of this number and what it was told (for "that is wrong"); null after two hours. */
  lastTalk(phone: string, now = Date.now()): { asked: string; answered: string; at: number } | null {
    const t = this.recent(phone, now);
    const a = t.at(-1);
    const q = t.at(-2);
    return a?.role === "assistant" && q?.role === "user" ? { asked: q.text.slice(0, 200), answered: a.text.slice(0, 260), at: q.at } : null;
  }

  private recent(phone: string, now: number): Turn[] {
    const fresh = (this.memory.get(phone) ?? []).filter((t) => now - t.at < MEMORY_MS).slice(-MEMORY_TURNS);
    while (fresh.length && fresh[0]!.role !== "user") fresh.shift();
    return fresh;
  }

  private remember(phone: string, said: string, answer: string, now: number) {
    if (!answer) return;
    this.memory.set(phone, [...this.recent(phone, now), { role: "user", text: said, at: now }, { role: "assistant", text: answer.slice(0, 1500), at: now }]);
    if (this.memory.size > 2000) this.memory.delete(this.memory.keys().next().value as string);
  }

  private newDay(now: number): void {
    if (this.day.n !== dayOf(now)) this.day = { n: dayOf(now), answers: 0, looks: 0 };
  }

  /** At most PER_HOUR questions per number per hour, and PER_DAY from everybody. */
  private allowed(phone: string, now: number): boolean {
    this.newDay(now);
    if (this.day.answers >= limit(process.env.WA_ANSWER_PER_DAY, PER_DAY)) {
      if (this.day.answers++ === limit(process.env.WA_ANSWER_PER_DAY, PER_DAY)) this.log.warn("the day's limit of answers is reached (WA_ANSWER_PER_DAY)");
      return false;
    }
    this.day.answers++;
    const recent = (this.calls.get(phone) ?? []).filter((t) => now - t < 60 * 60 * 1000);
    if (recent.length >= PER_HOUR) return false;
    recent.push(now);
    this.calls.set(phone, recent);
    return true;
  }
}

/** The words of a reply; null when it was refused or is empty. */
function textOf(json: any): string | null {
  if (!json || json.stop_reason === "refusal") return null;
  const out = (json.content ?? []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("");
  return out.trim() ? out : null;
}
