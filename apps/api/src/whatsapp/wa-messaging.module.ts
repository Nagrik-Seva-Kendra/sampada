import { Module } from "@nestjs/common";
import { ChatLogService } from "./chat-log.service.js";
import { WaOutboxService } from "./wa-outbox.service.js";

/** WhatsApp sending (WaOutboxService) for modules outside the bot (attendance, tasks); what is sent and heard is kept by ChatLogService. */
@Module({
  providers: [ChatLogService, WaOutboxService],
  exports: [ChatLogService, WaOutboxService],
})
export class WaMessagingModule {}
