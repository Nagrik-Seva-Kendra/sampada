import { ForbiddenException } from "@nestjs/common";
import { templateProblems, WA_TEMPLATES } from "@sampada/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppDoorController } from "./app-door.controller.js";
import { AppDoorService } from "./app-door.service.js";
import { templatePayload } from "./wa-outbox.service.js";
import { templateSubmission } from "./wa-templates.service.js";
import { WhatsappService } from "./whatsapp.service.js";

const WORD = "w".repeat(32);
const who = { id: "u-1", phone: "919876543210", name: "मोहन लाल" };
const CALL = { phone: "919876543210", when: "now", what: "1,000 वर्ग फुट प्लॉट", place: "भोपाल", cost: 929033, role: "self", district: "bhopal" };

describe("what the app's server hands over", () => {
  const work = { work: vi.fn(), call: vi.fn(), join: vi.fn(), take: vi.fn(), stars: vi.fn(), close: vi.fn(), forget: vi.fn(), everybody: vi.fn() };
  const get = vi.fn();
  let door: AppDoorService;
  const says = (want: unknown, him: unknown = who) => get.mockResolvedValue(Response.json({ who: him, want }));
  const now = new Date("2026-12-31T11:00:00+05:30");
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("fetch", get);
    door = new AppDoorService(work as any);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is fetched with the word from the app's own server, and done", async () => {
    work.call.mockResolvedValue({ at: null, told: 4 });
    says({ ask: "call", data: CALL });
    expect(await door.take({ word: WORD }, now)).toEqual({ ok: true, value: { at: null, told: 4 } });
    expect(String(get.mock.calls[0]![0])).toBe(`https://api.mpe-registry.com/api/app/door/${WORD}`);
    expect(work.call).toHaveBeenCalledWith(who, CALL, now);
  });

  it("each wish goes to its own part", async () => {
    for (const [want, fn, args] of [
      [{ ask: "work" }, work.work, [who, now]],
      [{ ask: "join", data: { on: true, role: "writer", name: "रमेश वर्मा", firm: "", licence: "BPL/118", district: "bhopal" } }, work.join, [who, { on: true, role: "writer", name: "रमेश वर्मा", firm: "", licence: "BPL/118", district: "bhopal" }, now]],
      [{ ask: "take", data: { lead: "l1" } }, work.take, [who, "l1", now]],
      [{ ask: "stars", data: { man: "t1", n: 5 } }, work.stars, [who, "t1", 5, now]],
      [{ ask: "close", data: { lead: "l1" } }, work.close, [who, "l1", now]],
    ] as const) {
      fn.mockResolvedValue({ state: "on" });
      says(want);
      expect(await door.take({ word: WORD }, now)).toEqual({ ok: true, value: { state: "on" } });
      expect(fn).toHaveBeenLastCalledWith(...args);
    }
    says({ ask: "forget" });
    expect(await door.take({ word: WORD }, now)).toEqual({ ok: true, value: {} });
    expect(work.forget).toHaveBeenCalledWith(who);
  });

  it("the office's list of users: asked by the server itself, for nobody in particular", async () => {
    work.everybody.mockResolvedValue([]);
    says({ ask: "everybody" }, { id: "nsk-erp", phone: null, name: null });
    expect(await door.take({ word: WORD }, now)).toEqual({ ok: true, value: [] });
  });

  it("says why not: gone, his own district, no number, a shape that does not fit", async () => {
    work.take.mockResolvedValue(null);
    says({ ask: "take", data: { lead: "l1" } });
    expect(await door.take({ word: WORD }, now)).toEqual({ ok: false, code: "gone" });
    work.join.mockResolvedValue("own");
    says({ ask: "join", data: { on: true, role: "writer", name: "रमेश वर्मा", firm: "", licence: "GWL/118", district: "gwalior" } });
    expect(await door.take({ word: WORD }, now)).toEqual({ ok: false, code: "own" });
    for (const [want, him] of [[{ ask: "call", data: { ...CALL, phone: "12" } }], [{ ask: "stars", data: { man: "t1", n: 6 } }], [{ ask: "take", data: { lead: "../x" } }], [{ ask: "everything" }], [{ ask: "work" }, { ...who, phone: "1" }]] as const) {
      says(want, him);
      expect(await door.take({ word: WORD }, now)).toEqual({ ok: false, code: "bad" });
    }
    expect(work.call).not.toHaveBeenCalled();
    expect(work.stars).not.toHaveBeenCalled();
  });

  it("nothing without a word that the app's server knows", async () => {
    for (const body of [null, {}, { word: "short" }, { word: "../../../etc/passwd/aaaaaaaaaaaaaaaaaa" }, { who, want: { ask: "work" } }]) expect(await door.take(body, now)).toBeNull();
    expect(get).not.toHaveBeenCalled();
    get.mockResolvedValue(new Response("", { status: 404 }));
    expect(await door.take({ word: WORD }, now)).toBeNull();
    get.mockRejectedValue(new Error("down"));
    expect(await door.take({ word: WORD }, now)).toBeNull();
    await expect(new AppDoorController(door).take({})).rejects.toThrow(ForbiddenException);
    expect(work.work).not.toHaveBeenCalled();
  });

  it("not more than forty at one time", async () => {
    let let1Go = () => {};
    get.mockImplementation(() => new Promise((ok) => { const was = let1Go; let1Go = () => (was(), ok(new Response("", { status: 404 }))); }));
    const all = Array.from({ length: 60 }, () => door.take({ word: WORD }, now));
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(40));
    let1Go();
    expect(await Promise.all(all)).toEqual(Array(60).fill(null));
    says({ ask: "work" });
    work.work.mockResolvedValue({});
    expect(await door.take({ word: WORD }, now)).toEqual({ ok: true, value: {} });
  });
});

