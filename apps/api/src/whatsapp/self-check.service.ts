import { createHash, timingSafeEqual } from "node:crypto";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { RateWindow } from "../common/rate-window.js";
import { AnswerAllService } from "./answer-all.service.js";
import { BotDraftService } from "./bot-draft.service.js";
import { documentById, type DraftLang } from "./documents.js";
import { asksWho, tongueOf } from "./law-answer.js";

/** SHA-256 of the key: the key itself is with whoever maintains the bot, never in the code. */
const KEY = Buffer.from("57bd6277283dcec97db4f344aaa3fc85505d90ba455a6a37d56bb11176f37007", "hex");
const DAY = 24 * 3600_000;
const KEEP = 40;

/**
 * The live bot tried out by whoever maintains it: a draft for invented people, or an answer, written by the real model
 * with the bot's real instructions, and shown as plain text. No customer is touched: nothing is stored or sent, and no
 * request, name or number of anybody can be asked for. Only with the key, and a few times a day (each costs a little).
 */
@Injectable()
export class SelfCheckService {
  private readonly log = new Logger("SelfCheck");
  private readonly drafted = new Map<string, string>();
  private readonly drafts = new RateWindow(16, DAY);
  private readonly answers = new RateWindow(80, DAY);

  constructor(
    private readonly bot: BotDraftService,
    private readonly all: AnswerAllService,
  ) {}

  /** A wrong key: there is no such page. */
  private open(key: unknown): void {
    if (typeof key !== "string" || !timingSafeEqual(createHash("sha256").update(key).digest(), KEY)) throw new NotFoundException();
  }

  /** The first call begins it, a later one with the same words shows it: a draft takes some minutes. */
  draft(key: unknown, docId: string, lang: DraftLang, says: string): string {
    this.open(key);
    const kind = documentById(docId, "दस्तावेज़");
    if (!kind) return `no paper "${docId.slice(0, 40)}"`;
    const id = JSON.stringify([kind.id, lang, says]);
    const had = this.drafted.get(id);
    if (had) return had;
    if (!this.bot.enabled()) return "drafting is switched off";
    if (!this.drafts.take("all")) return "enough for today";
    const keep = (text: string) => {
      this.drafted.set(id, text);
      if (this.drafted.size > KEEP) this.drafted.delete(this.drafted.keys().next().value as string);
    };
    keep("being written: ask again in two minutes");
    const began = Date.now();
    void this.bot
      .sample(kind, lang, says.slice(0, 4000))
      .then((r) => {
        const a = r.answer;
        const head = `${kind.id} ${lang}: ${Math.round((Date.now() - began) / 1000)} s, in ${r.inTokens}, out ${r.outTokens}, stop ${r.stop}, example ${r.example ? "yes" : "no"}, stray ${r.stray.join(", ") || "none"}${r.leak ? ", HELD BACK: something of the example is in it" : ""}`;
        keep([head, a ? `=== DEED\n${a.deed || "(none)"}\n=== FILL\n${a.fill.join("\n")}\n=== NOTES\n${a.notes.join("\n")}\n=== CARDS\n${a.cards.join(" ")}` : "no deed in the answer"].join("\n"));
        this.log.log(`sample ${kind.id} ${lang}: ok`);
      })
      .catch((e) => {
        keep(`failed: ${e?.message ?? "error"}`);
        this.log.warn(`sample ${kind.id} ${lang}: ${e?.message ?? "error"}`);
      });
    return "begun: ask again in two minutes";
  }

  async answer(key: unknown, question: string): Promise<string> {
    this.open(key);
    const q = question.slice(0, 1000);
    if (asksWho(q)) return "(his own name: answered without the model)";
    if (!this.answers.take("all")) return "enough for today";
    const began = Date.now();
    // Every question for itself: nothing said before belongs to it.
    const tongue = tongueOf(q) ?? "hi";
    const a = await this.all.answer(`self-check-${createHash("sha256").update(`${q}${began}`).digest("hex").slice(0, 12)}`, q, tongue);
    return a ? `${tongue}, ${a.act}${a.missed ? ", not found" : ""}, ${Math.round((Date.now() - began) / 1000)} s\n\n${a.text}` : "the model could not be reached";
  }
}
