import { ForbiddenException } from "@nestjs/common";
import { DEFAULT_ATTENDANCE_SETTINGS } from "@sampada/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppCallController } from "./app-call.controller.js";
import { AppCallService } from "./app-call.service.js";
import { APP_CALL, appCallAt, appCallPurpose } from "./app-call.js";

const H = DEFAULT_ATTENDANCE_SETTINGS; // 10:00–19:00, Sunday off
const ist = (s: string) => new Date(`${s}+05:30`);
const WORD = "w".repeat(32);
const CALL = { phone: "919876543210", name: "मोहन लाल", when: "now", about: "रजिस्ट्री का खर्च: ₹2,40,000. 1,000 वर्ग फीट प्लॉट", role: "self" };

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
});

it("the words for the list: who he is, no web address, no Aadhaar number", () => {
  expect(appCallPurpose({ about: "  प्लॉट\n 1,000  वर्ग फीट ", role: "dealer" })).toBe("ऐप से (प्रॉपर्टी डीलर): प्लॉट 1,000 वर्ग फीट");
  expect(appCallPurpose({ about: "", role: "self" })).toBe("ऐप से: बात करनी है");
  expect(appCallPurpose({ about: "देखिए https://x.example/a www.y.example", role: "self" })).toBe("ऐप से: देखिए");
  expect(appCallPurpose({ about: "आधार 2345 6789 0124", role: "self" })).toContain("XXXX XXXX 0124");
});

it("only what the app's server hands over in that shape", () => {
  expect(APP_CALL.safeParse(CALL).success).toBe(true);
  for (const bad of [{ phone: "9876543210" }, { phone: "911876543210" }, { when: "at 5" }, { about: "x".repeat(401) }, { role: "owner" }]) expect(APP_CALL.safeParse({ ...CALL, ...bad }).success).toBe(false);
});

describe("a call from the app", () => {
  const now = ist("2026-12-31T11:00");
  const create = vi.fn(), findFirst = vi.fn(), get = vi.fn();
  let calls: AppCallService;
  beforeEach(() => {
    create.mockReset().mockResolvedValue({ number: 7 });
    findFirst.mockReset().mockResolvedValue(null);
    get.mockReset().mockImplementation(async () => Response.json(CALL));
    vi.stubGlobal("fetch", get);
    calls = new AppCallService({ callbackRequest: { findFirst } } as any, { settings: async () => H, holidays: async () => [] } as any, { create } as any);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is fetched from the app's own server with the word, and goes into the office's list", async () => {
    expect(await calls.take({ word: WORD }, now)).toEqual({ at: null });
    expect(String(get.mock.calls[0]![0])).toBe(`https://api.mpe-registry.com/api/app/calls/${WORD}`);
    expect(create).toHaveBeenCalledWith({ phone: CALL.phone, customerName: CALL.name, preferredAt: null, preferredText: "अभी", purpose: `ऐप से: ${CALL.about}`, source: "app" });
    expect(await calls.take({ word: WORD }, ist("2026-12-31T22:00"))).toEqual({ at: ist("2027-01-01T10:00").toISOString() });
  });

  it("pressed again within ten minutes: the same call, not a second one", async () => {
    findFirst.mockResolvedValue({ number: 7, preferredAt: ist("2026-12-31T17:00") });
    expect(await calls.take({ word: WORD }, now)).toEqual({ at: ist("2026-12-31T17:00").toISOString() });
    expect(findFirst.mock.calls[0]![0].where).toMatchObject({ phone: CALL.phone, source: "app", status: "NEW", createdAt: { gte: ist("2026-12-31T10:50") } });
    expect(create).not.toHaveBeenCalled();
  });

  it("nothing without a word that the app's server knows", async () => {
    for (const body of [null, {}, { word: "short" }, { word: "../../../etc/passwd/aaaaaaaaaaaaaaaaaa" }, { ...CALL }]) expect(await calls.take(body, now)).toBeNull();
    expect(get).not.toHaveBeenCalled();
    get.mockResolvedValue(new Response("", { status: 404 }));
    expect(await calls.take({ word: WORD }, now)).toBeNull();
    get.mockRejectedValue(new Error("down"));
    expect(await calls.take({ word: WORD }, now)).toBeNull();
    get.mockResolvedValue(Response.json({ ...CALL, phone: "12" }));
    expect(await calls.take({ word: WORD }, now)).toBeNull();
    expect(create).not.toHaveBeenCalled();
    await expect(new AppCallController(calls).take({})).rejects.toThrow(ForbiddenException);
  });

  it("a flood is not let through", async () => {
    get.mockResolvedValue(new Response("", { status: 404 }));
    for (let i = 0; i < 60; i++) await calls.take({ word: WORD }, now);
    expect(get).toHaveBeenCalledTimes(40);
    get.mockImplementation(async () => Response.json(CALL));
    expect(await calls.take({ word: WORD }, ist("2026-12-31T11:11"))).toEqual({ at: null });
  });
});
