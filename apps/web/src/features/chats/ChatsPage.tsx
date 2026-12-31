import { useDeferredValue, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { bareSpot, WA_CHAT_SINCE, type WaChatKind, type WaChatLine, type WaChatPerson, type WaChatSince } from "@sampada/shared";
import { ArrowLeft, Ban, FileText, Image as ImageIcon, MapPin, MessageCircle, Mic, Phone, PhoneIncoming, Search, Store, UserRound } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import type { StringKey } from "../../i18n/strings";
import { useWaT, type WaT } from "../whatsapp/waI18n";
import { useChat, useChatList } from "./useChats";
import "./chats.css";

const IST = "Asia/Kolkata";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: IST }).toUpperCase();
const dayOf = (at: Date) => at.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: IST }).replace(/\//g, "-");
const phoneOf = (p: string) => (/^91\d{10}$/.test(p) ? `${p.slice(2, 7)} ${p.slice(7)}` : `+${p}`);
const dayWord = (iso: string, t: WaT) => {
  const day = dayOf(new Date(iso));
  if (day === dayOf(new Date())) return t("ctToday");
  return day === dayOf(new Date(Date.now() - 864e5)) ? t("ctYesterday") : day;
};
const ICON: Partial<Record<WaChatKind, typeof Mic>> = { image: ImageIcon, document: FileText, audio: Mic, location: MapPin };
const TAG_ICON = { provider: Store, call: PhoneIncoming, blocked: Ban };

/** Everybody who wrote to the bot, and what was said (OWNER / ADMIN). On a phone the list and the chat are a page each. */
export function ChatsPage() {
  const { t } = useWaT();
  const { phone = null } = useParams({ strict: false }) as { phone?: string };
  const [since, setSince] = useState<WaChatSince>("all");
  const [typed, setTyped] = useState("");
  const q = useDeferredValue(typed.trim());
  const list = useChatList(since, q);
  const counts = list.data?.pages[0]?.counts;
  const people = list.data?.pages.flatMap((p) => p.data) ?? [];
  return (
    <section className={`page chats${phone ? " chats--open" : ""}`}>
      <div className="chats-head">
        <h2 className="page-title">{t("ctTitle")}</h2>
        <div className="chats-tabs" role="group" aria-label={t("ctTitle")}>
          {WA_CHAT_SINCE.map((s) => (
            <button key={s} type="button" className={s === since ? "on" : ""} aria-pressed={s === since} onClick={() => setSince(s)}>
              {t(`ctSince_${s}` as StringKey)} <b>{counts ? counts[s] : "…"}</b>
            </button>
          ))}
        </div>
        <label className="chats-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" value={typed} placeholder={t("ctSearch")} aria-label={t("ctSearch")} onChange={(e) => setTyped(e.target.value)} />
        </label>
      </div>
      <div className="chats-box">
        <div className="chats-list">
          {list.isLoading && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="chats-wait" />)}
          {list.isError && <p className="modal-error chats-say">{t("ctLoadError")}</p>}
          {list.data && !people.length && <p className="chats-say">{q ? t("ctNotFound") : t(`ctNobody_${since}` as StringKey)}</p>}
          {people.map((p) => (
            <Row key={p.phone} p={p} open={p.phone === phone} t={t} />
          ))}
          {list.hasNextPage && (
            <button type="button" className="doc-btn chats-more" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
              {t("ctMore")}
            </button>
          )}
        </div>
        {phone ? <Chat key={phone} phone={phone} t={t} /> : <div className="chats-none">{t("ctPick")}</div>}
      </div>
    </section>
  );
}

function Tags({ p, t }: { p: WaChatPerson; t: WaT }) {
  return p.tags.map((k) => {
    const Icon = TAG_ICON[k];
    return (
      <span key={k} className={`chats-tag chats-tag--${k}`}>
        <Icon size={12} aria-hidden="true" /> {t(`ctTag_${k}` as StringKey)}
      </span>
    );
  });
}

