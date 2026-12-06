import { describe, expect, it } from "vitest";
import { RateWindow } from "./rate-window.js";

describe("RateWindow", () => {
  it("allows max hits per window, then refuses until the oldest hit ages out", () => {
    const w = new RateWindow(3, 1000);
    expect(w.take("a", 0)).toBe(true);
    expect(w.take("a", 100)).toBe(true);
    expect(w.take("a", 200)).toBe(true);
    expect(w.take("a", 300)).toBe(false);
    expect(w.retryAfter("a", 300)).toBe(700);
    expect(w.take("a", 1001)).toBe(true);
  });

  it("keeps keys apart", () => {
    const w = new RateWindow(1, 1000);
    expect(w.take("a", 0)).toBe(true);
    expect(w.take("b", 0)).toBe(true);
    expect(w.take("a", 10)).toBe(false);
  });

  it("does not count refused hits", () => {
    const w = new RateWindow(1, 1000);
    w.take("a", 0);
    w.take("a", 500);
    w.take("a", 900);
    expect(w.take("a", 1001)).toBe(true);
  });
});
