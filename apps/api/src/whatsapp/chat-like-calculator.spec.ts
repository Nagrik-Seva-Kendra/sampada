/**
 * Hundreds of made-up conversations, answered in different words, against the
 * office calculator: value, stamp and registration must be the same to the rupee
 * for every document and every kind of property.
 */
import { DEFAULT_OFFICE_FEES } from "@sampada/shared";
import { expect, it } from "vitest";
import { type GuideState, guideNext, guideReply } from "./guideline-chat.js";
import { agriValue, buildingValue, COMMERCIAL_FLAT_FACTORS, detectZoneType, divertedValue, flatValue, isNigamArea, netRates, plotAreaToSqm, plotValue, rupees, stampDuty } from "./guideline/calculator.js";
import { ALL_DISTRICTS, districtRows } from "./guideline/districts.js";

/** The same "random" conversations at every run. */
let seed = 20261224;
const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const int = (a: number, b: number) => a + Math.floor(random() * (b - a + 1));
const pick = <T,>(a: readonly T[]): T => a[int(0, a.length - 1)]!;
const digits = (n: number) => (random() < 0.3 ? String(n).replace(/\d/g, (d) => "०१२३४५६७८९"[Number(d)]!) : String(n));
const yesNo = (v: boolean) => pick(v ? ["1", "हाँ", "haan", "1."] : ["2", "नहीं", "nahi", "२"]);

const KINDS = ["plotRes", "plotCom", "plotInd", "house", "mixed", "shop", "flat", "flatCom", "agri"] as const;
function property() {
  for (;;) {
    const district = pick(ALL_DISTRICTS).key;
    const entry = pick(districtRows(district));
    const zone = detectZoneType(entry);
    const kind = pick(KINDS);
    const nr = netRates(entry);
    const rate = { plotRes: entry.pr, plotCom: entry.pc, plotInd: entry.pi, house: nr.rcc, mixed: nr.shop && nr.rcc, shop: nr.shop, flat: entry.multi_res || nr.rcc, flatCom: entry.multi_com, agri: entry.agri_irr }[kind];
    if (zone && rate > 0) return { district, entry, zone, kind };
  }
}

