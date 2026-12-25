import { Injectable, Logger } from "@nestjs/common";
import { type Act, ANSWER_ALL_SYSTEM, askAgain, asked, fillSums, lawTail, lawText, parseAnswer, strayFigures, type Tongue } from "./law-answer.js";
import { keepAmounts } from "./tongue.js";
import { maskPhone } from "./webhook-diagnostics.js";

/** The words for the customer ("" = the program's own message is enough) and what to do next. */
export interface Answered {
  text: string;
  act: Act;
}

interface Turn {
  role: "user" | "assistant";
  text: string;
  at: number;
}

const MEMORY_MS = 2 * 60 * 60 * 1000;
const MEMORY_TURNS = 12;
const PER_HOUR = 40;

export const ANSWER_MODEL = (env: NodeJS.ProcessEnv = process.env) => env.WA_ANSWER_MODEL || env.WA_AI_MODEL || "claude-haiku-5-5";

/**
 * One question → one answer from the law book (law-answer.ts), in the customer's language. An answer with a figure
 * that is not in the line it names is written once more; if it still is not right, nothing of it goes out and the
 * office is asked. Aadhaar, PAN, phone numbers and e-mails never leave; amounts do (the sums need them).
 * Logs: route and counts only.
 */
@Injectable()
export class AnswerAllService {
  private readonly log = new Logger("AnswerAll");
  private readonly memory = new Map<string, Turn[]>();
  private readonly calls = new Map<string, number[]>();
  /** Replaced in tests. */
  fetchImpl: typeof fetch = (...a) => fetch(...a);

  /** null = the assistant could not be reached: the usual flow goes on. */
  async answer(phone: string, text: string, tongue: Tongue, now = Date.now()): Promise<Answered | null> {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key || !this.allowed(phone, now)) return null;
    const said = keepAmounts(text);
    const history = this.recent(phone, now);
    const messages = [...history.map((t) => ({ role: t.role, content: t.text })), { role: "user" as const, content: asked(said, tongue) }];
    const known = [...history.map((t) => t.text), said];

    try {
      for (let round = 0; round < 2; round++) {
        const raw = await this.ask(key, messages);
        if (raw === null) return null;
        const p = parseAnswer(raw);
        const sums = fillSums(p.text);
        const allowed = [...known, lawText(p.law)];
        // The figures a sum is made of must be real too; 100 turns a percentage.
        const stray = [...strayFigures(sums.inputs.map((x) => `${x} ;`).join(" "), [...allowed, "100"]), ...strayFigures(sums.text, [...allowed, sums.results.join(" ; ")])];
        if (!stray.length && !sums.bad) {
          if (!sums.text && p.act === "none") return null;
          this.remember(phone, said, sums.text, now);
          this.log.log(`${maskPhone(phone)} act=${p.act} law=${p.law.join("+") || "-"} tries=${round + 1}`);
          return { text: sums.text ? sums.text + lawTail(p.law, tongue) : "", act: p.act };
        }
        this.log.warn(`figures not in the book (${stray.length}${sums.bad ? ", bad sum" : ""}), try ${round + 1}`);
        messages.push({ role: "assistant", content: raw }, { role: "user", content: askAgain(stray, sums.bad) });
      }
      return { text: "", act: "ask" };
    } catch (e: any) {
      this.log.warn(`assistant not reached: ${e?.name ?? "error"}`);
      return null;
    }
  }

  private async ask(key: string, messages: { role: "user" | "assistant"; content: string }[]): Promise<string | null> {
    const res = await this.fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: ANSWER_MODEL(),
        max_tokens: 1200,
        output_config: { effort: "low" },
        // The same long instructions every time: kept by the API for a few minutes, so they cost little.
        system: [{ type: "text", text: ANSWER_ALL_SYSTEM, cache_control: { type: "ephemeral" } }],
        messages,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      this.log.warn(`assistant failed: HTTP ${res.status}`);
      return null;
    }
    const json: any = await res.json();
    if (json.stop_reason === "refusal") return null;
    const out = (json.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    return out.trim() ? out : null;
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

  /** At most PER_HOUR questions per number per hour. */
  private allowed(phone: string, now: number): boolean {
    const recent = (this.calls.get(phone) ?? []).filter((t) => now - t < 60 * 60 * 1000);
    if (recent.length >= PER_HOUR) return false;
    recent.push(now);
    this.calls.set(phone, recent);
    return true;
  }
}
