/**
 * The calculator app and this bot joined: the app's WhatsApp button writes a
 * readable message and one code line ("हिसाब नंबर: NSK-gwalior-844-k3x-SP-a1500f-c-r100-jb-z7q").
 * The bot reads the same place and answers from it, works the cost out again
 * itself (the code carries no amounts of duty) and asks only for the papers.
 * The page writes the code (its own copy of `appCode`); a code that does not add
 * up -- cut, edited, or of another year's rates -- is ignored and the words are
 * read as usual. Pure (app-link.spec.ts).
 *
 *   NSK-<district>-<row>-<rates check>-<deed><kind>-<facts...>-z<check>
 *   deed  S sale, G gift, R release, L lease;  kind  P plot, H house, F flat, A farm
 *   a1500f area (f sq ft, m sq m, h hectare)   uc / ui commercial / industrial plot
 *   c corner   n foundation   r20 r50 r100 road   x shop below the home
 *   w20s900r300 one floor, ground first: 20 years, shop 900 + RCC 300 (r b t k s o g)
 *   l2 flat's floor   e lift   mg mm m1 m2 m3 commercial flat   y / q irrigated / not
 *   vr vc vi diverted   s2 sellers   b2 buyers   jm jw jb the name   d2500000 deal
 *   kf / ko family / other   t60 months   i10000 rent   p5 rise %   o2 every 2 years
 *   Without a property: NSK-loan-h-d2500000-z.. (h b EM home / business, m mortgage, n nagar nigam,
 *   p v with possession in a city / village), NSK-will-z.., NSK-rec-z.., NSK-coown-z..
 */
import type { BuildingFloor, ConstructionKind, GuidelineEntry } from "./guideline/calculator.js";
import { plotAreaToSqm } from "./guideline/calculator.js";
import type { LoanDeed } from "./guideline/deed-duty.js";
import { districtByKey, districtRows } from "./guideline/districts.js";
import type { GuideDeed, GuideState, GuideType } from "./guideline-chat.js";

const base36 = (n: number, len: number) => n.toString(36).padStart(len, "0");
/** The rates of the row, so a code of other rates (another year, another order) is not taken for this place. */
export const rateCheck = (e: Pick<GuidelineEntry, "pr" | "pc" | "brt" | "multi_res" | "agri_irr" | "agri_unirr">, row: number): string =>
  base36(Math.round(e.pr * 3 + e.pc * 5 + e.brt * 7 + e.multi_res * 11 + e.agri_irr * 13 + e.agri_unirr * 17 + row * 19) % 46656, 3);
export function codeCheck(code: string): string {
  let h = 7;
  for (const c of code) h = (h * 31 + c.charCodeAt(0)) % 1296;
  return base36(h, 2);
}

export type AppMessage =
  | { kind: "property"; state: GuideState; entry: GuidelineEntry }
  | { kind: "loan"; deed: LoanDeed; amount: number; urban: boolean | null }
  | { kind: "will" | "reconveyance" | "coownership" };

const LOANS: Record<string, LoanDeed> = { h: "emHome", b: "emBusiness", m: "mortgage", p: "mortgagePossession", v: "mortgagePossession", n: "nagarNigam" };
const KINDS: Record<string, ConstructionKind> = { r: "rcc", b: "rbc", t: "tin", k: "kac", s: "shop", o: "office", g: "godown" };
const CODE = /(NSK(?:-[A-Za-z0-9.]+)+?)-z([0-9a-z]{2})(?![A-Za-z0-9-])/;

export function readAppMessage(text: string): AppMessage | null {
  const m = CODE.exec(text);
  if (!m || codeCheck(m[1]!) !== m[2]) return null;
  const [, place, ...rest] = m[1]!.split("-");
  if (place === "will") return { kind: "will" };
  if (place === "rec") return { kind: "reconveyance" };
  if (place === "coown") return { kind: "coownership" };
  if (place === "loan") {
    const deed = LOANS[rest[0] ?? ""];
    const amount = Number(/^d(\d+)$/.exec(rest[1] ?? "")?.[1]);
    return deed && amount > 0 ? { kind: "loan", deed, amount, urban: deed === "mortgagePossession" ? rest[0] === "p" : null } : null;
  }
  const [row, check, what, ...facts] = rest;
  if (!districtByKey(place)) return null;
  const entry = districtRows(place)[Number(row)];
  if (!entry || rateCheck(entry, Number(row)) !== check) return null;
  const state = stateOf(what ?? "", facts);
  return state ? { kind: "property", entry, state: { ...state, district: place!, sno: entry.sno } } : null;
}

