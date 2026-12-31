import { ConflictException, Injectable, Logger, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { WA_OFFICE_TALK_HOURS, WA_TEMPLATES, type WaChatLine, type WaChatReplyInput } from "@sampada/shared";
import { PrismaService } from "../prisma/prisma.service.js";
import { lastWords, phoneHi } from "./chat-log.js";
import { ChatLogService } from "./chat-log.service.js";
import { ownerNumbers } from "./owner-assistant.service.js";
import { reasonFor, WaOutboxService, WINDOW_MS } from "./wa-outbox.service.js";
import { graphBase, maskPhone } from "./webhook-diagnostics.js";

const CLOSED = "WhatsApp का नियम: ग्राहक के आख़िरी संदेश के 24 घंटे बाद यहाँ से नहीं लिख सकते।";
const TALK_MS = WA_OFFICE_TALK_HOURS * 3600_000;
/** An open chat is read again every ten seconds: whoever looked so lately is looking at it now. */
const LOOKING_MS = 30_000;
const SAME_PRESS_MS = 10 * 60_000;
const FILE_MAX = 30 * 1024 * 1024;
/** What the page may show. Anything else is only saved: a page or a drawing sent by a stranger must not run on our site. */
const SHOWN = /^(?:image\/(?:jpeg|png|webp)|application\/pdf|audio\/[a-z0-9.+-]+|video\/(?:mp4|3gpp))$/;

/**
 * The page "WhatsApp chats": the office answers a customer from the bot's own number. For two hours after each of its
 * messages the bot leaves him to the office; what he writes meanwhile is told to the owner once, unless the chat is open on
 * somebody's screen. Logs carry no numbers and no words.
 */
@Injectable()
export class ChatReplyService {
  private readonly log = new Logger("ChatReply");

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: WaOutboxService,
    private readonly chats: ChatLogService,
  ) {}

  /** Till when the bot leaves this customer to the office; null = the bot answers him. */
  async quietTill(phone: string, now = new Date()): Promise<Date | null> {
    const c = await this.prisma.waContact.findUnique({ where: { phone } }).catch(() => null);
    return c?.officeUntil && c.officeUntil > now ? c.officeUntil : null;
  }

  // ---------- the office writes ----------
  /** By the key of one press: asked for again (a slow network), the message does not go twice. */
  private readonly pressed = new Map<string, { at: number; line: Promise<WaChatLine> }>();

  async reply(phone: string, userId: string, input: WaChatReplyInput): Promise<WaChatLine> {
    for (const [k, v] of this.pressed) if (Date.now() - v.at > SAME_PRESS_MS) this.pressed.delete(k);
    const press = `${phone} ${input.key}`;
    const before = this.pressed.get(press);
    if (before) return before.line;
    const line = this.write(phone, userId, input.text);
    this.pressed.set(press, { at: Date.now(), line });
    line.catch(() => this.pressed.delete(press)); // it did not go: the same press may be tried again
    return line;
  }

  private async write(phone: string, userId: string, text: string): Promise<WaChatLine> {
    const c = await this.chats.customer(phone);
    if (!c) throw new NotFoundException("यह बातचीत नहीं मिली।");
    const now = Date.now();
    const quietBefore: Date | null = c.officeUntil ?? null;
    if (now - c.lastInboundAt.getTime() >= WINDOW_MS) throw new ConflictException(CLOSED);
    const who = await this.prisma.user.findUnique({ where: { id: userId }, select: { fname: true, lname: true } }).catch(() => null);
    // The bot falls silent first, so that an answer of his does not meet both.
    await this.prisma.waContact.updateMany({ where: { phone }, data: { officeUntil: new Date(now + TALK_MS) } });
    const r = await this.outbox.post(phone, { type: "text", text: { body: text } }, true);
    if (!r.ok) {
      await this.prisma.waContact.updateMany({ where: { phone }, data: { officeUntil: quietBefore } });
      this.log.warn(`office's message to ${maskPhone(phone)} not sent: code=${r.code ?? "-"}`);
      throw r.code === 131047 ? new ConflictException(CLOSED) : new UnprocessableEntityException(reasonFor(r.code, "text"));
    }
    const line = await this.chats.wrote(phone, text, r.wamid ?? `office-${now}`, [who?.fname, who?.lname].filter(Boolean).join(" ").trim() || "ऑफिस");
    // Read, and no longer in need of a reminder to begin his work (lead-nudge.service.ts).
    await this.prisma.waContact.updateMany({ where: { phone }, data: { seenAt: new Date(now), leadAt: null, leadKind: null } }).catch(() => undefined);
    void this.ticks(phone);
    this.log.log(`office wrote to ${maskPhone(phone)}`);
    return line;
  }

  /** The office is done with him: the bot answers again. */
  async botOn(phone: string): Promise<void> {
    if (!(await this.chats.customer(phone))) throw new NotFoundException("यह बातचीत नहीं मिली।");
    await this.prisma.waContact.updateMany({ where: { phone }, data: { officeUntil: null } });
  }

  /** The last of his messages that got its blue ticks from here. */
  private readonly ticked = new Map<string, string>();
  /** Somebody of the office has read it. While the bot answers it sets them itself. */
  async ticks(phone: string): Promise<void> {
    const last = (await this.prisma.waChatMessage.findMany({ where: { phone, out: false }, orderBy: { createdAt: "desc" }, take: 1 }).catch(() => []))[0];
    if (!last || this.ticked.get(phone) === last.id) return;
    this.ticked.set(phone, last.id);
    await this.outbox.read(last.id);
  }

  /** WhatsApp says how far a message of the office has come. Out of order it never goes back. */
  async status(st: any): Promise<void> {
    const before: Record<string, string[]> = { delivered: ["sent"], read: ["sent", "delivered"], failed: ["sent", "delivered"] };
    const from = before[String(st?.status ?? "")];
    if (from && st.id) await this.prisma.waChatMessage.updateMany({ where: { id: String(st.id), state: { in: from } }, data: { state: st.status } });
  }

  // ---------- the customer writes meanwhile ----------
  private readonly told = new Map<string, number>();

  /** He has written while the bot is silent: the owner hears of it, once until somebody has looked. */
  async wroteBack(phone: string, now = Date.now()): Promise<void> {
    const c = await this.chats.customer(phone);
    if (!c) return;
    const seen = c.seenAt?.getTime() ?? 0;
    if (now - seen < LOOKING_MS || (this.told.get(phone) ?? 0) > seen) return;
    this.told.set(phone, now);
    const p = await this.chats.person(phone);
    if (!p) return;
    const who = `${p.name ? `${p.name.replace(/\s+/g, " ").slice(0, 40)} ` : ""}(${phoneHi(phone)})`;
    const said = [...lastWords(p)].slice(0, 160).join("");
    const link = `${(process.env.WA_APP_URL || "https://app.nsk.mpe-registry.com").replace(/\/+$/, "")}/chats/${phone}`;
    const text = `💬 ${who} ने जवाब लिखा${said ? `:\n"${said}"` : "।"}\n\nबॉट अभी इनसे बात नहीं कर रहा। यहाँ से जवाब दीजिए:\n${link}`;
    for (const to of ownerNumbers()) {
      await this.outbox
        .deliverDirect(to, text, { name: WA_TEMPLATES.staffNotice.name, language: WA_TEMPLATES.staffNotice.language, params: ["जी", "WhatsApp चैट", `${who} ने जवाब लिखा है, ऑफिस साइट पर देखिए`] })
        .catch(() => undefined);
    }
  }

  /**
   * His photo, file or voice note, fetched from WhatsApp at this moment and kept nowhere here. null = there is none, or
   * WhatsApp no longer has it (it goes there after some days).
   */
  async file(phone: string, id: string): Promise<{ buf: Buffer; mime: string } | null> {
    const line = (await this.chats.customer(phone)) && (await this.prisma.waChatMessage.findUnique({ where: { id } }));
    if (!line || line.phone !== phone || line.out || !line.mediaId) return null;
    const auth = { Authorization: `Bearer ${process.env.WA_ACCESS_TOKEN}` };
    const meta: any = await fetch(`${graphBase()}/${line.mediaId}`, { headers: auth })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (!meta?.url) return null;
    if (Number(meta.file_size ?? 0) > FILE_MAX) throw new UnprocessableEntityException("फ़ाइल बहुत बड़ी है, यहाँ नहीं खुल सकती।");
    const got = await fetch(meta.url, { headers: auth }).catch(() => null);
    if (!got?.ok) return null;
    const type = String(meta.mime_type ?? "").split(";")[0]!.trim().toLowerCase();
    this.log.log(`office opened a file of ${maskPhone(phone)}`);
    return { buf: Buffer.from(await got.arrayBuffer()), mime: SHOWN.test(type) ? type : "application/octet-stream" };
  }
}