function Row({ p, open, t }: { p: WaChatPerson; open: boolean; t: WaT }) {
  const today = dayWord(p.lastAt, t) === t("ctToday");
  const Icon = p.lastKind ? ICON[p.lastKind] : undefined;
  const words = (p.lastText && !bareSpot(p.lastText) && p.lastText.replace(/\s+/g, " ")) || (p.lastKind && p.lastKind !== "text" ? t(`ctKind_${p.lastKind}` as StringKey) : "");
  return (
    <Link to="/chats/$phone" params={{ phone: p.phone }} className={`chats-row${open ? " on" : ""}${p.unread ? " new" : ""}`}>
      <span className="chats-face" aria-hidden="true">
        {p.name && /\p{L}/u.test(p.name) ? p.name.match(/\p{L}\p{M}*/u)![0].toUpperCase() : <UserRound size={18} />}
      </span>
      <span className="chats-who">
        <span className="chats-name">{p.name ?? phoneOf(p.phone)}</span>
        <time dateTime={p.lastAt}>{today ? clock(p.lastAt) : dayWord(p.lastAt, t)}</time>
      </span>
      <span className="chats-last">
        {Icon && <Icon size={14} aria-hidden="true" />}
        <span>{words || t("ctOld")}</span>
      </span>
      <span className="chats-meta">
        {p.name && <span>{phoneOf(p.phone)}</span>}
        <Tags p={p} t={t} />
        {p.requestRef && <span className="chats-tag">{t("ctRequest", { ref: p.requestRef })}</span>}
      </span>
    </Link>
  );
}

function Chat({ phone, t }: { phone: string; t: WaT }) {
  const navigate = useNavigate();
  const q = useChat(phone);
  const pages = q.data?.pages ?? [];
  const person = pages[0]?.person;
  const lines = [...pages].reverse().flatMap((p) => p.data);
  const last = lines.at(-1)?.id;
  const end = useRef<HTMLDivElement>(null);
  // The latest is what he wants to see: down there on opening, and whenever something new comes.
  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [last]);
  return (
    <div className="chats-one">
      <header>
        <button type="button" className="chats-back" onClick={() => navigate({ to: "/chats" })} aria-label={t("ctBack")}>
          <ArrowLeft size={20} />
        </button>
        <div className="chats-title">
          <b>{person?.name ?? phoneOf(phone)}</b>
          <span className="chats-meta">
            {person?.name && <span>{phoneOf(phone)}</span>}
            {person && <Tags p={person} t={t} />}
            {person?.requestId && (
              <Link to="/whatsapp-requests/$id" params={{ id: person.requestId }}>
                {t("ctRequest", { ref: person.requestRef ?? "" })}
              </Link>
            )}
          </span>
        </div>
        <a className="doc-btn" href={`tel:+${phone}`} aria-label={t("ctCall")}>
          <Phone size={15} aria-hidden="true" /> <span>{t("ctCall")}</span>
        </a>
        <a className="doc-btn" href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" aria-label={t("ctWrite")}>
          <MessageCircle size={15} aria-hidden="true" /> <span>{t("ctWrite")}</span>
        </a>
      </header>
      <div className="chats-lines">
        {q.isLoading && <Skeleton className="chats-wait" />}
        {q.isError && !person && <p className="modal-error chats-say">{t("ctLoadError")}</p>}
        {q.hasNextPage && (
          <button type="button" className="doc-btn chats-more" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
            {t("ctOlder")}
          </button>
        )}
        {person && !lines.length && <p className="chats-say">{t("ctNoWords")}</p>}
        {lines.map((m, i) => (
          <Line key={m.id} m={m} day={!i || dayOf(new Date(lines[i - 1]!.at)) !== dayOf(new Date(m.at)) ? dayWord(m.at, t) : null} t={t} />
        ))}
        {!!lines.length && <p className="chats-kept">{t("ctKept", { n: pages[0]!.days })}</p>}
        <div ref={end} />
      </div>
    </div>
  );
}

/** *words* are bold in WhatsApp. */
const bold = (text: string) => text.split(/\*([^*\n]+)\*/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));

/** The bot's long answers are cut short: what the customer wrote is what one looks for. */
const LONG = 260;

function Line({ m, day, t }: { m: WaChatLine; day: string | null; t: WaT }) {
  const [all, setAll] = useState(false);
  const long = m.out && (m.text.length > LONG || m.text.split("\n").length > 7);
  const Icon = ICON[m.kind];
  const at = m.kind === "location" && bareSpot(m.text) ? m.text : null;
  return (
    <>
      {day && <div className="chats-day">{day}</div>}
      <div className={`chats-line${m.out ? " out" : ""}`}>
        {m.kind !== "text" && (
          <span className="chats-kind">
            {Icon && <Icon size={14} aria-hidden="true" />} {t(`ctKind_${m.kind}` as StringKey)}
          </span>
        )}
        {at ? (
          <a href={`https://www.google.com/maps?q=${encodeURIComponent(at)}`} target="_blank" rel="noreferrer">
            {t("ctMap")}
          </a>
        ) : (
          m.text && <span className={long && !all ? "chats-text cut" : "chats-text"}>{bold(m.text)}</span>
        )}
        {long && (
          <button type="button" onClick={() => setAll((a) => !a)}>
            {t(all ? "ctLess" : "ctFull")}
          </button>
        )}
        <time dateTime={m.at}>{clock(m.at)}</time>
      </div>
    </>
  );
}