function stateOf(what: string, facts: string[]): GuideState | null {
  const k = /^([SGRL])([PHFA])$/.exec(what);
  if (!k) return null;
  const deed = ({ S: null, G: "gift", R: "release", L: "lease" } as Record<string, GuideDeed | null>)[k[1]!]!;
  const kind = k[2]!;
  const has = (t: string) => facts.includes(t);
  const val = (re: RegExp) => facts.map((f) => re.exec(f)).find(Boolean) ?? null;
  const num = (re: RegExp) => { const x = val(re); return x ? Number(x[1]) : null; };
  const a = val(/^a(\d+(?:\.\d+)?)([fmh])$/);
  if (!a) return null;
  const size = Number(a[1]);
  const unit: "sqft" | "sqm" = a[2] === "m" ? "sqm" : "sqft";
  const type: GuideType = kind === "P" ? (has("uc") ? "plotCom" : has("ui") ? "plotInd" : "plotRes") : kind === "H" ? "house" : kind === "F" ? "flat" : "agri";
  const g: GuideState = { mode: "guide", step: "NAME", amount: num(/^d(\d+)$/), amountAsked: true, forCost: true, type, deed };
  g.buyer = has("jw") ? "woman" : has("jb") ? "both" : has("jm") ? "man" : null;
  g.roadPct = num(/^r(20|50|100)$/) ?? 0; // as chosen in the app, whatever the row's name says
  if (kind === "A") {
    if (a[2] !== "h") return null;
    g.agriArea = { value: size, unit: "hect" };
    g.diverted = has("vr") ? "res" : has("vc") ? "com" : has("vi") ? "ind" : "no";
    g.irrigated = !has("q");
    g.parties = { sellers: num(/^s(\d{1,2})$/) ?? 1, buyers: num(/^b(\d{1,2})$/) ?? 1 };
  } else {
    if (a[2] === "h" || (!size && kind !== "H")) return null;
    g.area = { value: size, unit };
    g.corner = has("c");
    g.boundary = has("n");
  }
  if (kind === "H") {
    const floors = facts.map((f) => /^w(\d{1,3})((?:[rbtksog]\d+(?:\.\d+)?)+)$/.exec(f)).filter((x) => x !== null);
    if (!floors.length || floors.length > 10) return null;
    g.mixed = has("x") || null;
    g.plan = floors.map((x): BuildingFloor => {
      const parts: BuildingFloor["parts"] = {};
      for (const [, c, n] of x[2]!.matchAll(/([rbtksog])(\d+(?:\.\d+)?)/g)) parts[KINDS[c!]!] = (parts[KINDS[c!]!] ?? 0) + plotAreaToSqm(Number(n), unit);
      return { age: Number(x[1]), parts };
    });
  }
  if (kind === "F") {
    const shop = val(/^m([gm123])$/);
    g.flatCom = !!shop;
    g.floor = shop ? ({ g: 0, m: -1, 1: 1, 2: 2, 3: 3 } as Record<string, number>)[shop[1]!]! : (num(/^l([0-3])$/) ?? 0);
    g.lift = has("e");
  }
  if (deed === "gift" || deed === "release") g.kin = !has("ko");
  if (deed === "lease") {
    const months = num(/^t(\d{1,5})$/);
    const rent = num(/^i(\d+(?:\.\d+)?)$/);
    if (!months || (!rent && months >= 12)) return null;
    g.lease = { months, rent: rent ?? 0, risePct: num(/^p(\d+(?:\.\d+)?)$/) ?? 0, riseEvery: num(/^o(\d{1,2})$/) ?? 1 };
  }
  return g;
}
