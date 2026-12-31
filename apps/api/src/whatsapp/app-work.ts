import { z } from "zod";
import { istDay, istMinutes } from "../attendance/attendance-rules.js";
import { DISTRICT_HI, district, inr, plainWords } from "./app-call.js";
import { istAt } from "./call-rules.js";
import { addDay } from "./registry-date.js";

/**
 * Customers of the calculator app for the licensed service providers of their district (the owner's rules of
 * 31-12-2026). Gwalior's customers are the owner's own. Elsewhere all providers of the district who have joined and
 * whom he has let in are told; the first three who say "मैं करूँगा" get the number. The customer gives them stars, and
 * whoever has more is told first. Nobody there, or nobody takes it: the call comes to the owner's office. Pure.
 */
export const OWN_DISTRICT = "gwalior";
export const SEATS = 3;
/** Average stars: from GOOD on he is told first, from FAIR on half an hour later, below it not at all. */
export const GOOD = 4;
export const FAIR = 3;
/** Until so many customers have given him stars, a provider counts as good: otherwise a new one never got any. */
export const NEW_FOR = 3;
export const SECOND_AFTER_MS = 30 * 60_000;
export const OFFICE_AFTER_MS = 2 * 3600_000;
export const OPEN_FOR_MS = 3 * 864e5;
/** After this the customer's name and number are blanked. */
export const KEEP_MS = 60 * 864e5;
/** At most so many get a WhatsApp message for one customer; the others see him in the app. */
export const KNOCKS = 30;

export interface Provider {
  id: string;
  number: number;
  account: string;
  phone: string;
  name: string;
  firm: string | null;
  role: string;
  licence: string;
  district: string;
  status: string;
  paused: boolean;
  starSum: number;
  starCount: number;
  starsFrom: Date | null;
  lowAt: Date | null;
}
export interface Lead {
  id: string;
  account: string;
  phone: string;
  name: string | null;
  district: string;
  wish: string;
  wishDay: string;
  what: string;
  place: string;
  cost: number | null;
  status: string;
  told: number;
  toldAt: Date | null;
  secondAt: Date | null;
  createdAt: Date;
}

export const JOIN = z.object({
  on: z.boolean(),
  role: z.enum(["writer", "vendor"]),
  name: z.string().max(60).transform(plainWords).pipe(z.string().min(2)),
  firm: z.string().max(60).transform(plainWords),
  licence: z.string().max(40).transform(plainWords).pipe(z.string().regex(/\d/)),
  district,
});
export type Join = z.infer<typeof JOIN>;

export const average = (p: Pick<Provider, "starSum" | "starCount">): number | null => (p.starCount ? Math.round((p.starSum / p.starCount) * 10) / 10 : null);

export type Rank = "first" | "second" | "none";
export function rankOf(p: Pick<Provider, "starSum" | "starCount">): Rank {
  const a = average(p);
  if (a === null || p.starCount < NEW_FOR || a >= GOOD) return "first";
  return a >= FAIR ? "second" : "none";
}
/** He gets customers at all. */
export const works = (p: Provider): boolean => p.status === "OK" && !p.paused && rankOf(p) !== "none";

/** Those who are told at once, and those who follow; with nobody good there, everybody at once. */
export function rounds(all: Provider[], customer: string): { now: Provider[]; later: Provider[] } {
  const good = all.filter((p) => works(p) && p.account !== customer).sort((a, b) => (average(b) ?? GOOD) - (average(a) ?? GOOD) || a.number - b.number);
  const first = good.filter((p) => rankOf(p) === "first");
  return first.length ? { now: first, later: good.filter((p) => rankOf(p) === "second") } : { now: good, later: [] };
}

/** This customer stands in his list and may be taken by him. */
export function sees(p: Provider, l: Lead, now: Date): boolean {
  if (!works(p) || l.district !== p.district || l.account === p.account || l.status !== "OPEN" || now.getTime() - l.createdAt.getTime() > OPEN_FOR_MS) return false;
  return rankOf(p) === "first" || l.secondAt !== null;
}

/** People sleep: the half hour and the two hours are counted from 9 in the morning to 7 in the evening. */
export function awake(from: Date): Date {
  const m = istMinutes(from);
  if (m < 9 * 60) return istAt(istDay(from), "09:00");
  return m >= 19 * 60 ? istAt(addDay(istDay(from), 1), "09:00") : from;
}
/** WhatsApp messages about customers go out between 8 and 21 o'clock. */
export function mayKnock(now: Date): boolean {
  const m = istMinutes(now);
  return m >= 8 * 60 && m < 21 * 60;
}
export const secondDue = (l: Lead, now: Date): boolean => now.getTime() >= awake(l.createdAt).getTime() + SECOND_AFTER_MS;
export const officeDue = (l: Lead, now: Date): boolean => now.getTime() >= awake(l.createdAt).getTime() + OFFICE_AFTER_MS;

