/**
 * Pure rules for the owner's WhatsApp to-do assistant (task-rules.spec.ts):
 * owner commands ("3 हो गया", "3 कल", "सब स्टाफ को: ..."), Hindi/Hinglish due
 * dates in IST, the model's extraction, and the messages. No Nest/Prisma.
 */
import { TASK_WORK_LABEL_HI, TaskWorkType } from "@sampada/shared";

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const norm = (s: string) => s.replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d))).trim().toLowerCase().replace(/\s+/g, " ");

/** Wall-clock parts in IST. */
function ist(d: Date) {
  const x = new Date(d.getTime() + IST_OFFSET_MS);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth(), d: x.getUTCDate(), dow: x.getUTCDay(), h: x.getUTCHours() };
}
/** IST wall clock → UTC Date. */
export function istDate(y: number, m: number, d: number, h = 0, min = 0): Date {
  return new Date(Date.UTC(y, m, d, h, min) - IST_OFFSET_MS);
}
/** Start of the IST day containing `d`. */
export function istDayStart(d: Date): Date {
  const p = ist(d);
  return istDate(p.y, p.m, p.d);
}

const WEEKDAYS: [RegExp, number][] = [
  [/रविवार|इतवार|ravivar|raviwar|itwar|sunday/, 0],
  [/सोमवार|somvar|somwar|monday/, 1],
  [/मंगलवार|mangalvar|mangalwar|tuesday/, 2],
  [/बुधवार|budhvar|budhwar|wednesday/, 3],
  [/गुरुवार|बृहस्पतिवार|guruvar|guruwar|thursday/, 4],
  [/शुक्रवार|shukravar|shukrawar|friday/, 5],
  [/शनिवार|shanivar|shaniwar|saturday/, 6],
];

/**
 * A due date/time from Hindi/Hinglish words, relative to `now` (IST):
 * आज/kal/परसों, weekdays ("सोमवार तक" = the next Monday), "15 तारीख", 15/10,
 * and सुबह (10), दोपहर (13), शाम (18), रात (20), "5 बजे". A day without a time
 * means 18:00 (end of the working day). null when nothing is recognised.
 */
export function parseDue(text: string, now: Date): Date | null {
  const s = norm(text);
  const p = ist(now);
  let day: { y: number; m: number; d: number } | null = null;
  if (/परसों|parson|parso/.test(s)) day = { y: p.y, m: p.m, d: p.d + 2 };
  else if (/\bkal\b|कल/.test(s)) day = { y: p.y, m: p.m, d: p.d + 1 };
  else if (/\baaj\b|आज|today/.test(s)) day = { y: p.y, m: p.m, d: p.d };
  else if (/tomorrow/.test(s)) day = { y: p.y, m: p.m, d: p.d + 1 };
  if (!day) {
    const wd = WEEKDAYS.find(([re]) => re.test(s));
    if (wd) {
      let add = (wd[1] - p.dow + 7) % 7;
      if (add === 0) add = 7;
      day = { y: p.y, m: p.m, d: p.d + add };
    }
  }
  if (!day) {
    const dm = s.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/);
    const tarikh = s.match(/\b(\d{1,2})\s*(तारीख|तारिख|tarikh|tareekh|tarik)/);
    if (dm) {
      const y = dm[3] ? (dm[3].length === 2 ? 2000 + Number(dm[3]) : Number(dm[3])) : p.y;
      day = { y, m: Number(dm[2]) - 1, d: Number(dm[1]) };
      if (!dm[3] && istDate(day.y, day.m, day.d, 23) < now) day.y += 1;
    } else if (tarikh) {
      day = { y: p.y, m: p.m, d: Number(tarikh[1]) };
      if (istDate(day.y, day.m, day.d, 23) < now) day.m += 1;
    }
  }
  let hour: number | null = null;
  const baje = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(बजे|baje|bje|pm|am)/);
  if (baje) {
    hour = Number(baje[1]);
    if ((baje[3] === "pm" || (baje[3] !== "am" && hour >= 1 && hour <= 7)) && hour < 12) hour += 12;
  } else if (/सुबह|subah|subha|morning/.test(s)) hour = 10;
  else if (/दोपहर|dopahar|dopehar|afternoon/.test(s)) hour = 13;
  else if (/शाम|shaam|sham|evening/.test(s)) hour = 18;
  else if (/रात|raat|night/.test(s)) hour = 20;
  if (!day && hour == null) return null;
  const base = day ?? { y: p.y, m: p.m, d: p.d };
  const out = istDate(base.y, base.m, base.d, hour ?? 18, baje?.[2] ? Number(baje[2]) : 0);
  // "5 बजे" with no day, already past → tomorrow.
  if (!day && out < now) return istDate(base.y, base.m, base.d + 1, hour ?? 18);
  return out;
}

