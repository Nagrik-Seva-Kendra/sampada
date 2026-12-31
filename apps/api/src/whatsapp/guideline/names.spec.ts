import { describe, expect, it } from "vitest";
import { guideRows, rowLabel } from "../guideline-chat.js";
import { GUIDELINE_DATA, wardSay } from "./calculator.js";
import { ALL_DISTRICTS, districtRows } from "./districts.js";

// Until 31-12-2026 Gwalior's list had 869 English names that belonged to a neighbour and 28 Hindi ones in English letters, and
// in all districts the commas of a list of colonies were gone. The names are the same as in the app (gdl-calc-mob-app, saathi/names).
const gwalior = (sno: number) => GUIDELINE_DATA.find((e) => e.sno === sno)!;
const of = (key: string, sno: number) => districtRows(key).find((e) => e.sno === sno)!;
const found = (name: string, district: string | null = null) => guideRows(name, null, districtRows(district)).map((e) => e.sno);

describe("names of the guideline places", () => {
  it("every place of the 52 districts has a whole name in both languages", () => {
    const wrong: string[] = [];
    for (const d of ALL_DISTRICTS)
      for (const e of districtRows(d.key)) {
        const bad =
          !e.hi.trim() || !e.en.trim() || e.hi !== e.hi.normalize("NFC") || /र्इ|&amp;| {2}|, ?,|^[\u093e-\u094d\u0902]/.test(e.hi) || /&amp;| {2}|, ?,|[\u0900-\u097f]/.test(e.en) ||
          !/[\u0904-\u0939]/.test(e.hi); // a Hindi name in English letters
        if (bad) wrong.push(`${d.key} ${e.sno} ${e.hi} | ${e.en}`);
      }
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it("Gwalior: each English name stands beside its own Hindi one", () => {
    expect([gwalior(1390).hi, gwalior(1390).en]).toEqual(["राधा निकुंज कॉलोनी", "RADHA NIKUNJ COLONY"]);
    expect([gwalior(1252).hi, gwalior(1252).en]).toEqual(["सोसायटी रोड", "SOCIETY ROAD"]);
    expect([gwalior(2151).hi, gwalior(2151).en]).toEqual(["राई", "RAI (1.5)"]);
    expect(gwalior(747).hi).toBe("आमखो, आमखो पहाडिया, शिवाजी नगर, विजय नगर");
    // the planning area of its villages is read out of the English name
    expect(GUIDELINE_DATA.filter((e) => /\(1\.\d\)$/.test(e.en))).toHaveLength(707);
  });

  it("a ward without a number is told by its name, and never as 0", () => {
    expect([of("anuppur", 9).ward, wardSay(of("anuppur", 9))]).toEqual(["0", "भगत सिंह वार्ड"]);
    expect(rowLabel(of("anuppur", 9))).toContain("(अनूपपुर, भगत सिंह वार्ड)");
    expect(wardSay(of("alirajpur", 203))).toBe("वार्ड 5");
    expect(wardSay(gwalior(1284))).toBe("वार्ड 1"); // Mohana's own ward, it stood under 30 of Dabra
    expect(wardSay(gwalior(1071))).toBe("केन्टूमेन्ट एरिया");
    const zero = ALL_DISTRICTS.flatMap((d) => districtRows(d.key)).filter((e) => /वार्ड 0\)/.test(rowLabel({ ...e, hi: "" })));
    expect(zero).toEqual([]);
  });

  it("tehsils and towns are spelt as people write them", () => {
    const towns = new Set(ALL_DISTRICTS.flatMap((d) => districtRows(d.key).map((e) => e.town)));
    for (const t of ["गोहद", "लहार", "बैराड़", "सेवढ़ा", "मऊगंज", "पिपलौदा"]) expect([t, towns.has(t)]).toEqual([t, true]);
    for (const t of ["गोहड", "परिषद लहार", "BAIRAD", "सेओन्दा", "मौगंज", "नगर पंचायत"]) expect([t, towns.has(t)]).toEqual([t, false]);
  });

  it("is found by the names people write", () => {
    expect(found("ganga vihar")[0]).toBe(399);
    expect(found("गंगा बिहार")[0]).toBe(399);
    expect(found("sudamapuri")).toEqual([344]);
    expect(found("sai bihar", "damoh")).toEqual(found("sai vihar", "damoh")); // the register writes बिहार there
    expect(found("arkandi", "satna")).toEqual(expect.arrayContaining([245, 246])); // "UNIT NO. 01" was all that its English name said
    expect(found("rajnagar", "ashoknagar")[0]).toBe(6); // "aaga coloi"
  });
});