// ---------- words ----------
const first = (name: string) => name.trim().split(/\s+/)[0] || "जी";
export const mobile = (phone: string) => `+91 ${phone.slice(-10, -5)} ${phone.slice(-5)}`;
const PART: Record<string, string> = { evening: "शाम", morning: "सुबह" };
/** "जल्दी", "आज शाम", "कल सुबह", "02-01-2027 शाम". */
export function wishHi(l: Pick<Lead, "wish" | "wishDay">, now: Date): string {
  if (!PART[l.wish]) return "जल्दी";
  const today = istDay(now);
  const day = l.wishDay === today ? "आज" : l.wishDay === addDay(today, 1) ? "कल" : l.wishDay.split("-").reverse().join("-");
  return `${day} ${PART[l.wish]}`;
}
export const TAKE = "मैं करूँगा";
export const takeId = (leadId: string) => `lead:take:${leadId}`;
const about = (l: Pick<Lead, "what" | "place" | "cost">) => [[l.what, l.place].filter(Boolean).join(", "), l.cost ? `रजिस्ट्री का खर्चा ${inr(l.cost)}` : ""].filter(Boolean).join("\n");

export function leadText(l: Lead, now: Date): string {
  return `🔔 *${DISTRICT_HI[l.district]} में नया ग्राहक*\n${about(l)}\nकॉल चाहिए: *${wishHi(l, now)}*\n\nसबसे पहले "${TAKE}" दबाने वाले ${SEATS} लोगों को ग्राहक का नंबर मिलेगा।`;
}
export const leadParams = (p: Provider, l: Lead): string[] => [first(p.name), DISTRICT_HI[l.district]!, [l.what, l.place].filter(Boolean).join(", ") || "रजिस्ट्री"];

export function takenText(l: Lead, now: Date): string {
  return `✅ *यह ग्राहक आपका हुआ*\n${l.name ? `नाम: ${l.name}\n` : ""}मोबाइल: ${mobile(l.phone)}\n${about(l)}\nकॉल चाहिए: ${wishHi(l, now)}\n\nआज ही कॉल कर लीजिए। काम के बाद ग्राहक आपको ऐप में सितारे देगा।`;
}
export const LATE = `यह ग्राहक ${SEATS} सेवा प्रदाता ले चुके हैं, या अब उपलब्ध नहीं है। अगला आते ही आपको बताएँगे।`;
export const NONE_OPEN = "अभी कोई नया ग्राहक नहीं है। आते ही आपको बताएँगे।";

const who = (p: Pick<Provider, "name" | "firm" | "district">) => [p.name, p.firm, DISTRICT_HI[p.district]].filter(Boolean).join(", ");
const ROLE_HI: Record<string, string> = { writer: "दस्तावेज़ लेखक", vendor: "स्टाम्प वेंडर" };
export function joinText(p: Provider, changed: boolean): string {
  return `🆕 *${who(p)}*\n${ROLE_HI[p.role] ?? ""}, लाइसेंस नंबर: *${p.licence}*\nमोबाइल: ${mobile(p.phone)}\n${changed ? "इन्होंने लाइसेंस नंबर या ज़िला बदला है। " : ""}इन्हें ${DISTRICT_HI[p.district]} के ग्राहक भेजें?`;
}
export const joinParams = (p: Provider): string[] => ["जी", `सेवा प्रदाता #${p.number}`, `${who(p)}, लाइसेंस नंबर ${p.licence}। मंज़ूर करना हो तो जवाब में लिखें: वेंडर ${p.number} हाँ`];
export const byHand = (p: Provider): string => `\n\nजवाब में लिखें: "वेंडर ${p.number} हाँ" या "वेंडर ${p.number} नहीं"`;

