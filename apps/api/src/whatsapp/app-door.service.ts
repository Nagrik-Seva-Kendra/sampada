import { Injectable, Logger } from "@nestjs/common";
import { z } from "zod";
import { APP_CALL } from "./app-call.js";
import { JOIN } from "./app-work.js";
import { AppWorkService } from "./app-work.service.js";
import { appServer } from "./munshi-order.service.js";

const WORD = z.object({ word: z.string().regex(/^[\w-]{24,64}$/) });
const id = z.string().regex(/^[\w-]{1,64}$/);
/** What the app's server hands over for a word: what somebody signed in to the app wants, and who he is. */
const ASKED = z.object({
  who: z.object({ id, phone: z.string().regex(/^91[6-9]\d{9}$/).nullable(), name: z.string().max(100).nullable() }),
  want: z.discriminatedUnion("ask", [
    z.object({ ask: z.literal("work") }),
    z.object({ ask: z.literal("call"), data: APP_CALL }),
    z.object({ ask: z.literal("join"), data: JOIN }),
    z.object({ ask: z.literal("take"), data: z.object({ lead: id }) }),
    z.object({ ask: z.literal("stars"), data: z.object({ man: id, n: z.number().int().min(0).max(5) }) }),
    z.object({ ask: z.literal("close"), data: z.object({ lead: id }) }),
    z.object({ ask: z.literal("forget") }),
    // The app's server itself, for the office's list of users.
    z.object({ ask: z.literal("everybody") }),
  ]),
});
export type Answered = { ok: true; value: unknown } | { ok: false; code: "bad" | "gone" | "own" | "phone" };

const WAIT_MS = 10_000;
/** Requests at one time: more than this is no app. */
const AT_ONCE = 40;

/**
 * What people do in the calculator app that belongs to the office: "call me", and the customers for the service
 * providers of a district. The two servers share no secret: the app's server tells this one only a word, and this one
 * fetches with it, from that server's own fixed address and once, who wants what. So everything that comes in here is
 * from somebody signed in to the app. Logs carry no names and no numbers of people.
 */
@Injectable()
export class AppDoorService {
  private readonly log = new Logger("AppDoor");
  private open = 0;

  constructor(private readonly work: AppWorkService) {}

  /** null = refused: no word that the app's server knows. */
  async take(body: unknown, now = new Date()): Promise<Answered | null> {
    const word = WORD.safeParse(body);
    if (!word.success || this.open >= AT_ONCE) return null;
    this.open++;
    try {
      const raw = await this.fetch(word.data.word);
      if (raw === null) return null;
      const got = ASKED.safeParse(raw);
      if (!got.success) {
        this.log.warn(`a request of the app does not fit (${got.error.issues.map((i) => i.path.join(".")).join(", ")})`);
        return { ok: false, code: "bad" };
      }
      return await this.answer(got.data, now);
    } finally {
      this.open--;
    }
  }

  private async answer({ who, want }: z.infer<typeof ASKED>, now: Date): Promise<Answered> {
    const said = (value: unknown): Answered => (value === null ? { ok: false, code: "gone" } : { ok: true, value });
    switch (want.ask) {
      case "work":
        return said(await this.work.work(who, now));
      case "call":
        return said(await this.work.call(who, want.data, now));
      case "join": {
        const w = await this.work.join(who, want.data, now);
        return typeof w === "string" ? { ok: false, code: w } : said(w);
      }
      case "take":
        return said(await this.work.take(who, want.data.lead, now));
      case "stars":
        return said(await this.work.stars(who, want.data.man, want.data.n, now));
      case "close":
        return said(await this.work.close(who, want.data.lead, now));
      case "everybody":
        return said(await this.work.everybody());
      case "forget":
        await this.work.forget(who);
        return said({});
    }
  }

  private async fetch(word: string): Promise<unknown | null> {
    try {
      const res = await fetch(`${appServer()}/api/app/door/${word}`, { signal: AbortSignal.timeout(WAIT_MS) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`http-${res.status}`);
      return await res.json();
    } catch (e: any) {
      this.log.warn(`a request of the app did not come (${e?.message ?? "error"})`);
      return null;
    }
  }
}
