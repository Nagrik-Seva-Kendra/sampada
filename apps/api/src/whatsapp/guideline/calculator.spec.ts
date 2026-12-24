import { describe, expect, it } from "vitest";
import {
  GUIDELINE_DATA,
  agriAreaToSqm,
  agriValue,
  conveyanceParts,
  detectZoneType,
  divertedValue,
  plotAreaToSqm,
  plotValue,
  saleFee,
  stampDuty,
} from "./calculator.js";

/**
 * Golden values produced by running the office HTML calculator
 * (MP_Guideline_Calculator_2026-27.html, calc()) with the same inputs.
 * The port was additionally fuzz-compared against it on 640 random cases (0 mismatches).
 */
const GOLDEN = [
  {
    "name": "plot res 1500 sqft सालूपुरा (रोड से अन्दर)",
    "input": {
      "kind": "plot",
      "sno": 1063,
      "area": 1500,
      "unit": "sqft",
      "use": "res",
      "road": 0
    },
    "expectedTotal": 1741931,
    "expectedMaleTotal": 217743
  },
  {
    "name": "plot com 200 sqm A.B. road +corner",
    "input": {
      "kind": "plot",
      "sno": 2,
      "area": 200,
      "unit": "sqm",
      "use": "com",
      "road": 20,
      "corner": true
    },
    "expectedTotal": 15840000,
    "expectedMaleTotal": 1980000
  },
  {
    "name": "plot res gramin with consideration above guideline",
    "input": {
      "kind": "plot",
      "sno": 2232,
      "area": 300,
      "unit": "sqm",
      "use": "res",
      "road": 0,
      "consideration": 900000
    },
    "expectedTotal": 450000,
    "expectedMaleTotal": 52200
  },
  {
    "name": "agri nigam1 irrigated 0.5035 ha सालूपुरा",
    "input": {
      "kind": "agri",
      "sno": 1063,
      "area": 0.5035,
      "unit": "hect",
      "irrigated": true,
      "zone": "nigam1"
    },
    "expectedTotal": 18642800,
    "expectedMaleTotal": 2330350
  },
  {
    "name": "agri gramin unirrigated 1.2 ha",
    "input": {
      "kind": "agri",
      "sno": 2227,
      "area": 1.2,
      "unit": "hect",
      "irrigated": false,
      "zone": "gramin"
    },
    "expectedTotal": 864000,
    "expectedMaleTotal": 82080
  },
  {
    "name": "agri gramin small plot 0.025 ha (SAMPADA slabs: 120 @100%, 90 @80%, 40 @60%)",
    "input": {
      "kind": "agri",
      "sno": 2227,
      "area": 0.025,
      "unit": "hect",
      "irrigated": true,
      "zone": "gramin"
    },
    "expectedTotal": 259200,
    "expectedMaleTotal": 24624
  },
  {
    "name": "agri parishad 2 sellers 2000 sqm road 20",
    "input": {
      "kind": "agri",
      "sno": 2230,
      "area": 2000,
      "unit": "sqm",
      "irrigated": true,
      "zone": "parishad",
      "road": 20,
      "sellers": 2
    },
    "expectedTotal": 1046880,
    "expectedMaleTotal": 99455
  },
  {
    "name": "diverted res nigam1 2500 sqm",
    "input": {
      "kind": "diverted",
      "sno": 1063,
      "area": 2500,
      "unit": "sqm",
      "use": "res",
      "zone": "nigam1"
    },
    "expectedTotal": 14930000,
    "expectedMaleTotal": 1866250
  },
  {
    "name": "diverted com gramin 0.1 ha (SAMPADA: from 0.03 ha all at 1.5 × agri)",
    "input": {
      "kind": "diverted",
      "sno": 2232,
      "area": 0.1,
      "unit": "hect",
      "use": "com",
      "zone": "gramin"
    },
    "expectedTotal": 225000,
    "expectedMaleTotal": 21375
  }
] as const;

const bySno = (sno: number) => {
  const e = GUIDELINE_DATA.find((x) => x.sno === sno);
  if (!e) throw new Error("missing sno " + sno);
  return e;
};

