import { Controller, ForbiddenException, Get, NotFoundException, Param, Query, UseGuards } from "@nestjs/common";
import { ClsService } from "nestjs-cls";
import { type WaChat, type WaChatList, WaChatListQuery, WaChatQuery } from "@sampada/shared";
import { JwtStaffGuard } from "../auth/jwt-staff.guard.js";
import { requireTenantContext } from "../tenant/current-tenant.js";
import { ChatLogService } from "./chat-log.service.js";
import { isManagerRole } from "./wa-requests.service.js";

/** The page "WhatsApp chats": who wrote to the bot and what was said. OWNER / ADMIN of the office whose number it is. */
@Controller("whatsapp/chats")
@UseGuards(JwtStaffGuard)
export class ChatsController {
  constructor(
    private readonly chats: ChatLogService,
    private readonly cls: ClsService,
  ) {}

  private bots(): boolean {
    const tenant = requireTenantContext(this.cls);
    if (!isManagerRole(tenant.role)) throw new ForbiddenException("केवल मालिक या एडमिन।");
    return this.chats.isBotsOffice(tenant.organizationId);
  }

  @Get()
  async list(@Query() query: unknown): Promise<WaChatList> {
    const q = WaChatListQuery.parse(query);
    if (!this.bots()) return { data: [], counts: { today: 0, week: 0, all: 0 }, more: false, days: this.chats.days() };
    return this.chats.people({ since: q.since, q: q.q, before: q.before ? new Date(q.before) : null });
  }

  @Get(":phone")
  async one(@Param("phone") phone: string, @Query() query: unknown): Promise<WaChat> {
    const q = WaChatQuery.parse(query);
    const chat = this.bots() && /^\d{7,15}$/.test(phone) ? await this.chats.chat(phone, q.before ? new Date(q.before) : null) : null;
    if (!chat) throw new NotFoundException("यह बातचीत नहीं मिली।");
    return chat;
  }
}
