import { Body, Controller, ForbiddenException, HttpCode, Post } from "@nestjs/common";
import { AppCallService } from "./app-call.service.js";

/**
 * Public (unguarded): the calculator app's server says that somebody asks to be called, with a word for fetching the
 * request from it. Everything else is refused and nothing is said about why.
 */
@Controller("whatsapp/app-call")
export class AppCallController {
  constructor(private readonly calls: AppCallService) {}

  @Post()
  @HttpCode(200)
  async take(@Body() body: unknown): Promise<{ ok: true; at: string | null }> {
    const got = await this.calls.take(body);
    if (!got) throw new ForbiddenException();
    return { ok: true, at: got.at };
  }
}
