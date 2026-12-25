import { createHash } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import { ANSWER_MODEL } from "./answer-all.service.js";
import { type Tongue, tongueAsked, tongueOf } from "./law-answer.js";
import { asParts, HEAR_SYSTEM, isHindi, readParts, SAY_SYSTEM, saidSame, sayAsk } from "./tongue.js";

const KEEP_MS = 24 * 60 * 60 * 1000;
const hash = (s: string) => createHash("sha256").update(s).digest("base64url").slice(0, 22);

/**
 * Remembers the language each number writes, and gives the bot's fixed Hindi replies in it. A reply already turned
 * is kept, so the menu and the questions cost nothing the second time. Anything that fails the check (a figure or a
 * link changed, a wrong script) goes out in Hindi as before.
 */
@Injectable()
export class TongueService {
  private readonly log = new Logger("Tongue");
  private readonly by = new Map<string, { t: Tongue; at: number; asked: boolean }>();
  private readonly turned = new Map<string, string>();
  /** Replaced in tests. */
  fetchImpl: typeof fetch = (...a) => fetch(...a);

  /** The language of this number, after this message. One asked for in words ("english me batao") stays. */
  hear(phone: string, text: string, now = Date.now()): Tongue {
    const old = this.by.get(phone);
    const live = old && now - old.at < KEEP_MS ? old : null;
    const wanted = tongueAsked(text);
    if (wanted) this.set(phone, { t: wanted, at: now, asked: true });
    else {
      const t = live?.asked ? null : tongueOf(text);
      if (t) this.set(phone, { t, at: now, asked: false });
      else if (live) live.at = now;
    }
    return this.of(phone, now);
  }

  of(phone: string, now = Date.now()): Tongue {
    const v = this.by.get(phone);
    return v && now - v.at < KEEP_MS ? v.t : "hi";
  }

  private set(phone: string, v: { t: Tongue; at: number; asked: boolean }) {
    this.by.delete(phone);
    this.by.set(phone, v);
    if (this.by.size > 5000) this.by.delete(this.by.keys().next().value as string);
  }

  /** The texts in this language; one that could not be turned rightly stays in Hindi. */
  async say(tongue: Tongue, texts: string[]): Promise<string[]> {
    if (tongue === "hi" || !process.env.ANTHROPIC_API_KEY) return texts;
    const need = [...new Set(texts.filter((t) => isHindi(t) && !this.turned.has(`${tongue}:${hash(t)}`)))];
    if (need.length) {
      const got = await this.ask(SAY_SYSTEM, sayAsk(tongue, need), need.length);
      need.forEach((t, i) => {
        const said = got?.[i];
        if (said && saidSame(t, said, tongue)) {
          this.turned.set(`${tongue}:${hash(t)}`, said);
          if (this.turned.size > 4000) this.turned.delete(this.turned.keys().next().value as string);
        } else this.log.warn(`a reply stays in Hindi (${tongue})`);
      });
    }
    return texts.map((t) => this.turned.get(`${tongue}:${hash(t)}`) ?? t);
  }

  /** A message in a script the step-by-step questions cannot read, as Hindi; others are left as they are. */
  async read(tongue: Tongue, text: string): Promise<string> {
    if (["hi", "hinglish", "en", "mr"].includes(tongue) || !process.env.ANTHROPIC_API_KEY || !/[^\u0000-\u024F\u0900-\u097F\u2000-\u2BFF\uFE00-\uFE0F\u{1F000}-\u{1FAFF}]/u.test(text)) return text;
    const got = await this.ask(HEAR_SYSTEM, asParts([text]), 1);
    return got && isHindi(got[0]!) ? got[0]! : text;
  }

  private async ask(system: string, content: string, n: number): Promise<string[] | null> {
    try {
      const res = await this.fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: ANSWER_MODEL(), max_tokens: 2500, output_config: { effort: "low" }, system, messages: [{ role: "user", content }] }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        this.log.warn(`not turned: HTTP ${res.status}`);
        return null;
      }
      const json: any = await res.json();
      return readParts((json.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join(""), n);
    } catch (e: any) {
      this.log.warn(`not turned: ${e?.name ?? "error"}`);
      return null;
    }
  }
}
