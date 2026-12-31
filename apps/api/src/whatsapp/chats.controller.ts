import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Query, Res, StreamableFile, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { ClsService } from "nestjs-cls";
import { type WaChat, type WaChatLine, type WaChatList, WaChatListQuery, WaChatQuery, WaChatReplyInput } from "@sampada/shared";
import { JwtStaffGuard } from "../auth/jwt-staff.guard.js";
import { requireTenantContext } from "../tenant/current-tenant.js";
import { ChatLogService } from "./chat-log.service.js";
import { ChatReplyService } from "./chat-reply.service.js";
import { isManagerRole } from "./wa-requests.service.js";

/**
 * The page "WhatsApp chats": who wrote to the bot and what was said, and the office's own answer to him.
 * OWNER / ADMIN of the office whose number it is.
 */
@Controller("whatsapp/chats")
@UseGuards(JwtStaffGuard)
export class ChatsController {
  constructor(
    private readonly chats: ChatLogService,
    private readonly replies: ChatReplyService,
    private readonly cls: ClsService,
  ) {}

  private bots(): boolean {
    const tenant = requireTenantContext(this.cls);
    if (!isManagerRole(tenant.role)) throw new ForbiddenException("केवल मालिक या एडमिन।");
    return this.chats.isBotsOffice(tenant.organizationId);
  }

  /** The number in the address, if this office may see its chat. */
  private his(phone: string): string {
    if (!this.bots() || !/^\d{7,15}$/.test(phone)) throw new NotFoundException("यह बातचीत नहीं मिली।");
    return phone;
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
    const chat = await this.chats.chat(this.his(phone), q.before ? new Date(q.before) : null);
    if (!chat) throw new NotFoundException("यह बातचीत नहीं मिली।");
    if (chat.quietTill && !q.before) void this.replies.ticks(phone);
    return chat;
  }

  /** The office's answer, from the bot's number. */
  @Post(":phone/reply")
  async reply(@Param("phone") phone: string, @Body() body: unknown): Promise<WaChatLine> {
    const input = WaChatReplyInput.parse(body);
    return this.replies.reply(this.his(phone), requireTenantContext(this.cls).userId, input);
  }

  /** The bot may answer him again, before its time is over. */
  @Post(":phone/bot-on")
  @HttpCode(204)
  async botOn(@Param("phone") phone: string): Promise<void> {
    await this.replies.botOn(this.his(phone));
  }

  /** A photo, file or voice note he sent. The id stands behind the "?": it may hold a slash. */
  @Get(":phone/file")
  async file(@Param("phone") phone: string, @Query("id") id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const f = typeof id === "string" && id.length < 300 ? await this.replies.file(this.his(phone), id) : null;
    if (!f) throw new NotFoundException("यह फ़ाइल अब WhatsApp पर नहीं है।");
    res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    return new StreamableFile(f.buf, { type: f.mime, disposition: "attachment", length: f.buf.length });
  }
}
