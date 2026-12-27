import { describe, expect, it } from "vitest";
import { GWALIOR_2026_27_RAW } from "./gwalior-2026-27.data.js";

// Cells of Gwalior's list that differed from the department's 2026-27 register until 27-12-2026.
const row = (sno: number) => GWALIOR_2026_27_RAW.find((r) => r[0] === sno)!;

describe("Gwalior's rates as in the register", () => {
  it("market farm land: ₹1,37,60,00,000 a hectare, irrigated and dry", () => {
    for (const sno of [590, 593, 594, 616, 673, 690]) expect([sno, row(sno)[17], row(sno)[18]]).toEqual([sno, 1_37_60_00_000, 1_37_60_00_000]);
  });

  it("two cells with digits too many", () => {
    expect([row(1505)[1], row(1505)[7]]).toEqual(["मुख्य मार्ग पर", 7_200]);
    expect([row(1892)[1], row(1892)[14]]).toEqual(["खेडी रायमल", 20_650]);
  });

  it("every serial number once, and those of the register", () => {
    expect(new Set(GWALIOR_2026_27_RAW.map((r) => r[0])).size).toBe(GWALIOR_2026_27_RAW.length);
    expect([row(1569)[1], row(1624)[1]]).toEqual(["रिठोदन", "खेड़ा टांका"]);
  });
});
