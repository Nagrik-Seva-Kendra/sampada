import { WaConnectionController } from "./wa-connection.controller.js";
import { DailySummaryService } from "./daily-summary.service.js";
import { CustomerQuestionsService } from "./customer-questions.service.js";
import { LeadNudgeService } from "./lead-nudge.service.js";
import { WeeklyReportService } from "./weekly-report.service.js";
import { WaConnectionService } from "./wa-connection.service.js";
import { Module } from "@nestjs/common";
import { AttendanceModule } from "../attendance/attendance.module.js";
import { ColonyModule } from "../colony/colony.module.js";
import { SelfCheckController } from "./self-check.controller.js";
import { SelfCheckService } from "./self-check.service.js";
import { StaffModeService } from "./staff-mode.service.js";
import { RegistryJobsService } from "./registry-jobs.service.js";
import { AppDoorController } from "./app-door.controller.js";
import { AppDoorService } from "./app-door.service.js";
import { AppWorkService } from "./app-work.service.js";
import { CallbackService } from "./callback.service.js";
import { FollowUpService } from "./followup.service.js";
import { ArchiveCopyService } from "./archive-copy.service.js";
import { SatisfactionService } from "./satisfaction.service.js";
import { CallsController } from "./calls.controller.js";
import { ChatsController } from "./chats.controller.js";
import { ChatReplyService } from "./chat-reply.service.js";
import { TasksModule } from "../tasks/tasks.module.js";
import { WaMessagingModule } from "./wa-messaging.module.js";
import { OwnerAssistantService } from "./owner-assistant.service.js";
import { TaskJobsService } from "./task-jobs.service.js";
import { DeedExtractorService } from "./deed-extractor.service.js";
import { DraftIntakeService } from "./draft-intake.service.js";
import { BotDraftService } from "./bot-draft.service.js";
import { DraftPayController } from "./draft-pay.controller.js";
import { DraftPayService } from "./draft-pay.service.js";
import { DraftReviewService } from "./draft-review.service.js";
import { MunshiOrderController } from "./munshi-order.controller.js";
import { MunshiOrderService } from "./munshi-order.service.js";
import { FrontDoorService } from "./front-door.service.js";
import { AiChatService } from "./ai-chat.service.js";
import { AnswerAllService } from "./answer-all.service.js";
import { TongueService } from "./tongue.service.js";
import { IntentClassifierService } from "./intent-classifier.service.js";
import { WaAdminController, WaAdminService } from "./wa-admin.controller.js";
import { GuidelineLookupService } from "./guideline-lookup.service.js";
import { IdCardExtractorService } from "./id-card-extractor.service.js";
import { IdPhotoRetentionService } from "./id-photo-retention.service.js";
import { WaRequestsController } from "./wa-requests.controller.js";
import { WaRequestsService } from "./wa-requests.service.js";
import { WaTemplatesController } from "./wa-templates.controller.js";
import { WaTemplatesService } from "./wa-templates.service.js";
import { WhatsappBootstrapService } from "./whatsapp-bootstrap.service.js";
import { WhatsappController } from "./whatsapp.controller.js";
import { WhatsappService } from "./whatsapp.service.js";

@Module({
  imports: [TasksModule, WaMessagingModule, AttendanceModule, ColonyModule],
  controllers: [WhatsappController, WaRequestsController, WaTemplatesController, WaAdminController, CallsController, ChatsController, WaConnectionController, DraftPayController, MunshiOrderController, AppDoorController, SelfCheckController],
  providers: [
    WhatsappService,
    WhatsappBootstrapService,
    WaConnectionService,
    WaRequestsService,
    DraftIntakeService,
    BotDraftService,
    DraftPayService,
    MunshiOrderService,
    AppDoorService,
    AppWorkService,
    SelfCheckService,
    DeedExtractorService,
    GuidelineLookupService,
    IdCardExtractorService,
    IdPhotoRetentionService,
    WaTemplatesService,
    DraftReviewService,
    FrontDoorService,
    AiChatService,
    ChatReplyService,
    AnswerAllService,
    TongueService,
    StaffModeService,
    RegistryJobsService,
    CallbackService,
    FollowUpService,
    ArchiveCopyService,
    SatisfactionService,
    IntentClassifierService,
    WaAdminService,
    OwnerAssistantService,
    TaskJobsService,
    CustomerQuestionsService,
    LeadNudgeService,
    WeeklyReportService,
    DailySummaryService,
  ],
})
export class WhatsappModule {}
