import { describe, expect, it } from "vitest";
import { DEFAULT_OFFICE_FEES, officeFeeFor, tellsOfficeFees, WaOfficeFees } from "./wa-office-fees.js";

const TABLE: WaOfficeFees = { registrySlabs: [{ upTo: 7_500_000, fee: 6_500 }, { upTo: 5_000_000, fee: 5_500 }], registryAbove: null, gdaPatta: 10_000, otherDocs: 6_000 };

describe("office fees (owner's table)", () => {
  it("nothing filled in: no amount for any document (owner, 31-12-2026)", () => {
    expect(["registry", "gdaPatta", "other"].map((k) => officeFeeFor(k as "registry", 4_000_000))).toEqual([null, null, null]);
    expect(tellsOfficeFees(DEFAULT_OFFICE_FEES)).toBe(false);
    expect(tellsOfficeFees({ ...DEFAULT_OFFICE_FEES, otherDocs: 0 })).toBe(true);
    expect(tellsOfficeFees({ ...DEFAULT_OFFICE_FEES, registrySlabs: TABLE.registrySlabs })).toBe(true);
  });
  it("registry slabs by the higher value; 50 lakh exactly is the first slab", () => {
    expect([1_500_000, 5_000_000, 5_000_001, 7_500_000].map((v) => officeFeeFor("registry", v, TABLE))).toEqual([5_500, 5_500, 6_500, 6_500]);
    expect(officeFeeFor("registry", 7_500_001, TABLE)).toBeNull();
    expect(officeFeeFor("registry", 9_000_000, { ...TABLE, registryAbove: 9_000 })).toBe(9_000);
    expect(officeFeeFor("registry", null, TABLE)).toBeNull();
  });
  it("GDA पट्टा and other documents are flat, each may be left empty", () => {
    expect(officeFeeFor("gdaPatta", null, TABLE)).toBe(10_000);
    expect(officeFeeFor("other", 99_000_000, TABLE)).toBe(6_000);
    expect(officeFeeFor("other", null, { ...TABLE, otherDocs: null })).toBeNull();
  });
  it("the owner's edited table is validated", () => {
    expect(WaOfficeFees.safeParse({ ...TABLE, gdaPatta: -1 }).success).toBe(false);
    expect(WaOfficeFees.safeParse({ ...TABLE, registrySlabs: [{ upTo: 5_000_000, fee: null }] }).success).toBe(false);
    for (const t of [TABLE, DEFAULT_OFFICE_FEES]) expect(WaOfficeFees.safeParse(JSON.parse(JSON.stringify(t))).success).toBe(true);
  });
});
