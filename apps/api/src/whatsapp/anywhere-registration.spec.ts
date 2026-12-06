import { faqAnswer } from "./customer-faq.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { alertMessage } from "./wa-alerts.js";
import {
  ANYWHERE_RULES,
  anywhereEarliest,
  anywhereSroOf,
  registryAnswer,
  registryAsk,
  registryConfirmText,
  registryNext,
  registryReminderText,
  registrySummaryLines,
} from "./registry-flow.js";
import type { RegistryRules } from "./registry-date.js";

const rules: RegistryRules = { minWorkingDays: 2, maxDays: 60, weeklyOff: [0], holidays: [] };
const today = "2026-12-07"; // Monday

describe("Anywhere Registration in the bot", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("asks the office first, before the date", () => {
    expect(registryNext({})).toBe("REG_PLACE");
    expect(registryAsk("REG_PLACE", {})).toContain("दूसरे कार्यालय");
    expect(registryNext({ regAnywhere: false })).toBe("REG_DATE");
    expect(registryNext({ regAnywhere: true })).toBe("REG_SRO");
    expect(registryNext({ regAnywhere: true, regSro: "ग्वालियर-2" })).toBe("REG_DATE");
  });

  it("a place name alone is not taken as 'another office' (the property may be in that city)", () => {
    expect(registryAnswer("REG_PLACE", {}, "ग्वालियर", today, rules).done).toBe(false);
    expect(registryAnswer("REG_PLACE", {}, "दूसरे कार्यालय में", today, rules).data.regAnywhere).toBe(true);
  });

  it("'1' keeps the property's own office, with the normal date rules", () => {
    const r = registryAnswer("REG_PLACE", {}, "1", today, rules);
    expect(r.done).toBe(true);
    expect(r.data.regAnywhere).toBe(false);
    const d = registryAnswer("REG_DATE", r.data, "10/12", today, rules);
    expect(d.done).toBe(true);
    expect(d.data.regDate).toBe("2026-12-10");
  });

  it("'2' shows the SAMPADA conditions, then takes the office name", () => {
    const r = registryAnswer("REG_PLACE", { dealValue: 800000 }, "2", today, rules);
    expect(r.data.regAnywhere).toBe(true);
    expect(r.replies[0]).toBe(ANYWHERE_RULES);
    expect(r.replies.join(" ")).not.toContain("PAN नहीं मिला");
    const s = registryAnswer("REG_SRO", r.data, "ग्वालियर-2", today, rules);
    expect(s.data.regSro).toBe("ग्वालियर-2");
  });

  it("the office default is taken with 'हाँ' when ANYWHERE_DEFAULT_SRO is set", () => {
    vi.stubEnv("ANYWHERE_DEFAULT_SRO", "ग्वालियर-2");
    expect(registryAsk("REG_SRO", {})).toContain('"ग्वालियर-2"');
    expect(registryAnswer("REG_SRO", { regAnywhere: true }, "हाँ", today, rules).data.regSro).toBe("ग्वालियर-2");
    expect(registryAnswer("REG_SRO", { regAnywhere: true }, "हाँ", today, rules).done).toBe(true);
  });

  it("over ₹10 lakh without PAN: warns (Form 60 not allowed) and flags PAN pending", () => {
    const r = registryAnswer("REG_PLACE", { dealValue: 2200000 }, "2", today, rules);
    expect(r.data.anywherePanPending).toBe(true);
    expect(r.replies.join(" ")).toContain("PAN");
    const withPan = registryAnswer("REG_PLACE", { dealValue: 2200000, buyerPan: "enc:x" }, "2", today, rules);
    expect(withPan.data.anywherePanPending).toBeUndefined();
  });

  it("refuses a date before the sixth day and offers the first allowed day", () => {
    expect(anywhereEarliest(today, rules)).toBe("2026-12-12");
    const d = { regAnywhere: true, regSro: "ग्वालियर-2" };
    const r = registryAnswer("REG_DATE", d, "10/12", today, rules);
    expect(r.done).toBe(false);
    expect(r.replies[0]).toContain("छठे दिन");
    expect(r.data.regSuggest).toBe("2026-12-12");
    const yes = registryAnswer("REG_DATE", r.data, "हाँ", today, rules);
    expect(yes.done).toBe(true);
    expect(yes.data.regDate).toBe("2026-12-12");
  });

  it("the sixth day falling on a Sunday moves to Monday", () => {
    expect(anywhereEarliest("2026-12-08", rules)).toBe("2026-12-14");
  });

  it("summary, alert, confirmation and reminder name the office", () => {
    const d = { regAnywhere: true, regSro: "ग्वालियर-2", anywherePanPending: true, regDate: "2026-12-14" };
    expect(registrySummaryLines(d).join("\n")).toContain("रजिस्ट्री कार्यालय: ग्वालियर-2");
    expect(registrySummaryLines(d).join("\n")).toContain("PAN बाकी");
    expect(anywhereSroOf(d)).toBe("ग्वालियर-2");
    expect(anywhereSroOf({ regAnywhere: false, regSro: "x" })).toBeNull();
    const a = alertMessage({ id: "abc", ref: "ABC123", phone: "919876543210", customerName: "राम", data: d, needsStaff: false });
    expect(a.text).toContain("दूसरे कार्यालय में रजिस्ट्री: ग्वालियर-2");
    expect(registryConfirmText("ABC123", "2026-12-14", "11:00", "ग्वालियर-2")).toContain("ग्वालियर-2");
    expect(registryReminderText("ABC123", "2026-12-14", null, "SELF", "ग्वालियर-2")).toContain("प्रस्तुति गवाह");
    expect(registryConfirmText("ABC123", "2026-12-14", null)).not.toContain("कार्यालय:");
  });
});

describe("Anywhere Registration FAQ", () => {
  it("answers 'dusre jile mein registry' questions with the SAMPADA conditions", () => {
    for (const q of ["kya dusre jile ki registry gwalior me ho sakti hai", "किसी भी कार्यालय में रजिस्ट्री हो सकती है क्या?", "anywhere registration kya hai"]) {
      const a = faqAnswer(q);
      expect(a?.topic, q).toBe("anywhere");
      expect(a!.text).toContain("छठे दिन");
    }
  });
  it("keeps the witness answer for plain witness questions", () => {
    expect(faqAnswer("गवाह कितने लगेंगे")?.topic).toBe("witness");
  });
});
