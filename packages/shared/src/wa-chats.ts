import { z } from "zod";
import { maskIdNumbers } from "./whatsapp-request.js";

/**
 * "WhatsApp chats": everybody who wrote to the bot, and what was said, and a
 * box to answer him (OWNER / ADMIN). The words are kept for some days only
 * (WA_CHAT_DAYS, default 30); the list of numbers stays. The office's own
 * people are not in it.
 */
export type WaChatKind = "text" | "image" | "document" | "audio" | "location" | "other";
/** provider: a service provider of the calculator app; call: waits for a call; blocked: the bot no longer answers him. */
export type WaChatTag = "provider" | "call" | "office" | "blocked";
export const WA_CHAT_SINCE = ["today", "week", "all"] as const;
export type WaChatSince = (typeof WA_CHAT_SINCE)[number];

/** GET /whatsapp/chats */
export const WaChatListQuery = z.object({ since: z.enum(WA_CHAT_SINCE).default("all"), q: z.string().trim().max(60).optional(), before: z.string().datetime().optional() });
/** GET /whatsapp/chats/:phone */
export const WaChatQuery = z.object({ before: z.string().datetime().optional() });
/** WhatsApp takes 4096 characters. */
export const WA_CHAT_REPLY_MAX = 4000;
/** So long after each message of the office the bot leaves the customer to it. */
export const WA_OFFICE_TALK_HOURS = 2;
/** POST /whatsapp/chats/:phone/reply. `key` belongs to one press of the button: asked for twice (a slow network), the message goes once. */
export const WaChatReplyInput = z.object({ text: z.string().trim().min(1).max(WA_CHAT_REPLY_MAX), key: z.string().min(8).max(64) });
export type WaChatReplyInput = z.infer<typeof WaChatReplyInput>;
/** How far a message of the office has come. */
export const WA_SENT_STATES = ["sent", "delivered", "read", "failed"] as const;
export type WaSentState = (typeof WA_SENT_STATES)[number];

export interface WaChatPerson {
  /** Full number with the country code: the office calls it. */
  phone: string;
  /** The party's name the bot collected, else his name on WhatsApp. */
  name: string | null;
  lastAt: string;
  /** What he wrote last; null: from before the words were kept, or older than they are kept. */
  lastText: string | null;
  lastKind: WaChatKind | null;
  /** He wrote after the chat was last opened here. */
  unread: boolean;
  /** His messages, counted since the words are kept. */
  messages: number;
  /** His latest request for a draft. */
  requestId: string | null;
  requestRef: string | null;
  tags: WaChatTag[];
}

export interface WaChatList {
  data: WaChatPerson[];
  /** How many people wrote: today (IST), in the last 7 days, ever. */
  counts: Record<WaChatSince, number>;
  /** There are more: ask again with `before` = the last row's lastAt. */
  more: boolean;
  /** For so many days the words are kept. */
  days: number;
}

export interface WaChatLine {
  id: string;
  /** true: the bot or the office wrote it. */
  out: boolean;
  /** Who of the office wrote it on this page; null: the customer or the bot. */
  by: string | null;
  /** Only for what the office wrote here. */
  state: WaSentState | null;
  kind: WaChatKind;
  text: string;
  /** His photo, file or voice note can be looked at: GET /whatsapp/chats/:phone/file?id=… WhatsApp has it for some days. */
  file: boolean;
  at: string;
}

export interface WaChat {
  person: WaChatPerson;
  /** Oldest first. */
  data: WaChatLine[];
  more: boolean;
  days: number;
  /** Till then the office may write here (24 hours after his last message, WhatsApp's rule); null: no longer. */
  writeTill: string | null;
  /** The office has written: till then the bot does not answer him. null: the bot answers. */
  quietTill: string | null;
}

/** A pin on the map without a name: "26.2183, 78.1828". Its numbers say nothing in a list. */
export const bareSpot = (text: string): boolean => /^-?\d+(?:\.\d+)?, -?\d+(?:\.\d+)?$/.test(text);

const DIGITS = "०१२३४५६७८९";
/** With the country code it is a phone number, never an Aadhaar number. */
const PHONE = /\+91[\s-]?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g;
/** A one-time code after the word OTP. */
const CODE = /((?:\botp\b|ओ\.?\s?टी\.?\s?पी|सत्यापन कोड|verification code)[^\d\n]{0,25})\d{4,8}(?!\d)/gi;
/** Four fours and more (a card), or 11 digits and more in one piece (an account, a UTR). */
const LONG = /(?<![\d.,/-])(?:\d{4}(?:[ -]\d{4}){3}(?:[ -]?\d{1,3})?|\d{11,20})(?!\d)/g;
const PAN = /(?<![a-z\d])[a-z]{5}\s?\d{4}\s?[a-z](?![a-z\d])/gi;

/**
 * Words of a chat as they are kept and shown: Aadhaar, PAN, one-time codes, card and account
 * numbers only with their last characters. Phone numbers stay: the office calls them.
 */
export function maskChat(text: string): string {
  const phones: string[] = [];
  const plain = text
    .replace(/\u0000/g, "")
    .replace(/[०-९]/g, (d) => String(DIGITS.indexOf(d)))
    .replace(PHONE, (m) => `\u0000${phones.push(m) - 1}\u0000`)
    .replace(CODE, (_m, word: string) => `${word}XXXX`)
    .replace(LONG, (n) => (/^0[6-9]\d{9}$/.test(n) ? n : `XXXX${n.slice(-4)}`))
    .replace(PAN, (p) => `XXXXXX${p.replace(/\s/g, "").slice(-4).toUpperCase()}`);
  return maskIdNumbers(plain).replace(/\u0000(\d+)\u0000/g, (_m, i: string) => phones[Number(i)]!);
}