export type OwnerCommand =
  | { kind: "done"; n: number }
  | { kind: "cancel"; n: number }
  | { kind: "due"; n: number; due: Date }
  | { kind: "list" }
  | { kind: "broadcast"; message: string }
  | { kind: "customerMode" }
  | { kind: "ownerMode" }
  | { kind: "version" };

const END = "(?=$|[\\s.!।,])";
const DONE_WORDS = new RegExp(`^(हो गया|हो गयी|हो गई|ho gaya|ho gya|hogaya|ho gayi|done|पूरा हो गया|पूरा|complete|completed)${END}`);

/** The owner's quick commands; null → treat the text as a new task. */
export function parseOwnerCommand(text: string, now: Date): OwnerCommand | null {
  const s = norm(text);
  if (/^(ग्राहक|grahak|customer)\s*(मोड|mode)$/.test(s)) return { kind: "customerMode" };
  if (/^(ओनर|owner|मालिक|malik)\s*(मोड|mode)$/.test(s)) return { kind: "ownerMode" };
  if (/^(version|वर्ज़न|वर्जन|वर्शन)$/.test(s)) return { kind: "version" };
  if (/^(काम|kaam|list|सूची|aaj ke kaam|आज के काम|kaam batao|काम बताओ|tasks?)$/.test(s)) return { kind: "list" };
  const b = text.trim().match(/^(सब|सभी|sab|sabhi|all)\s*(staff|स्टाफ)\s*(को|ko|to)?\s*[:：\-–]?\s*([\s\S]+)$/i);
  if (b && b[4]!.trim().length >= 2) return { kind: "broadcast", message: b[4]!.trim() };
  const m = s.match(/^#?(\d{1,4})\s+(.+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const rest = m[2]!;
  if (DONE_WORDS.test(rest)) return { kind: "done", n };
  if (new RegExp(`^(रद्द|radd|cancel|cancelled|हटाओ|hatao)${END}`).test(rest)) return { kind: "cancel", n };
  const due = parseDue(rest, now);
  return due ? { kind: "due", n, due } : null;
}

/** A staff member's reply: "हो गया" (their only/newest open task) or "12 हो गया". */
export function parseStaffDone(text: string): { n: number | null } | null {
  const s = norm(text);
  const m = s.match(/^#?(\d{1,4})\s+(.+)$/);
  if (m && DONE_WORDS.test(m[2]!)) return { n: Number(m[1]) };
  return DONE_WORDS.test(s) ? { n: null } : null;
}

// ---------- the model's extraction ----------
export interface TaskDraft {
  title: string;
  partyName: string | null;
  partyPhone: string | null;
  workType: TaskWorkType;
  place: string | null;
  dueAt: string | null;
  note: string | null;
  /** Staff member to give the work to (from the Team list), when the owner said so. */
  assigneeId?: string | null;
  assigneeName?: string | null;
  /** A name the owner said that is not in the Team list (asked to correct). */
  assigneeUnknown?: string | null;
}

// ---------- "मुस्कान के सारे काम रद्द / डिलीट करो" ----------
const REMOVE_WORDS = /डिलीट|डिलिट|delete|हटा|hata|मिटा|mita|रद्द|radd|cancel|कैंसल|कैन्सल|खत्म|ख़त्म|khatam|band\s*kar/i;
const TASK_WORDS = /काम|kaam|kam\b|task|टास्क/i;
const MANY_WORDS = /सारे|सारी|सभी|सब|sab|sare|saare|sari|all|पुरान|purane|purani|जितने|jitne/i;

/**
 * "मुस्कान के काम", "pending kaam", "kitne kaam baki hai", "काम दिखाओ": a
 * question about the task list (not a new task, not "3 हो गया").
 */
const LIST_ASK = /दिखाओ|dikhao|दिखा|dikha|बताओ|batao|btao|list|लिस्ट|सूची|बाकी|baki|baaki|pending|पेंडिंग|कितने|kitne|kitna|के काम|ke kaam|का काम|ka kaam|की काम|ki kaam|kaun\s*kaun|कौन\s*कौन|open|खुले/i;
export function isTaskListQuery(text: string): boolean {
  const s = norm(text);
  if (/^#?\d{1,4}\s/.test(s)) return false;
  if (DONE_WORDS.test(s)) return false;
  // "bhopal ka kaam bhi karte ho kya": asked of the bot, not the office's list.
  if (/(?:kart[ei]|kar\s*rah[ei]|करते|करती|कर\s*रह[ेी])\s*(?:ho|हो)(?![a-z\u0900-\u097f])/i.test(s)) return false;
  return TASK_WORDS.test(s) && LIST_ASK.test(s) && !/करना|करनी|करने|बनाना|बनानी|karna|karni|banana|banani|भेजना|bhejna|लाना|lana|देना|dena/i.test(s);
}

/** Removing several tasks at once (not "3 रद्द", which is one task). */
export function isBulkCancel(text: string): boolean {
  const s = norm(text);
  if (/^#?\d{1,4}\s/.test(s)) return false;
  // "पुराना सब डिलीट कर दो": all the old tasks (asked before anything is removed).
  return REMOVE_WORDS.test(s) && MANY_WORDS.test(s) && (TASK_WORDS.test(s) || /पुरान|purana|purane|purani|old/i.test(s));
}

// ---------- the work named in the owner's own words ----------
const WORD_TYPES: [TaskWorkType, RegExp][] = [
  ["will", /वसीयत|वसियत|wasiyat|vasiyat|vasiyatnama|wasiyatnama|\bwill\b/i],
  ["mortgage", /बंधक|बन्धक|mortgage|bandhak/i],
  ["agreement", /अनुबंध|एग्रीमेंट|इकरारनामा|agreement|anubandh|ikrarnama/i],
  ["patta", /पट्टा|patta|lease/i],
  ["mutation", /नामांतरण|नामान्तरण|namantaran|mutation/i],
  ["sale", /बैनामा|विक्रय|bainama|vikray|sale\s*deed/i],
  ["copy", /नकल|nakal|certified\s*copy/i],
];

/**
 * The document the owner named ("कल वसीयत होनी है"): exactly one kind of
 * document in the words → that kind, over the model's guess; none or two → null.
 */
export function workTypeFromWords(text: string): TaskWorkType | null {
  const hits = WORD_TYPES.filter(([, re]) => re.test(text)).map(([t]) => t);
  return hits.length === 1 ? hits[0]! : null;
}

// ---------- a file sent with a task ----------
/** What a read document (deed extractor) adds to a task: only what was clearly read. */
export interface TaskFileFill {
  workType: TaskWorkType | null;
  partyName: string | null;
  place: string | null;
  /** Parties and property, as read, for the note. */
  noteLine: string | null;
}

export function fileFill(deed: {
  isSaleDeed?: boolean;
  documentType?: string | null;
  sellers?: { name: string }[];
  buyers?: { name: string }[];
  property?: { locality?: string | null; village?: string | null; tehsil?: string | null; district?: string | null; khasraOrPlotNo?: string | null } | null;
} | null): TaskFileFill | null {
  if (!deed) return null;
  const dt = `${deed.documentType ?? ""}`;
  const workType: TaskWorkType | null = /वसीयत|will|testament/i.test(dt)
    ? "will"
    : /बंधक|mortgage/i.test(dt)
      ? "mortgage"
      : /अनुबंध|agreement|इकरार/i.test(dt)
        ? "agreement"
        : /पट्टा|lease|patta/i.test(dt)
          ? "patta"
          : deed.isSaleDeed || /विक्रय|बैनामा|sale/i.test(dt)
            ? "sale"
            : null;
  const names = (xs?: { name: string }[]) => (xs ?? []).map((x) => x.name?.trim()).filter(Boolean) as string[];
  const first = names(deed.sellers);
  const second = names(deed.buyers);
  // A will has one executant; a deed's executant is the seller side.
  const partyName = (first[0] ?? second[0] ?? null)?.slice(0, 120) ?? null;
  const p = deed.property ?? null;
  const place = p ? [p.khasraOrPlotNo, p.locality, p.village, p.tehsil, p.district].filter((x) => x && String(x).trim()).join(", ").slice(0, 200) || null : null;
  const parts = [
    first.length ? `${workType === "will" ? "वसीयतकर्ता" : "पहला पक्ष"}: ${first.join(", ")}` : null,
    second.length ? `${workType === "will" ? "लाभार्थी" : "दूसरा पक्ष"}: ${second.join(", ")}` : null,
  ].filter(Boolean);
  const noteLine = parts.length ? `फ़ाइल से: ${parts.join("; ")}`.slice(0, 500) : null;
  if (!workType && !partyName && !place && !noteLine) return null;
  return { workType, partyName, place, noteLine };
}

/** Fills only what is empty (the owner's words win); a bare "अन्य" title becomes "<party> — <work>". */
export function applyFill<T extends { title: string; partyName: string | null; place: string | null; workType: TaskWorkType; note: string | null }>(d: T, f: TaskFileFill | null): T {
  if (!f) return d;
  const workType = d.workType === "other" && f.workType ? f.workType : d.workType;
  const partyName = d.partyName ?? f.partyName;
  const label = TASK_WORK_LABEL_HI[workType];
  const plainTitle = d.workType === "other" && workType !== "other";
  const title = plainTitle && partyName ? `${partyName} — ${label}` : d.title;
  const note = f.noteLine && !(d.note ?? "").includes(f.noteLine) ? [d.note, f.noteLine].filter(Boolean).join("\n") : d.note;
  return { ...d, workType, partyName, place: d.place ?? f.place, title, note };
}

/**
 * The staff member the owner named ("मुस्कान मैडम को असाइन कर दो" → the model
 * returns "Muskan Mishra" from the Team list): full name, or a first name
 * only one staff member has; case-insensitive. Never guesses between two.
 */
export function resolveAssignee<T extends { userId: string; name: string }>(said: string | null | undefined, staff: T[]): T | null {
  const k = (said ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!k) return null;
  const full = staff.filter((s) => s.name.toLowerCase().replace(/\s+/g, " ").trim() === k);
  if (full.length === 1) return full[0]!;
  const first = staff.filter((s) => s.name.toLowerCase().split(" ")[0] === k.split(" ")[0]);
  return first.length === 1 ? first[0]! : null;
}

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : null);

/**
 * Validates the model's JSON. The due date comes from our own parser on the
 * phrase the model quoted ("सोमवार तक"); unsure fields stay empty.
 */
export function mapTaskExtract(raw: unknown, now: Date): TaskDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const wt = TaskWorkType.safeParse(r.workType);
  const digits = typeof r.partyPhone === "string" ? r.partyPhone.replace(/\D/g, "") : "";
  const ten = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  const partyPhone = /^[6-9]\d{9}$/.test(ten) ? `91${ten}` : null;
  const dueText = str(r.dueText, 80);
  const due = dueText ? parseDue(dueText, now) : null;
  const workType = wt.success ? wt.data : "other";
  const partyName = str(r.partyName, 120);
  const title = str(r.title, 200) ?? [partyName, TASK_WORK_LABEL_HI[workType]].filter(Boolean).join(" — ");
  if (!title) return null;
  return {
    title,
    partyName,
    partyPhone,
    workType,
    place: str(r.place, 200),
    dueAt: due ? due.toISOString() : null,
    note: str(r.note, 1000),
    assigneeName: str(r.assignee, 120),
  };
}

// ---------- messages ----------
export function formatDueHi(iso: string | null): string {
  if (!iso) return "तारीख नहीं";
  return new Date(iso).toLocaleString("hi-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function confirmText(d: TaskDraft): string {
  const party = d.partyName ?? "पार्टी का नाम नहीं";
  const work = d.workType === "other" ? d.title : TASK_WORK_LABEL_HI[d.workType];
  const lines = [`काम दर्ज: ${party} - ${work} - ${formatDueHi(d.dueAt)}`];
  if (d.assigneeId && d.assigneeName) lines.push(`सौंपा: ${d.assigneeName}`);
  else if (d.assigneeUnknown) lines.push(`⚠️ "${d.assigneeUnknown}" Team में नहीं मिला — किसे सौंपना है, सही नाम लिखें (या "हाँ" बिना सौंपे दर्ज करने के लिए)।`);
  if (d.partyPhone) lines.push(`मोबाइल: ${d.partyPhone.slice(2)}`);
  if (d.place) lines.push(`जगह: ${d.place}`);
  if (d.note) lines.push(`नोट: ${d.note}`);
  lines.push('ठीक? "हाँ" / "बदलें" / "रद्द"');
  return lines.join("\n");
}

export interface DigestTask {
  number: number;
  title: string;
  dueAt: Date | null;
  assigneeName?: string | null;
}

/** Morning list: overdue first, then today's. Empty string when nothing is due. */
export function digestText(tasks: DigestTask[], now: Date): string {
  const today = istDayStart(now);
  const tomorrow = new Date(today.getTime() + 24 * 3600 * 1000);
  const overdue = tasks.filter((t) => t.dueAt && t.dueAt < today);
  const due = tasks.filter((t) => t.dueAt && t.dueAt >= today && t.dueAt < tomorrow);
  if (!overdue.length && !due.length) return "";
  const line = (t: DigestTask) =>
    `${t.number}. ${t.title} — ${formatDueHi(t.dueAt!.toISOString())}${t.assigneeName ? ` (${t.assigneeName})` : ""}`;
  const out = ["🗒️ आज के काम"];
  if (overdue.length) out.push("", `⏰ पुराने बाकी (${overdue.length}):`, ...overdue.map(line));
  if (due.length) out.push("", `आज (${due.length}):`, ...due.map(line));
  out.push("", 'पूरा होने पर "3 हो गया", तारीख बदलने के लिए "3 कल" लिखें।');
  return out.join("\n");
}

// ---------- is this a task at all? ----------
/** Letters/digits only, lower-case, Devanagari digits as ASCII; emoji and punctuation dropped. */
const bare = (text: string) =>
  norm(text)
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const SMALL_TALK = new RegExp(
  "^(?:" +
    [
      "hello+|helo|hlo|hii*|hey+|hy|yo",
      "namaste|namaskar|namaskaar|pranam|ram ram|jai shri ram|jai shree ram|radhe radhe",
      "नमस्ते|नमस्कार|प्रणाम|राम राम|जय श्री राम|राधे राधे|हेलो|हैलो|हाय",
      "good (?:morning|afternoon|evening|night)|gm|gn|सुप्रभात|शुभ (?:प्रभात|रात्रि|संध्या)",
      "ok+|okay|okk+|k|kk|ओके|ठीक है जी|accha|achha|acha|अच्छा|hmm+|हम्म",
      "thanks?|thank you|thanku|thankyou|thx|ty|धन्यवाद|शुक्रिया|dhanyavad|dhanyawad|shukriya",
      "ji|जी|haan ji|हाँ जी|sir|सर|bhai|भाई",
      "test|testing|टेस्ट|kaise ho|कैसे हो|how are you",
    ].join("|") +
    ")(?: (?:ji|जी|sir|सर|bhai|भाई|there|all))*$",
  "iu",
);

/** A greeting / "ok" / "thanks" / emoji-only / a letter or two: never a task. */
export function isSmallTalk(text: string): boolean {
  const s = bare(text);
  if (!s) return true;
  if (s.replace(/\s/g, "").length < 3) return true;
  return SMALL_TALK.test(s);
}

const WORK_WORDS =
  /रजिस्ट्री|registry|बैनामा|bainama|विक्रय|vikray|sale|बिक्री|बंधक|mortgage|लोन|loan|अनुबंध|agreement|एग्रीमेंट|पट्टा|patta|lease|नामांतरण|namantaran|mutation|नकल|nakal|copy|कॉपी|फोन|फ़ोन|phone|कॉल|call|कागज़|कागज|kagaz|kagaj|papers?|डीड|deed|ड्राफ्ट|draft|स्टाम्प|stamp|प्लॉट|प्लाट|plot|मकान|makan|जमीन|ज़मीन|zameen|jameen|खसरा|khasra|बैंक|bank|पैसे|paise|payment|फीस|fees?|बनाना|बनानी|बनाने|बनाओ|banana|banani|banao|करना|करनी|करने|करो|karna|karni|karo|भेजना|भेजनी|भेजो|bhejna|bhejo|लेना|लेने|लो|lena|लाना|lana|देना|देने|dena|मिलना|milna|जाना|jana|तक|tak|याद|yaad|remind|reminder|task|काम|kaam/i;

/**
 * Does a fresh owner message (nothing pending) read like work to note down?
 * A date, a mobile, a work word, or a real sentence (4+ words) → yes;
 * "Hello", "ok", "कहाँ हो" → no.
 */
export function looksLikeTask(text: string, now: Date): boolean {
  if (isSmallTalk(text)) return false;
  const s = bare(text);
  if (WORK_WORDS.test(s)) return true;
  if (parseDue(text, now)) return true;
  if (/(?:\+?91[\s-]?)?[6-9](?:[\s-]?\d){9}/.test(norm(text))) return true;
  return s.split(" ").filter((w) => w.length >= 2).length >= 4;
}

// ---------- questions, not tasks ----------
const Q_WORDS = String.raw`क्या|kya|kyaa|कौन|कौनसा|kaun|kon|किस|किसने|किसको|किसका|किसकी|kis|kisne|kisko|kiska|kiski|कितने|कितना|कितनी|kitne|kitna|kitni|कब|kab|कहाँ|कहां|kahan|kaha|क्यों|kyon|kyu|kyun`;
const QUESTION = new RegExp(String.raw`[?？]|(^|[\s,-])(${Q_WORDS})(?=$|[\s,?-])`, "i");
const ATT_WORDS =
  /अटेंडेंस|अटेंडन्स|attendance|attendence|atendance|हाज़िरी|हाजिरी|हाज़री|हाजरी|हाजिर|haziri|hazri|hajiri|hajri|present|absent|गैरहाज़िर|गैरहाजिर|छुट्टी|chhutti|chutti|leave|पंच|punch|(^|[\s/])(in|out|इन|आउट)(?=$|[\s/?,])/i;
const CAME = /(^|\s)(आया|आए|आये|आई|aaya|aaye|aayi|aya|aye|ayi)(?=$|[\s?,])/i;
const MARKED = /lagai|lagayi|lagaai|lagaya|lagaye|lagao|लगाई|लगायी|लगाया|लगाए|लगाये|लगाओ/i;
const ASKS = /बताओ|बताइए|बताना|batao|bata|btao|list|लिस्ट|report|रिपोर्ट|बाकी|baki|baaki|नहीं|nahi|nhi|lagai|lagayi|lagaya|lagao|लगाई|लगाया|लगाओ/i;

/**
 * "अटेंडेंस किस-किस ने नहीं lagao", "कौन आया", "कौन छुट्टी पर है",
 * "IN/OUT किसका बाकी": a question about today's attendance.
 */
export function isAttendanceQuestion(text: string): boolean {
  const s = norm(text);
  // "kam stamp lagaya to kya hoga", "ye notice aaya hai kya karu", "can an NRI buy land in MP?": property, not staff.
  if (/स्टा(?:म्|ं)प|नोटिस|रजिस्ट्री|ज\u093c?मीन|मकान|प्लॉट|संपत्ति|टैक्स|(?<![a-z])(?:stamps?|notice|registry|registri|zam[ie]+n|jam[ie]+n|makaa?n|plots?|property|land|nri|tax|tds|patta|deed)(?![a-z])/i.test(s)) return false;
  // "aaj kitne customer aaye" is about customers, not staff attendance.
  if (/customer|कस्टमर|ग्राहक|grahak|party|पार्टी|client|क्लाइंट/i.test(s)) return false;
  if (ATT_WORDS.test(s)) {
    if (QUESTION.test(s) || ASKS.test(s)) return true;
    // "attendance", "हाज़िरी", "aaj ki attendance": a few words, nothing to do in them.
    return s.split(" ").length <= 4 && !DO_WORDS.test(s);
  }
  // "kis kis ne nahi lagai": for the owner, "लगाना" with किस / कौन is the attendance.
  if (MARKED.test(s) && QUESTION.test(s)) return true;
  return CAME.test(s) && QUESTION.test(s);
}

/**
 * A clear instruction to note work down: a due date, a mobile number or a "do this" verb. "पंजीयन करने हेतु", "draft
 * banane ke liye" only say what something is for ("... डीड का ड्राफ्ट है किसी के पास": 26-12-2026, noted as work).
 */
const DO_WORDS =
  /बनाना|बनानी|बनाओ|banana|banani|banao|करना|करनी|करवाना|करवानी|करो|karna|karni|karwana|karo|(?:बनाने|करने)\s*(?:है|हैं|होंगे|बाकी)(?![\u0900-\u097f])|(?<![a-z])(?:banane|karne)\s*(?:hai|hain|h|he|honge|baa?ki)(?![a-z])|भेजना|भेजनी|भेजो|bhejna|bhejni|bhejo|याद|yaad|remind|लाना|लाओ|lana|lao|देना|देनी|dena|deni|लेना|लेनी|lena|leni|जाना|jana|मिलना|milna|बुलाना|bulana|दर्ज|darj|note/i;
export function hasTaskInstruction(text: string, now: Date): boolean {
  if (DO_WORDS.test(norm(text))) return true;
  // A date alone does not make a question work: "aaj kitne customer aaye?" (आज) is still a question.
  if (parseDue(text, now) && !/(^|\s)(कितने|कितना|kitne|kitna|कौन|kaun|किस|kis|kisne|किसने|क्या|kya)(\s|$|\?)/i.test(norm(text))) return true;
  return /(?:\+?91[\s-]?)?[6-9](?:[\s-]?\d){9}/.test(norm(text));
}

/** "किसका ... ?" with nothing to do in it: answer or ask, never a task by itself. */
export const isQuestion = (text: string): boolean => QUESTION.test(norm(text));

/** An order to the office: "भेजो", "बना दो", "याद दिला देना" ("करोड़" and "kya karoon" are none). */
const ORDER =
  /(?:बनाओ|करो|करवाओ|भेजो|लाओ|बुलाओ)(?![\u0900-\u097f])|(?:बना|कर|करवा|भेज|ला|बुला|लिख)\s*(?:दो|देना|दीजि\S*)(?![\u0900-\u097f])|याद\s*(?:दिला|रख)|नोट\s*कर|दर्ज\s*कर|सौंप|(?<![a-z])(?:banao|karo|karwao|karvao|bhejo|lao|bulao)(?![a-z])|(?<![a-z])(?:bana|kar|karwa|karva|bhej|la|bula|likh)\s*(?:do|dena|dijiye|dijie)(?![a-z])|(?<![a-z])ya+d\s*(?:dila|rakh)|(?<![a-z])(?:remind|note\s*kar|darj\s*kar|assign)/i;
const ASKED =
  /[?？]|(?:कितन|कैस|सकत|मिलेग|लगेगा|लगता)|(?:बताओ|बताइए|बताएं|बताए|समझाओ|समझाइए)|(?<![a-z])(?:kitn[a-z]*|kaise|kese|kaisa|kaisi|sakt[aei]|skt[aei]|milega|milegi|lagega|lagta|batao|btao|bataiye|bataye|samjhao|samjhaiye|what|how|when|where|which|who|why|can|could|should|does|tell\s+me)(?![a-z])/i;
/** Asked around, without a question mark: "डीड का ड्राफ्ट है किसी के पास", "koi bata sakta hai", "jankari chahiye". */
const ASKED_AROUND =
  /किसी\s*(?:भी\s*)?(?:(?:भाई|सर|साथी|मित्र|वकील)\s*)?(?:के\s*पास|को\s*(?:पता|मालूम|जानकारी))|(?:कोई|कोइ)\s*(?:(?:भाई|सर|साथी|मित्र|वकील)\s*)?(?:बता|जानत)|जानकारी\s*(?:चाहिए|दें|दीजि|दे\s*दो)|(?<![a-z])(?:kisi\s*(?:bhi\s*)?(?:(?:bhai|sir|sathi)\s*)?(?:ke\s*pa+s+|ko\s*(?:pata|malu+m|maloom|jaa?nkari))|koi\s*(?:(?:bhai|sir|sathi)\s*)?(?:bata|jaanta|janta)[a-z]*|jaa?nkari\s*(?:chahiye|chaiye|de|dijiye)|any\s*(?:one|body)\s*(?:have|has|knows?))(?![a-z])/i;
export const asksAround = (text: string): boolean => ASKED_AROUND.test(norm(text));
/**
 * The owner asks something himself ("bete ko makan dena ho to kharcha?", "TDS kab katta hai", "tum kaun ho"):
 * for the assistant, not a task. An order, a mobile number or work with a day ("सोमवार तक बनानी है?") is work.
 */
export function isOwnersQuestion(text: string, now: Date): boolean {
  if (isSmallTalk(text) || isOwnersWork(text, now)) return false;
  return QUESTION.test(norm(text)) || ASKED.test(norm(text)) || asksAround(text);
}
/** A command, or something to note down for the office. */
export function isOwnersWork(text: string, now: Date): boolean {
  const s = norm(text);
  if (parseOwnerCommand(text, now) || isBulkCancel(text) || isTaskListQuery(text) || isAttendanceQuestion(text)) return true;
  if (ORDER.test(s) || /(?:\+?91[\s-]?)?(?<!\d)[6-9](?:[\s-]?\d){9}(?!\d)/.test(s)) return true;
  if (!parseDue(text, now)) return false;
  // A day in a question is no order: "kal office khula hai kya"; one with work in it is: "सोमवार तक बनानी है?".
  return DO_WORDS.test(s) || /तक(?![\u0900-\u097f])|(?<![a-z])tak(?![a-z])/i.test(s) || !(QUESTION.test(s) || ASKED.test(s));
}

export const TASK_OR_QUESTION = "यह काम दर्ज करूँ या सवाल का जवाब चाहिए? नंबर लिखें:\n1. काम दर्ज करें\n2. सवाल था";
export const QUESTION_HELP =
  'अभी मैं इन सवालों के जवाब दे सकता हूँ: आज की हाज़िरी ("हाज़िरी किसने नहीं लगाई", "कौन छुट्टी पर है") और काम की सूची ("काम")। बाकी के लिए ऐप देखें।';

/** Short help for the owner when a message is not a task. */
export const OWNER_WAITING = 'पिछला काम अभी पुष्टि के लिए बाकी है: "हाँ" / "बदलें" / "रद्द"';
export const OWNER_UNCLEAR =
  'यह समझ नहीं पाया। सवाल हो तो थोड़ा खोलकर लिखिए, जैसे: "ऑफिस का पता क्या है"। काम दर्ज कराना हो तो आगे "काम:" लगाइए। सारी सुविधाएँ देखने के लिए "मदद" लिखिए।';
export const OWNER_HELP =
  'नमस्ते! 🙏 कुछ भी पूछिए: कानून, टैक्स, खर्च, सरकारी काम। मेरा जवाब गलत लगे तो लिखें: "सही जवाब: ..."।\nनया काम लिखवाना हो तो लिखें या बोलें, जैसे: "रमेश शर्मा की रजिस्ट्री सोमवार तक"।\nसूची के लिए "काम", पूरा होने पर "3 हो गया", ग्राहक की तरह आज़माने के लिए "ग्राहक मोड" लिखें।\nआज बॉट पर किस-किस ने लिखा: "किसने मैसेज किया"। ग्राहकों के खुले सवाल: "सवाल", जवाब भेजने के लिए "जवाब 12 <जवाब>"। आज का सारांश: "सारांश", पूरे हफ़्ते का हिसाब: "हफ़्ते की रिपोर्ट"। ड्राफ्ट का शुल्क और किसका पैसा बाकी है: "ड्राफ्ट फीस"। कॉलोनी की बिक्री आधार / कागज़ की फ़ोटो से भरवानी हो तो पहले "कंपनी मोड" लिखें।';
