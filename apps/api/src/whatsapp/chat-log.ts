import { bareSpot, WA_TEMPLATES, type WaChatKind, type WaChatPerson, type WaChatSince } from "@sampada/shared";

/**
 * Pure parts of the page "WhatsApp chats": the words of a message as Meta sends it, those of a message as we send it,
 * and the owner's own question "आज किसने मैसेज किया" with its answer. Nothing here is masked yet (maskChat does it).
 */
export interface Words {
  kind: WaChatKind;
  text: string;
}
const s = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const lines = (...parts: string[]) => parts.filter(Boolean).join("\n");

/** A customer's message (one of `messages` in the webhook). A tapped option is the option's own words. */
export function heardIn(msg: any): Words {
  const type = String(msg?.type ?? "");
  switch (type) {
    case "text":
      return { kind: "text", text: s(msg.text?.body) };
    case "interactive": {
      const r = msg.interactive?.button_reply ?? msg.interactive?.list_reply;
      return { kind: "text", text: s(r?.description) || s(r?.title) };
    }
    case "button":
      return { kind: "text", text: s(msg.button?.text) };
    case "reaction":
      return { kind: "text", text: s(msg.reaction?.emoji) };
    case "image":
    case "document":
      return { kind: type, text: lines(s(msg[type]?.filename), s(msg[type]?.caption)) };
    case "audio":
      return { kind: "audio", text: "" };
    case "location": {
      const l = msg.location ?? {};
      return { kind: "location", text: lines(s(l.name), s(l.address)) || [l.latitude, l.longitude].filter((n) => Number.isFinite(Number(n)) && n != null).join(", ") };
    }
    default:
      return { kind: "other", text: "" };
  }
}

/** WhatsApp's id of what he sent besides words (photo, file, voice note, video, sticker), to look at it later. */
export function mediaIn(msg: any): string | null {
  return s(msg?.[String(msg?.type ?? "")]?.id) || null;
}

/** A message of ours (the body of a Cloud API call). null: nothing a customer reads. */
export function saidIn(message: any): Words | null {
  const type = String(message?.type ?? "");
  switch (type) {
    case "text":
      return { kind: "text", text: s(message.text?.body) };
    case "interactive": {
      const i = message.interactive ?? {};
      const options = [
        ...(i.action?.buttons ?? []).map((b: any) => s(b?.reply?.title)),
        ...(i.action?.sections ?? []).flatMap((x: any) => (x?.rows ?? []).map((r: any) => s(r?.description) || s(r?.title))),
      ].filter(Boolean);
      return { kind: "text", text: lines(s(i.body?.text), ...options.map((o) => `▫️ ${o}`)) };
    }
    case "template": {
      const params: string[] = ((message.template?.components ?? []).find((c: any) => c?.type === "body")?.parameters ?? []).map((p: any) => s(p?.text));
      const known = Object.values(WA_TEMPLATES).find((t) => t.name === message.template?.name);
      return { kind: "text", text: known ? known.body.replace(/\{\{(\d+)\}\}/g, (_m, n) => params[Number(n) - 1] ?? "") : params.join(" · ") };
    }
    case "image":
    case "document":
      return { kind: type, text: lines(s(message[type]?.filename), s(message[type]?.caption)) };
    default:
      return null;
  }
}

// ---------- the owner asks on WhatsApp ----------
const WHO = /(?<![a-z])(?:kis\s*-?\s*(?:kis\s*)?ne|kisne|kaun\s*-?\s*kaun|kitn[eo]\s+log(?:on|o)?)(?![a-z])|किस[\s-]*(?:किस[\s-]*)?ने|कौन[\s-]*कौन|कितने\s+लोग/i;
const WROTE = /(?<![a-z])(?:msgs?|msz|m[ea]ss?[ae]?ge?s?|chats?|bot|whats?app|whatapp|whstapp)(?![a-z])|मैसेज|मेसेज|मैसेज़|संदेश|सन्देश|चैट|बॉट|बोट|व्हाट्सऐप|व्हाट्सएप|वाट्सऐप|वाट्सएप/i;
const CHATS = /^(?:whatsapp\s+|व्हाट्सऐप\s+|व्हाट्सएप\s+)?(?:chats?|चैट)(?:\s+(?:ki\s+|की\s+)?(?:list|लिस्ट|सूची|dikhao|dikha\s*do|batao|दिखाओ|दिखा\s*दो|बताओ))?[\s?।.!]*$/i;
/** Something for somebody to do, not a question. */
const ORDER = /(?<![a-z])(?:bolo|bol\s*do|bata\s*do\s+ki|bhej(?:o|\s*do)|yaad|kaam)(?![a-z])|बोलो|बोल\s*दो|भेजो|भेज\s*दो|याद|काम:/i;

