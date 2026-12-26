import { Controller, Get, Header, Param } from "@nestjs/common";
import { PAGE_POLICY } from "./draft-pay.js";
import { DraftPayService } from "./draft-pay.service.js";

/**
 * Public (unguarded): the page a customer opens from the bot's message to pay for his draft. It shows the office's
 * own UPI ID and the price of that request -- no name, no number, no deed. It takes nothing and changes nothing.
 */
@Controller("pay")
export class DraftPayController {
  constructor(private readonly pay: DraftPayService) {}

  @Get(":ref")
  @Header("Content-Type", "text/html; charset=utf-8")
  @Header("Cache-Control", "no-store")
  @Header("X-Robots-Tag", "noindex")
  @Header("Content-Security-Policy", PAGE_POLICY)
  open(@Param("ref") ref: string): Promise<string> {
    return this.pay.page(ref);
  }
}