describe("guideline calculator port — golden cases from the office calculator", () => {
  for (const c of GOLDEN as readonly any[]) {
    it(c.name, () => {
      const i = c.input;
      const entry = bySno(i.sno);
      let total: number;
      if (i.kind === "plot") {
        total = plotValue({ entry, areaSqm: plotAreaToSqm(i.area, i.unit), use: i.use, roadPct: i.road ?? 0, corner: !!i.corner, foundation: !!i.foundation }).value;
      } else if (i.kind === "agri") {
        total = agriValue({ entry, areaSqm: agriAreaToSqm(i.area, i.unit), irrigated: i.irrigated, zone: i.zone, roadPct: i.road ?? 0, sellers: i.sellers ?? 1, buyers: i.buyers ?? 1 }).total;
      } else {
        total = divertedValue({ entry, areaSqm: agriAreaToSqm(i.area, i.unit), use: i.use, zone: i.zone, roadPct: i.road ?? 0 }).total;
      }
      expect(Math.round(total)).toBe(c.expectedTotal);
      expect(stampDuty(total, entry, i.consideration ?? 0).male.total).toBe(c.expectedMaleTotal);
    });
  }

  // सालूपुरा 1500 sqft: the office HTML said ₹2,17,742 (9.5% rounded once); each part rounded up, as SAMPADA does, is ₹2,17,743.
  it("SAMPADA's own duty page, 24-12-2026: a village sale above the guideline, and one to a woman below it", () => {
    // Rs 7,77,777 on a guideline value of Rs 4,41,600: 25,442 + 0 + 7,778 + 2,545, the fee on the guideline value alone.
    expect(conveyanceParts(441_600, false, 777_777)).toEqual({ govt: 25_442, municipal: 0, janpad: 7_778, upkar: 2_545 });
    expect([saleFee(441_600, false), saleFee(441_600, true)]).toEqual([13_248, 4_416]);
    expect(conveyanceParts(441_600, false, 400_000)).toEqual({ govt: 22_080, municipal: 0, janpad: 4_416, upkar: 2_208 });
    // Inside a nagar nigam (seen there on a mortgage with possession, the same duty): Rs 17,41,932 = Rs 1,65,485.
    expect(conveyanceParts(1_741_932, true)).toEqual({ govt: 87_097, municipal: 52_258, janpad: 17_420, upkar: 8_710 });
  });

  it("in a city, a deal above the guideline: each duty rounded up on its own", () => {
    const sd = stampDuty(1_234_567.2, { ...bySno(1063), urban: true }, 2_345_678);
    expect(sd.parts).toEqual({ govt: 72_840, municipal: 70_371, janpad: 23_457, upkar: 7_284 });
    expect(sd.male).toEqual({ stampDuty: 173_952, registration: 37_038, total: 210_990 });
  });

  it("has the full Gwalior 2026-27 table loaded, low-rate villages included", () => {
    expect(GUIDELINE_DATA.length).toBe(2232);
    expect(GUIDELINE_DATA.find((e) => e.en === "IKHARA (1.5)")?.agri_irr).toBe(850000); // pr 485, was left out
  });
});

describe("gramin agricultural land matches SAMPADA (checked 07-12-2026 on the portal)", () => {
  const row = (name: string, pr: number, agri: number) => ({ sno: 1, hi: name, en: name, ward: "NON-PLANNING AREA", pr, agri_irr: agri, agri_unirr: agri }) as any;
  const urhana = row("URHANA * (1.4)", 3000, 5000000); // starred
  const gadajar = row("GADAJAR (1.5)", 620, 1329000); // not starred
  const v = (e: any, ha: number, sellers = 1) => Math.ceil(agriValue({ entry: e, areaSqm: ha * 10000, irrigated: false, zone: "gramin", sellers }).total - 1e-6);
  it.each([
    [0.005, 150000], [0.01, 300000], [0.012, 360000], [0.0123, 367200], [0.02, 552000], [0.021, 576000], [0.0215, 585000],
    [0.03, 738000], [0.0301, 738500], [0.05, 838000], [0.1, 1088000], [0.57, 3438000], [1, 5588000], [2, 10588000],
  ])("Urhana * %s ha → ₹%s", (ha, want) => expect(v(urhana, ha)).toBe(want));
  it.each([
    [0.005, 31000], [0.012, 74400], [0.021, 119040], [0.03, 152520], [0.031, 41199], [0.05, 66450], [0.1, 132900], [0.63, 837270],
  ])("Gadajar %s ha → ₹%s", (ha, want) => expect(v(gadajar, ha)).toBe(want));
  it("29 separate sellers (not co-owners / family): each share gets the slabs (Urhana 0.57 ha → ₹1,57,68,000)", () => {
    expect(v(urhana, 0.57, 29)).toBe(15768000);
  });
});