export const YOU_ARE_IN = (p: Provider): string => `✅ ${first(p.name)} जी, आप ${DISTRICT_HI[p.district]} के ग्राहकों के लिए जुड़ गए हैं।\nनया ग्राहक आते ही यहाँ और NSK Registry Saathi ऐप में "ग्राहक" पर दिखेगा।`;
export const YOU_ARE_OUT = (p: Provider, was: boolean): string => (was ? `${first(p.name)} जी, आपको नए ग्राहक भेजना अभी रोक दिया गया है।` : `${first(p.name)} जी, आपका जुड़ना अभी मंज़ूर नहीं हुआ है।`) + " कुछ पूछना हो तो यहीं लिखिए।";
export const decisionParams = (p: Provider, yes: boolean): string[] => [first(p.name), `सेवा प्रदाता #${p.number}`, yes ? `आप ${DISTRICT_HI[p.district]} के ग्राहकों के लिए जुड़ गए हैं` : `${DISTRICT_HI[p.district]} के ग्राहकों के लिए आपका जुड़ना अभी मंज़ूर नहीं है`];

export function lowText(p: Provider): string {
  return `⚠️ ${who(p)} की रेटिंग ${average(p)?.toFixed(1)} हो गई है (${p.starCount} ग्राहक)। इन्हें अब नए ग्राहक नहीं भेजे जाएँगे।\nफिर से भेजने हों तो लिखें: वेंडर ${p.number} हाँ`;
}

/** The owner's list. */
export function listText(all: Provider[], week: { leads: number; taken: number; office: number }): string {
  const wait = all.filter((p) => p.status === "WAIT");
  const ok = all.filter((p) => p.status === "OK").sort((a, b) => DISTRICT_HI[a.district]!.localeCompare(DISTRICT_HI[b.district]!, "hi") || a.number - b.number);
  const row = (p: Provider) => {
    const a = average(p);
    return `#${p.number} ${who(p)}${a === null ? "" : `, ★${a.toFixed(1)} (${p.starCount})`}${p.paused ? ", खुद रोका है" : rankOf(p) === "none" ? ", रेटिंग कम: बंद" : ""}`;
  };
  if (!all.length) return "अभी कोई सेवा प्रदाता नहीं जुड़ा है।";
  return [
    wait.length ? `*आपकी मंज़ूरी बाकी (${wait.length})*\n${wait.slice(0, 20).map((p) => `${row(p)}, लाइसेंस ${p.licence}`).join("\n")}` : "",
    `*जुड़े हुए (${ok.length})*\n${ok.slice(0, 40).map(row).join("\n") || "अभी कोई नहीं"}${ok.length > 40 ? `\nऔर ${ok.length - 40}` : ""}`,
    `पिछले 7 दिन: ${week.leads} ग्राहक भेजे, ${week.taken} को सेवा प्रदाता मिला, ${week.office} आपके ऑफिस आए।`,
    'मंज़ूर: "वेंडर 12 हाँ"। रोकना: "वेंडर 12 नहीं"।',
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** "वेंडर", "vendor list", "वेंडर 12 हाँ", "vendor 12 band"; null = something else (a task about a vendor). */
export function readOwner(text: string): { kind: "list" } | { kind: "decide"; n: number; yes: boolean } | { kind: "show"; n: number } | null {
  const m = /^(?:वेंडर|वेण्डर|वैंडर|vendor|vender|vendors|सेवा प्रदाता|service provider)\s*(?:(list|सूची|लिस्ट|suchi)|#?\s*([0-9०-९]{1,5})\s*(.{0,20}))?\s*[.।!]*$/i.exec(text.trim());
  if (!m) return null;
  if (!m[2]) return { kind: "list" };
  const n = Number(m[2].replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d))));
  const said = m[3]!.trim().toLowerCase();
  if (!said) return { kind: "show", n };
  if (/^(हाँ|हां|हा|haan|han|ha|yes|ok|मंज़ूर|मंजूर|manjoor|manzoor|manjur|चालू|chalu)( ?(करो|karo|kar do|कर दो|है|hai))?$/.test(said)) return { kind: "decide", n, yes: true };
  if (/^(नहीं|नही|nahi|nahin|no|na|ना|नामंज़ूर|नामंजूर|namanjoor|namanzoor|बंद|band|रोको|roko|रोक दो|rok do|stop)( ?(करो|karo|kar do|कर दो|है|hai))?$/.test(said)) return { kind: "decide", n, yes: false };
  return null;
}
/** A provider's "मैं करूँगा" typed, or a template's button that came back as words. */
export const saysTake = (text: string): boolean => /^(मैं|मै|main|mai|me|i)\s*(करूँगा|करूंगा|करुंगा|करूँगी|करूंगी|करुंगी|karunga|karungi|karoonga|karu?nga|will do it)[\s!.।]*$/i.test(text.trim());