/** "aaj bot pe kis kis ne msg kiya", "कल किसने मैसेज किया", "चैट दिखाओ" → of which days; null = something else. */
export function readWho(text: string): "today" | "yesterday" | "week" | null {
  const t = text.trim();
  if (!t || t.length > 90 || !(CHATS.test(t) || (WHO.test(t) && WROTE.test(t) && !ORDER.test(t)))) return null;
  if (/(?<![a-z])(?:hafte?|week|7\s*din|sat\s*din)(?![a-z])|हफ़?्ते|हफ्ता|सप्ताह|7\s*दिन|सात\s*दिन/i.test(t)) return "week";
  return /(?<![a-z])kal(?![a-z])|कल/i.test(t) ? "yesterday" : "today";
}

const IST = "Asia/Kolkata";
const clock = (at: Date) => at.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: IST }).toUpperCase();
/** DD-MM-YYYY in India. */
export const dayOf = (at: Date) => at.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: IST }).replace(/\//g, "-");
export const phoneHi = (p: string) => (/^91\d{10}$/.test(p) ? `${p.slice(2, 7)} ${p.slice(7)}` : `+${p}`);
const KIND_HI: Record<WaChatKind, string> = { text: "", image: "📷 फ़ोटो", document: "📄 फ़ाइल", audio: "🎤 आवाज़", location: "📍 जगह", other: "" };

/** What he sent last in one line: "📷 फ़ोटो purani registry". A pin's numbers say nothing. */
export function lastWords(p: Pick<WaChatPerson, "lastText" | "lastKind">): string {
  return [p.lastKind ? KIND_HI[p.lastKind] : "", bareSpot(p.lastText ?? "") ? "" : (p.lastText ?? "").replace(/\s+/g, " ")].filter(Boolean).join(" ");
}

/** At most so many people in one answer: WhatsApp takes 4096 characters. */
export const WHO_MAX = 25;

/** The answer to the owner. `people`: the latest first; `total`: how many wrote in all. */
export function whoText(when: "today" | "yesterday" | "week", people: Pick<WaChatPerson, "phone" | "name" | "lastAt" | "lastText" | "lastKind">[], total: number, link: string, now = new Date()): string {
  const day = when === "yesterday" ? new Date(now.getTime() - 864e5) : now;
  const head = when === "week" ? "पिछले 7 दिन में" : `${when === "yesterday" ? "कल" : "आज"} (${dayOf(day)})`;
  if (!total) return `📩 ${head} बॉट पर किसी ग्राहक ने नहीं लिखा।\nपुराने लोग और पूरी बातचीत: ${link}`;
  const rows = people.slice(0, WHO_MAX).map((p, i) => {
    const at = new Date(p.lastAt);
    const words = lastWords(p);
    const cut = [...words].length > 70 ? `${[...words].slice(0, 69).join("")}…` : words;
    return `${i + 1}. ${p.name ? `${p.name.replace(/\s+/g, " ").slice(0, 40)}, ` : ""}${phoneHi(p.phone)}, ${when === "week" ? `${dayOf(at).slice(0, 5)} ` : ""}${clock(at)}${cut ? `\n    "${cut}"` : ""}`;
  });
  const rest = total - rows.length;
  return [`📩 ${head} बॉट पर ${total} ${total === 1 ? "व्यक्ति" : "लोगों"} ने लिखा:`, "", ...rows, ...(rest > 0 ? [`… और ${rest}`] : []), "", `पूरी बातचीत: ${link}`].join("\n");
}

/** Midnight in India, `days` days ago. */
export function istMidnight(now: Date, days = 0): Date {
  const shift = 5.5 * 3600 * 1000;
  return new Date(Math.floor((now.getTime() + shift) / 864e5) * 864e5 - shift - days * 864e5);
}

/** From when on "today", "week" counts; null = everybody. */
export const sinceOf = (since: WaChatSince, now: Date): Date | null => (since === "today" ? istMidnight(now) : since === "week" ? istMidnight(now, 6) : null);