describe("planning-area villages are gramin on SAMPADA (Beragarh, Dabra — checked 07-12-2026)", () => {
  const beragarh = bySno(1731); // BAIRAGAR ROAD SE DOOR * (1.4), PLANNING AREA
  const v = (ha: number) => Math.ceil(agriValue({ entry: beragarh, areaSqm: ha * 10000, irrigated: false, zone: detectZoneType(beragarh)! }).total - 1e-6);
  it("zone is gramin", () => expect(detectZoneType(beragarh)).toBe("gramin"));
  it.each([
    [0.005, 200000], [0.012, 480000], [0.02, 736000], [0.021, 768000], [0.03, 984000], [0.031, 985250], [0.035, 990250],
    [0.05, 1009000], [0.1, 1071500], [0.209, 1207750], [0.5, 1571500], [1, 2196500],
  ])("Beragarh road se door * %s ha → ₹%s (SAMPADA)", (ha, want) => expect(v(ha)).toBe(want));
});

describe("diverted gramin land matches SAMPADA (checked 07-12-2026)", () => {
  const dv = (e: any, ha: number) => Math.ceil(divertedValue({ entry: e, areaSqm: ha * 10000, use: "res", zone: detectZoneType(e)! }).total - 1e-6);
  const berkheda = { sno: 1810, hi: "बेरखेडा", en: "BERKHADA (1.5)", ward: "NON-PLANNING AREA", pr: 700, pc: 1050, pi: 700, agri_irr: 750000, agri_unirr: 660000 } as any;
  const urhana = { sno: 822, hi: "उरहाना *", en: "URHANA * (1.4)", ward: "NON-PLANNING AREA", pr: 3000, pc: 4000, pi: 3000, agri_irr: 5000000, agri_unirr: 5000000 } as any;
  it.each([
    [0.005, 35000], [0.0101, 70700], [0.012, 84000], [0.0121, 84560], [0.015, 100800], [0.02, 128800], [0.025, 151200], [0.029, 168000], [0.0299, 171780],
    [0.03, 33750], [0.0301, 33863], [0.1, 112500], [0.47, 528750],
  ])("Berkheda (not starred) diverted %s ha → ₹%s", (ha, want) => expect(Math.abs(dv(berkheda, ha) - want)).toBeLessThanOrEqual(1));
  it.each([[0.01, 300000], [0.03, 738000], [0.05, 888000], [0.1, 1263000], [0.47, 4038000]])("Urhana * diverted %s ha → ₹%s", (ha, want) =>
    expect(dv(urhana, ha)).toBe(want),
  );
});

