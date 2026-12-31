import { z } from "zod";
import { type OfficeHours, istAt, nextOpening, inOfficeHours } from "./call-rules.js";
import { istDay } from "../attendance/attendance-rules.js";
import { addDay } from "./registry-date.js";
import { safeWords } from "./draft-talk.js";

/**
 * "मुझे कॉल कीजिए" in the calculator app: what its server hands over, when the office calls, and the words for the
 * office's list. Pure.
 */
export const APP_CALL_WORD = z.object({ word: z.string().regex(/^[\w-]{24,64}$/) });

export const APP_CALL = z.object({
  phone: z.string().regex(/^91[6-9]\d{9}$/),
  name: z.string().max(100).nullish(),
  when: z.enum(["now", "evening", "morning"]),
  about: z.string().max(400),
  role: z.enum(["self", "writer", "vendor", "lawyer", "dealer", "other"]),
});
export type AppCall = z.infer<typeof APP_CALL>;

export const WHEN_HI: Record<AppCall["when"], string> = { now: "अभी", evening: "शाम", morning: "सुबह" };
/** Who he is, as he says in the app; the public needs no word. */
const ROLE_HI: Record<AppCall["role"], string> = { self: "", writer: "दस्तावेज़ लेखक", vendor: "स्टाम्प वेंडर", lawyer: "वकील", dealer: "प्रॉपर्टी डीलर", other: "" };
const EVENING = "17:00";

/** null = the office is open: at once. Otherwise the first moment that it is open at or after the wish. */
export function appCallAt(when: AppCall["when"], now: Date, h: OfficeHours, holidays: string[]): Date | null {
  if (when === "now") return inOfficeHours(now, h, holidays) ? null : nextOpening(now, h, holidays);
  const today = istDay(now);
  if (when === "morning") return nextOpening(istAt(addDay(today, 1), h.startTime), h, holidays);
  const evening = istAt(today, EVENING);
  return nextOpening(evening > now ? evening : istAt(addDay(today, 1), EVENING), h, holidays);
}

/** One line for the owner's WhatsApp and the list: no web addresses, no Aadhaar number. */
export function appCallPurpose(c: Pick<AppCall, "about" | "role">): string {
  const about = safeWords(c.about).replace(/(?:https?:\/\/|www\.)\S*/gi, "").replace(/\s+/g, " ").trim();
  const who = ROLE_HI[c.role];
  return `ऐप से${who ? ` (${who})` : ""}: ${about || "बात करनी है"}`;
}
