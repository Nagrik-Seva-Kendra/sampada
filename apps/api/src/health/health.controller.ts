import { Controller, Get } from "@nestjs/common";
import { buildInfo } from "../common/build-info.js";
import { lookUpState } from "../whatsapp/answer-all.service.js";
import { answerMode } from "../whatsapp/law-answer.js";

@Controller("health")
export class HealthController {
  @Get()
  check() {
    // Whom the assistant answers (off / test numbers / everybody) and how the last look-up on the web went.
    return { status: "ok", service: "sampada-api", time: new Date().toISOString(), ...buildInfo(), answers: answerMode(), lookUp: lookUpState() };
  }
}