it("the template with its button: what Meta is asked to approve, and what a tap sends back", () => {
  expect(templateProblems(WA_TEMPLATES.appLead)).toEqual([]);
  expect([...WA_TEMPLATES.appLead.buttons[0]!].length).toBeLessThanOrEqual(20);
  expect(templateSubmission(WA_TEMPLATES.appLead).components[1]).toEqual({ type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "मैं करूँगा" }] });
  expect(templateSubmission(WA_TEMPLATES.status).components).toHaveLength(1);
  const sent = templatePayload({ name: "app_lead_v1", language: "hi", params: ["रमेश", "भोपाल", "प्लॉट"], buttons: ["lead:take:l1"] });
  expect(sent.components[1]).toEqual({ type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: "lead:take:l1" }] });
  expect(templatePayload({ name: "x", language: "hi", params: ["a"] }).components).toHaveLength(1);
});

describe("on WhatsApp", () => {
  const OWNER = "919000000001";
  const work = { button: vi.fn(), ownerText: vi.fn(), providerText: vi.fn() };
  const staff = { handle: vi.fn(async () => ["staff"]), ownerText: async () => null, ownerButton: async () => ["leave"] };
  let said: string[][];
  const service = () => {
    const s: any = new WhatsappService({ waInboundMessage: { create: async () => ({}) } } as any, {} as any, { touchContact: async () => undefined } as any, {} as any, {} as any, { isOwner: (p: string) => p === OWNER, inCustomerTest: async () => false } as any, staff as any, undefined, undefined, undefined, undefined, undefined, work as any);
    s.send = async (_: string, r: string[]) => void said.push(r);
    s.markRead = async () => undefined;
    return s;
  };
  const comes = (from: string, msg: any) => service().handleMessage({ id: "m", from, ...msg }, from, "");
  beforeEach(() => {
    vi.clearAllMocks();
    said = [];
    work.button.mockResolvedValue(null);
    work.ownerText.mockResolvedValue(null);
    work.providerText.mockResolvedValue(null);
  });
  it("a tap under a template and one under a message both reach it", async () => {
    work.button.mockResolvedValue(["taken"]);
    await comes("919000000101", { type: "button", button: { payload: "lead:take:l1", text: "मैं करूँगा" } });
    await comes("919000000101", { type: "interactive", interactive: { button_reply: { id: "lead:take:l1", title: "मैं करूँगा" } } });
    expect(work.button.mock.calls).toEqual([["919000000101", "lead:take:l1"], ["919000000101", "lead:take:l1"]]);
    expect(said).toEqual([["taken"], ["taken"]]);
    expect(staff.handle).not.toHaveBeenCalled();
  });
  it("the owner's words about providers, before his tasks; other buttons stay what they were", async () => {
    work.ownerText.mockResolvedValue(["list"]);
    await comes(OWNER, { type: "text", text: { body: "वेंडर" } });
    expect(said).toEqual([["list"]]);
    await comes(OWNER, { type: "interactive", interactive: { button_reply: { id: "leave:approve:5" } } });
    expect(said.at(-1)).toEqual(["leave"]);
  });
  it("a provider's words; anybody else's go on as before", async () => {
    work.providerText.mockResolvedValueOnce(["yours"]);
    await comes("919000000101", { type: "text", text: { body: "मैं करूँगा" } });
    expect(said).toEqual([["yours"]]);
    expect(work.ownerText).not.toHaveBeenCalled();
    await comes("919000000102", { type: "text", text: { body: "नमस्ते" } });
    expect(said.at(-1)).toEqual(["staff"]);
    await comes("919000000102", { type: "text", text: { body: "क".repeat(200) } });
    expect(work.providerText).toHaveBeenCalledTimes(2);
  });
});
