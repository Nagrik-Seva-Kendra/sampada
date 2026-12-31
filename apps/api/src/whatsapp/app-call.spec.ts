import { DEFAULT_ATTENDANCE_SETTINGS } from "@sampada/shared";
import { describe, expect, it } from "vitest";
import { APP_CALL, appCallAt, appCallPurpose, DISTRICT_HI, plainWords, wishDay } from "./app-call.js";

const H = DEFAULT_ATTENDANCE_SETTINGS; // 10:00–19:00, Sunday off
const ist = (s: string) => new Date(`${s}+05:30`);
const CALL = { phone: "919876543210", when: "now", what: "1,000 वर्ग फुट प्लॉट", place: "कोलार मुख्य मार्ग, भोपाल", cost: 929033, role: "self", district: "bhopal" };

describe("when the office calls", () => {
  it("now: at once while it is open, otherwise when it opens", () => {
    expect(appCallAt("now", ist("2026-12-31T11:00"), H, [])).toBeNull(); // Thursday
    expect(appCallAt("now", ist("2026-12-31T21:30"), H, [])).toEqual(ist("2027-01-01T10:00"));
    expect(appCallAt("now", ist("2027-01-02T20:00"), H, [])).toEqual(ist("2027-01-04T10:00")); // Saturday night: Sunday is off
    expect(appCallAt("now", ist("2026-12-31T21:30"), H, ["2027-01-01"])).toEqual(ist("2027-01-02T10:00"));
  });
  it("evening and morning", () => {
    expect(appCallAt("evening", ist("2026-12-31T11:00"), H, [])).toEqual(ist("2026-12-31T17:00"));
    expect(appCallAt("evening", ist("2026-12-31T18:00"), H, [])).toEqual(ist("2027-01-01T17:00"));
    expect(appCallAt("evening", ist("2027-01-03T09:00"), H, [])).toEqual(ist("2027-01-04T10:00")); // a Sunday: Monday, when it opens
    expect(appCallAt("morning", ist("2026-12-31T11:00"), H, [])).toEqual(ist("2027-01-01T10:00"));
    expect(appCallAt("morning", ist("2027-01-02T11:00"), H, [])).toEqual(ist("2027-01-04T10:00"));
  });
  it("the day that he means, by India's clock", () => {
    expect([wishDay("now", ist("2026-12-31T23:30")), wishDay("evening", ist("2026-12-31T16:59")), wishDay("evening", ist("2026-12-31T17:00")), wishDay("morning", ist("2027-01-01T00:10"))]).toEqual(["2026-12-31", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });
});

it("the words for the list: who he is, no web address, no Aadhaar number, one line", () => {
  expect(appCallPurpose({ ...CALL, role: "dealer" })).toBe("ऐप से (प्रॉपर्टी डीलर): 1,000 वर्ग फुट प्लॉट, कोलार मुख्य मार्ग, भोपाल, खर्चा ₹9,29,033");
  expect(appCallPurpose({ what: "", place: "", cost: null, role: "self" }, "किसी ने नहीं लिया")).toBe("ऐप से: बात करनी है। किसी ने नहीं लिया");
  expect(plainWords("  प्लॉट\n *देखिए* https://x.example/a www.y.example  1,000 ")).toBe("प्लॉट देखिए 1,000");
  expect(plainWords("आधार 2345 6789 0124")).toContain("XXXX XXXX 0124");
});

it("only what the app's server hands over in that shape, and only the 52 districts", () => {
  expect(Object.keys(DISTRICT_HI)).toHaveLength(52);
  expect(APP_CALL.parse(CALL)).toEqual(CALL);
  for (const bad of [{ phone: "9876543210" }, { phone: "911876543210" }, { when: "at 5" }, { what: "x".repeat(161) }, { cost: -1 }, { cost: "9" }, { role: "owner" }, { district: "delhi" }, { district: "toString" }]) expect(APP_CALL.safeParse({ ...CALL, ...bad }).success, JSON.stringify(bad)).toBe(false);
});