it("answers typed in the chat cost what the office calculator says", () => {
  const upRupee = (v: number) => Math.ceil(Math.round(v * 100) / 100);
  for (let n = 0; n < 700; n++) {
    const { district, entry, zone, kind } = property();
    const deed = pick([null, null, "gift", "release", "lease"] as const);
    const unit = pick(["sqft", "sqm"] as const);
    const size = unit === "sqft" ? int(150, 9000) : int(15, 900);
    const [corner, foundation, kin, lift, irrigated] = [random() < 0.4, random() < 0.4, random() < 0.5, random() < 0.5, random() < 0.6];
    const road = pick([0, 0, 20, 50, 100]);
    const floors = Array.from({ length: int(1, 4) }, () => ({ area: int(20, 2500), age: pick([0, 5, 12, 20, 25, 30, 41, 55]) }));
    const oneAge = random() < 0.5;
    if (oneAge) for (const f of floors) f.age = floors[0]!.age;
    const level = int(0, 3);
    const spot = pick(["ground", "mezzanine", "first", "second", "thirdUp"] as const);
    const hectares = pick([int(1, 60) / 1000, int(1, 300) / 100]);
    const diverted = pick(["no", "no", "res", "com", "ind"] as const);
    const [sellers, buyers] = [pick([1, 1, 2, 3]), pick([1, 1, 2])];
    const deal = random() < 0.4 ? int(1, 900) * 100_000 : 0;
    const lease = { years: int(1, 35), rent: int(1, 90) * 500, rise: pick([0, 0, 5, 10]), every: pick([1, 2, 3]) };

    const answers: Record<string, () => string> = {
      TYPE: () => ({ plotRes: pick(["1", "खाली प्लॉट"]), plotCom: "2", plotInd: "7", house: pick(["3", "मकान"]), mixed: "3", shop: pick(["4", "दुकान"]), flat: pick(["5", "फ्लैट"]), flatCom: "5", agri: pick(["6", "खेती की ज़मीन"]) })[kind],
      AREA: () => `${digits(size)} ${unit === "sqft" ? pick(["वर्गफुट", "sqft", "sq ft", "फुट"]) : pick(["वर्गमीटर", "sqm", "square meter"])}`,
      CORNER: () => yesNo(corner),
      BOUNDARY: () => yesNo(foundation),
      LIFT: () => yesNo(lift),
      ROAD: () => pick({ 0: ["1", "सामान्य सड़क"], 20: ["2", "ज़िला मार्ग"], 50: ["3", "SH", "राज्य मार्ग"], 100: ["4", "NH", "नेशनल हाईवे"] }[road]!),
      KIN: () => pick(kin ? ["1", "बेटे को", "patni ko", "bahu ke naam", "khoon ka rishta"] : ["2", "किसी और को", "भतीजे को", "bhai ke bete ko"]),
      AMOUNT: () => (deal ? pick([`${deal / 1e5} लाख`, `${deal / 1e5} lakh`, String(deal)]) : pick(["नहीं", "nahi"])),
      BUILD_KIND: () => (kind === "mixed" ? pick(["5", "नीचे दुकान ऊपर मकान"]) : pick(["1", kind === "shop" ? "दुकान" : "RCC"])),
      FLOORS: () => `${floors.map((f) => digits(f.area)).join(", ")} ${unit === "sqft" ? "वर्गफुट" : "वर्गमीटर"}`,
      AGE: () => (oneAge ? digits(floors[0]!.age) : floors.map((f) => digits(f.age)).join(", ")),
      FLAT_USE: () => (kind === "flatCom" ? "2" : "1"),
      FLOOR: () => (kind === "flatCom" ? { ground: "0", mezzanine: "M", first: "1", second: "2", thirdUp: "3" }[spot] : pick([String(level), level ? `${level} मंज़िल` : "भूतल"])),
      AGRI_AREA: () => `${digits(hectares)} ${pick(["हेक्टेयर", "hectare"])}`,
      DIVERTED: () => ({ no: "1", res: "2", com: "3", ind: "4" })[diverted],
      IRRIGATED: () => pick(irrigated ? ["1", "सिंचित"] : ["2", "असिंचित"]),
      PARTIES: () => `${sellers} ${buyers}`,
      LEASE_TIME: () => pick([`${lease.years} साल`, `${lease.years} saal`]),
      LEASE_RENT: () => `${pick([String(lease.rent), `${lease.rent} महीना`, `₹${lease.rent.toLocaleString("en-IN")}`])}${lease.rise ? `, हर ${lease.every > 1 ? `${lease.every} ` : ""}साल ${lease.rise}% बढ़ेगा` : ""}`,
    };
    const start: GuideState = { mode: "guide", step: "NAME", amount: null, forCost: true, district, sno: entry.sno, deed };
    const asked = new Set<string>();
    let t = guideNext(start, DEFAULT_OFFICE_FEES);
    while (t.state && asked.size < 20 && !asked.has(t.state.step)) {
      asked.add(t.state.step);
      t = guideReply(t.state, answers[t.state.step]!(), DEFAULT_OFFICE_FEES);
    }
    const where = `${district} ${entry.sno} ${kind} ${deed ?? "sale"} (${[...asked].join(" ")})`;
    expect(t.outcome, where).toBe("answered");

    // The same property in the calculator; a question that was not asked has its normal answer.
    const areaSqm = plotAreaToSqm(size, unit);
    const roadPct = asked.has("ROAD") ? road : 0;
    const parties = asked.has("PARTIES") ? { sellers, buyers } : { sellers: 1, buyers: 1 };
    const farm = { entry, areaSqm: hectares * 10_000, zone, roadPct, ...parties };
    const raw =
      kind === "agri"
        ? diverted === "no" ? agriValue({ ...farm, irrigated: asked.has("IRRIGATED") ? irrigated : true }).total : divertedValue({ ...farm, use: diverted }).total
        : kind === "flat" ? flatValue({ entry, areaSqm, commercial: false, floorIdx: level, lift }).value
        : kind === "flatCom" ? flatValue({ entry, areaSqm, commercial: true, commercialFloorFactor: COMMERCIAL_FLAT_FACTORS[spot] }).value
        : kind === "house" || kind === "shop" || kind === "mixed"
          ? buildingValue({ entry, plotSqm: areaSqm, corner, roadPct, rescom: kind !== "house", floors: floors.map((f, i) => ({ age: f.age, parts: { [kind === "shop" || (kind === "mixed" && i === 0) ? "shop" : "rcc"]: plotAreaToSqm(f.area, unit) } })) }).total
          : plotValue({ entry, areaSqm, use: kind === "plotCom" ? "com" : kind === "plotInd" ? "ind" : "res", roadPct, corner, foundation }).value;
    const value = rupees(raw);
    const sale = stampDuty(raw, entry, deal);
    let man = sale.male.stampDuty + sale.male.registration;
    let woman = sale.female.stampDuty + sale.female.registration;
    if (deed === "gift") {
      const govt = upRupee(value * (kin ? 0.025 : 0.05));
      man = govt + (isNigamArea(entry) ? upRupee(value * 0.03) : 0) + upRupee(value * 0.01) + upRupee(govt * 0.1) + upRupee(value * (kin ? 0.008 : 0.03));
    }
    if (deed === "release") man = Math.max(1000, upRupee(value * (kin ? 0.005 : 0.05))) + upRupee(value * 0.008);
    if (deed === "lease") {
      const months = lease.years * 12;
      let rent = 0;
      for (let m = 0; m < months; m++) rent += lease.rent * (1 + lease.rise / 100) ** Math.floor(Math.floor(m / 12) / (lease.rise ? lease.every : 1));
      const pct = months <= 60 ? 0.1 : months <= 120 ? 0.5 : months <= 240 ? 1 : months < 360 ? 2 : 5;
      const govt = Math.max(500, upRupee((Math.max(upRupee(rent / lease.years), value) * pct) / 100));
      man = govt + (pct === 5 ? upRupee(govt * 0.1) : 0) + Math.max(1000, upRupee(govt * 0.75));
    }
    if (deed) woman = man;
    expect(t.sum, where).toMatchObject({ value, total: man, woman });
    const money = (v: number) => `₹${v.toLocaleString("en-IN")}`;
    expect(t.replies.at(-1), where).toContain(deed ? `*कुल सरकारी खर्च: ${money(man)}*` : `पुरुष ${money(man)} · महिला ${money(woman)}`);
  }
}, 60_000);
