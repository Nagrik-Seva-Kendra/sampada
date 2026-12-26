import { Body, Controller, ForbiddenException, HttpCode, Post } from "@nestjs/common";
import { MunshiOrderService } from "./munshi-order.service.js";

/**
 * Public (unguarded): where the calculator app's server brings a draft that this server has just asked it for. Taken
 * only with the one-time word of that question; everything else is refused and nothing is said about why.
 */
@Controller("whatsapp/munshi-draft")
export class MunshiOrderController {
  constructor(private readonly orders: MunshiOrderService) {}

  @Post()
  @HttpCode(200)
  bring(@Body() body: unknown): { ok: true } {
    if (!this.orders.receive(body)) throw new ForbiddenException();
    return { ok: true };
  }
}
