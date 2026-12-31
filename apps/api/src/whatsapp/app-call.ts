import { z } from "zod";
import { istDay } from "../attendance/attendance-rules.js";
import { type OfficeHours, inOfficeHours, istAt, nextOpening } from "./call-rules.js";
import { safeWords } from "./draft-talk.js";
import { MP_DISTRICTS } from "./guideline/district-list.js";
import { addDay } from "./registry-date.js";

/**
 * "मुझे कॉल कीजिए" in the calculator app: what its server hands over, when the office calls, and the words for the
 * office's list. Pure. Who else is told of a call: app-work.ts.
 */
const line = (max: number) => z.string().max(max).transform((v) => plainWords(v));
export const DISTRICT_HI: Record<string, string> = { gwalior: "ग्वालियर", ...Object.fromEntries(MP_DISTRICTS.map((d) => [d.key, d.hi])) };
export const district = z.string().refine((k) => Object.hasOwn(DISTRICT_HI, k), "unknown district");

export const APP_CALL = z.object({
  phone: z.string().regex(/^91[6-9]\d{9}$/),
  when: z.enum(["now", "evening", "morning"]),
  /** As he saw it on the screen: "1,000 वर्ग फुट प्लॉट", the place, the registry's cost. */
  what: line(160),
  place: line(160),
  cost: z.number().int().min(0).max(2_000_000_000).nullable(),
  role: z.enum(["self", "writer", "vendor", "lawyer", "dealer", "other"]),
  district,
});
export type AppCall = z.infer<typeof APP_CALL>;

/** Words from a stranger's phone that others will read: one line, no web address, no Aadhaar number. */
export function plainWords(text: string): string {
  return safeWords(text).replace(/(?:https?:\/\/|www\.)\S*/gi, "").replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim();
}

export const WHEN_HI: Record<AppCall["when"], string> = { now: "अभी", evening: "शाम", morning: "सुबह" };
/** Who he is, as he says in the app; the public needs no word. */
const ROLE_HI: Record<AppCall["role"], string> = { self: "", writer: "दस्तावेज़ लेखक", vendor: "स्टाम्प वेंडर", lawyer: "वकील", dealer: "प्रॉपर्टी डीलर", other: "" };
const EVENING = "17:00";
export const inr = (n: number): string => `₹${new Intl.NumberFormat("en-IN").format(n)}`;

/** The day that he means (India): "evening" after five o'clock is tomorrow's. */
export function wishDay(when: AppCall["when"], now: Date): string {
  const today = istDay(now);
  return when === "morning" || (when === "evening" && istAt(today, EVENING) <= now) ? addDay(today, 1) : today;
}

/** null = the office is open: at once. Otherwise the first moment that it is open at or after the wish. */
export function appCallAt(when: AppCall["when"], now: Date, h: OfficeHours, holidays: string[]): Date | null {
  if (when === "now") return inOfficeHours(now, h, holidays) ? null : nextOpening(now, h, holidays);
  return nextOpening(istAt(wishDay(when, now), when === "morning" ? h.startTime : EVENING), h, holidays);
}

/** One line for the owner's WhatsApp and the list. */
export function appCallPurpose(c: Pick<AppCall, "what" | "place" | "cost" | "role">, note = ""): string {
  const about = [c.what, c.place, c.cost ? `खर्चा ${inr(c.cost)}` : ""].filter(Boolean).join(", ");
  const who = ROLE_HI[c.role];
  return `ऐप से${who ? ` (${who})` : ""}: ${about || "बात करनी है"}${note ? `। ${note}` : ""}`;
}
