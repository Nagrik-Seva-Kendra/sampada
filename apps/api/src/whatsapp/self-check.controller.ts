import { Controller, Get, Header, Query } from "@nestjs/common";
import { SelfCheckService } from "./self-check.service.js";

/** Public (unguarded), but only with the key: see SelfCheckService. `?k=…&draft=rent&lang=hi&says=…` or `?k=…&ask=…`. */
@Controller("whatsapp/jaanch")
export class SelfCheckController {
  constructor(private readonly check: SelfCheckService) {}

  @Get()
  @Header("Content-Type", "text/plain; charset=utf-8")
  @Header("Cache-Control", "no-store")
  @Header("X-Robots-Tag", "noindex")
  async open(@Query("k") key?: string, @Query("draft") draft?: string, @Query("lang") lang?: string, @Query("says") says?: string, @Query("ask") ask?: string): Promise<string> {
    if (typeof ask === "string" && ask.trim()) return this.check.answer(key, ask);
    return this.check.draft(key, String(draft ?? ""), lang === "en" ? "en" : "hi", String(says ?? ""));
  }
}
