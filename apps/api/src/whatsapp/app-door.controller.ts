import { Body, Controller, ForbiddenException, HttpCode, Post } from "@nestjs/common";
import { type Answered, AppDoorService } from "./app-door.service.js";

/**
 * Public (unguarded): the calculator app's server says that somebody in the app wants something of the office, with a
 * word for fetching who and what from it. Everything else is refused and nothing is said about why.
 */
@Controller("whatsapp/app-door")
export class AppDoorController {
  constructor(private readonly door: AppDoorService) {}

  @Post()
  @HttpCode(200)
  async take(@Body() body: unknown): Promise<Answered> {
    const got = await this.door.take(body);
    if (!got) throw new ForbiddenException();
    return got;
  }
}
