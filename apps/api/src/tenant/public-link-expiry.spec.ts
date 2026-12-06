import { afterEach, describe, expect, it } from "vitest";
import { isLinkExpired, publicLinkDays } from "./public-deed-tenant.interceptor.js";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-06T12:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * DAY);

describe("share link expiry", () => {
  const saved = process.env.PUBLIC_LINK_DAYS;
  afterEach(() => {
    if (saved === undefined) delete process.env.PUBLIC_LINK_DAYS;
    else process.env.PUBLIC_LINK_DAYS = saved;
  });

  it("stays open while the deed was touched within the window", () => {
    expect(isLinkExpired({ status: "active", updatedAt: ago(29) }, now, 30)).toBe(false);
  });

  it("closes after the window with no activity", () => {
    expect(isLinkExpired({ status: "active", updatedAt: ago(31) }, now, 30)).toBe(true);
  });

  it("closes at once when the deed is not active", () => {
    expect(isLinkExpired({ status: "archived", updatedAt: ago(0) }, now, 30)).toBe(true);
  });

  it("never closes on age when days is 0", () => {
    expect(isLinkExpired({ status: "active", updatedAt: ago(400) }, now, 0)).toBe(false);
  });

  it("reads PUBLIC_LINK_DAYS, defaulting to 30", () => {
    delete process.env.PUBLIC_LINK_DAYS;
    expect(publicLinkDays()).toBe(30);
    process.env.PUBLIC_LINK_DAYS = "7";
    expect(publicLinkDays()).toBe(7);
    process.env.PUBLIC_LINK_DAYS = "0";
    expect(publicLinkDays()).toBe(0);
    process.env.PUBLIC_LINK_DAYS = "abc";
    expect(publicLinkDays()).toBe(30);
  });
});