describe("agri slabs per sub-area match SAMPADA (Property Valuation, checked 14-12-2026)", () => {
  const val = (sno: number, ha: number, sellers = 1) => {
    const e = bySno(sno);
    return Math.ceil(agriValue({ entry: e, areaSqm: ha * 10000, irrigated: true, zone: detectZoneType(e)!, sellers }).total - 1e-6);
  };
  it("Dabra ward 01 is Nagar Palika (500 sq.m slabs)", () => expect(detectZoneType(bySno(1073))).toBe("nagar"));
  it("Bhitarwar ward 01 is Nagar Parishad (300 sq.m slabs)", () => expect(detectZoneType(bySno(1368))).toBe("parishad"));
  it("Gwalior ward 66 is Nagar Nigam Gwalior (1000 sq.m slabs)", () => expect(detectZoneType(bySno(1039))).toBe("nigam1"));
  // Nagar Palika Dabra, ward 01, NATIONAL HIGHWAY ROAD SE HATKAR: plot 5,000, agri 30,00,000/ha (SAMPADA ID 33780942).
  it("Dabra palika 0.05 ha → ₹20,50,000", () => expect(val(1073, 0.05)).toBe(2050000));
  // Mohana (Nagar Parishad, SRO Gwalior 1), ward 01, DR.BHIM RAO AMBEDKAR WARD BAYPASS ROAD A B ROAD PAR (1.4):
  // plot 12,000, agri 75,00,000/ha; SAMPADA 14-12-2026, 0.05 ha = Rs 31,02,000. Printed under Dabra ward 30 in the PDF.
  it("Mohana wards are Nagar Parishad (300 sq.m), Dabra ward 30 (Itayal) stays palika", () => {
    expect(detectZoneType(bySno(1284))).toBe("parishad");
    expect(detectZoneType(bySno(1313))).toBe("parishad");
    expect(detectZoneType(bySno(1282))).toBe("nagar");
    expect(val(1284, 0.05)).toBe(3102000);
  });
  // SAMPADA "View Guideline Rates", 15-12-2026. The PDF printed ward numbers in the godown column for
  // Mohana, Bilaua and Pichhore, and filed Bilaua (1455-1480) and Pichhore (1481-1525) under Bhitarwar ward 15.
  it("godown rates are SAMPADA's, not ward numbers", () => {
    expect(bySno(1284).godown).toBe(38800); // Mohana ward 01, bypass road par
    expect(bySno(1290).godown).toBe(29800); // Mohana ward 04, road se andar
    expect(bySno(1455).godown).toBe(22000); // Bilaua ward 01, bade ke piche ka kshetra
    expect(bySno(1481).godown).toBe(33400); // Pichhore ward 01, main road par
    expect(bySno(1514).godown).toBe(29200); // Pichhore ward 12, main road par
    const odd = GUIDELINE_DATA.filter((e) => e.godown > 0 && e.godown < 100).map((e) => e.sno);
    expect(odd).toEqual([]);
  });
  it("Bilaua and Pichhore are Nagar Parishads with their own wards", () => {
    expect(detectZoneType(bySno(1455))).toBe("parishad");
    expect(detectZoneType(bySno(1525))).toBe("parishad");
    expect(bySno(1479).ward).toBe("15");
    expect(bySno(1514).ward).toBe("12");
  });
  // Nagar Parishad Bhitarwar, ward 01, SOUTH: plot 9,800, agri 11,81,000/ha; co-owners count as one (SAMPADA ID 33781015).
  it("Bhitarwar parishad 0.05 ha → ₹24,34,420", () => expect(val(1368, 0.05)).toBe(2434420));
  // Nagar Nigam Gwalior, ward 66, BELA (ROAD SE ANDAR): plot 5,000, agri 1,50,00,000/ha, 2 separate sellers (SAMPADA ID 33781062).
  it("Gwalior nigam 0.25 ha, 2 separate sellers → ₹89,50,000", () => expect(val(1039, 0.25, 2)).toBe(8950000));
  // Rural villages by guideline tag (all irrigated, 1 seller unless noted).
  it("Planning (1.2) villages are on the 500 sq.m slabs", () => {
    expect(detectZoneType(bySno(2107))).toBe("nagar");
    expect(detectZoneType(bySno(2067))).toBe("nagar");
  });
  it("Planning (1.4) and (1.5) villages stay gramin", () => {
    expect(detectZoneType(bySno(1731))).toBe("gramin");
    expect(detectZoneType(bySno(2034))).toBe("gramin");
  });
  // SIROLI (ROAD SE ANDAR) * (1.2), Murar: plot 4,500, agri 25,00,000/ha.
  it("Siroli road se andar (1.2) 0.05 ha → ₹18,45,000", () => expect(val(2107, 0.05)).toBe(1845000));
  // ADDUPURA JAGEER * (1.2), Gwalior Gramin: plot 5,000, agri 2,00,00,000/ha.
  it("Addupura Jageer (1.2) 0.10 ha → ₹30,50,000", () => expect(val(2067, 0.1)).toBe(3050000));
  // LUHARPURA (1.5), Planning Area: plot 2,500, agri 10,00,000/ha — all agricultural above 300 sq.m.
  it("Luharpura (1.5) 0.05 ha → ₹50,000", () => expect(val(2034, 0.05)).toBe(50000));
  // SIHOLI (1.5), Non-Planning, Murar: plot 2,400, agri 84,00,000/ha, 2 separate sellers → 600 sq.m slabs.
  it("Siholi (1.5) 0.05 ha, 2 separate sellers → ₹10,36,800", () => expect(val(2122, 0.05, 2)).toBe(1036800));
});
