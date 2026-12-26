import { Logger } from "@nestjs/common";
import { DEFAULT_ATTENDANCE_SETTINGS, DEFAULT_OFFICE_FEES } from "@sampada/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { codeCheck, rateCheck, readAppMessage } from "./app-link.js";
import { DraftIntakeService } from "./draft-intake.service.js";
import { FrontDoorService } from "./front-door.service.js";
import { guideNext } from "./guideline-chat.js";
import { districtRows } from "./guideline/districts.js";
import { APP_PAPERS } from "./papers.js";

const PHONE = "919000005648";
beforeEach(() => {
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(Logger.prototype, level).mockImplementation((() => {}) as never);
});
/** The code as the app's page writes it. */
const seal = (code: string) => `${code}-z${codeCheck(code)}`;
const place = (district: string, sno: number) => {
  const rows = districtRows(district);
  const row = rows.findIndex((e) => e.sno === sno);
  return `NSK-${district}-${row}-${rateCheck(rows[row]!, row)}`;
};
const SUDAMAPURI = place("gwalior", 344);
const message = (code: string) => `नमस्ते, मुझे नई रजिस्ट्री करानी है।\n\nसुदामापुरी में 1,500 वर्गफुट का प्लॉट, दोनों के नाम\nहिसाब नंबर: ${code}`;
const total = (code: string) => {
  const app = readAppMessage(message(code));
  if (app?.kind !== "property") throw new Error("not read");
  const t = guideNext(app.state, DEFAULT_OFFICE_FEES);
  return { value: t.sum!.value, total: t.sum!.total, woman: t.sum!.woman };
};

describe("the app's code", () => {
  it("is the one the page writes (the page's own output, 24-12-2026)", () => {
    // Taken from the page: if either side changes its checks, this breaks first.
    expect(SUDAMAPURI).toBe("NSK-gwalior-343-xdr");
    expect(codeCheck("NSK-gwalior-343-xdr-SP-a1500f-r100-c-jb-d4000000")).toBe("s5");
    expect(readAppMessage("NSK-loan-h-d2500000-zlp")).toEqual({ kind: "loan", deed: "emHome", amount: 2_500_000, urban: null });
    // With possession the code says where: p = inside a nagar nigam / palika, v = a village.
    expect(["p", "v"].map((k) => readAppMessage(seal(`NSK-loan-${k}-d1000000`)))).toEqual([
      { kind: "loan", deed: "mortgagePossession", amount: 1_000_000, urban: true },
      { kind: "loan", deed: "mortgagePossession", amount: 1_000_000, urban: false },
    ]);
  });

  it("gives the same place, property and sum: plot, house, flat, farm, gift, release, lease", () => {
    expect(total(seal(`${SUDAMAPURI}-SP-a1500f-c-jm`))).toEqual({ value: 2_682_575, total: 335_324, woman: 281_672 });
    expect(total(seal(`${SUDAMAPURI}-SP-a1500f-r100-c-jb-d4000000`))).toMatchObject({ value: 5_365_149, total: 670_646 });
    // A shop below and the home above, the floors of different ages.
    expect(total(seal(`${SUDAMAPURI}-SH-a1500f-x-w20s900-w5r900-jw`))).toMatchObject({ value: 6_576_139, woman: 690_497 });
    // A floor part RCC, part tin; construction without land.
    expect(total(seal(`${SUDAMAPURI}-SH-a0f-w0r500t200-jm`)).value).toBeGreaterThan(0);
    expect(total(seal(`${SUDAMAPURI}-SF-a1000f-l2-jm`))).toMatchObject({ value: 2_040_150 });
    expect(total(seal(`${place("gwalior", 2134)}-RA-a0.209h-y-s1-b1-kf`))).toMatchObject({ value: 401_280, total: 5_218 });
    expect(total(seal(`${SUDAMAPURI}-GP-a1500f-c-ko`))).toMatchObject({ total: 335_324 });
    expect(total(seal(`${SUDAMAPURI}-LF-a950f-l1-e-t11-i12000`))).toMatchObject({ total: 1_500 });
  });

  it("a code that is cut, edited or of other rates is not believed; words without one are untouched", () => {
    const good = seal(`${SUDAMAPURI}-SP-a1500f-c-jm`);
    for (const bad of [good.slice(0, -1), good.replace("a1500f", "a1000f"), good.replace("343", "344"), seal(`NSK-gwalior-343-abc-SP-a1500f-jm`), seal(`NSK-nowhere-1-abc-SP-a1500f-jm`), seal(`${SUDAMAPURI}-SP-c-jm`), seal(`${SUDAMAPURI}-SH-a1500f-jm`), seal(`${SUDAMAPURI}-ZZ-a1500f`)])
      expect(readAppMessage(message(bad))).toBeNull();
    expect(readAppMessage("नमस्ते, NSK से रजिस्ट्री करानी है")).toBeNull();
  });
});

function world() {
  const contacts = new Map<string, any>();
  const rows: any[] = [];
  const put = async ({ where, create, update, data }: any) => void contacts.set(where.phone, { ...(contacts.get(where.phone) ?? create ?? {}), ...(contacts.has(where.phone) ? (update ?? data) : {}) });
  const prisma: any = {
    waContact: { findUnique: async ({ where }: any) => contacts.get(where.phone) ?? null, upsert: put, update: put, updateMany: put },
    draftIntake: { findMany: async () => [], findFirst: async () => rows.at(-1) ?? null, create: async ({ data }: any) => (rows.push({ id: "r1", status: "ACTIVE", ...data }), rows.at(-1)), update: async ({ data }: any) => Object.assign(rows.at(-1), data) },
    waOfficeFeeConfig: { findUnique: async () => null },
  };
  const outbox = { alertOwners: vi.fn(async (_t: string) => 1) };
  const front = new FrontDoorService(prisma, outbox as any, {} as any, {} as any, {} as any, { reply: async () => null } as any, { settings: async () => DEFAULT_ATTENDANCE_SETTINGS, holidays: async () => [] } as any);
  const intake = new DraftIntakeService(prisma, { extract: async () => null } as any, {} as any, {} as any, outbox as any, {} as any);
  const say = async (t: string) => (await front.handle(PHONE, t, async () => null)).replies;
  const file = () => intake.handleDocument({ phone: PHONE, name: "A" }, { key: "whatsapp/x.pdf", buf: Buffer.from(""), mime: "application/pdf" } as any);
  return { contacts, rows, outbox, front, say, file };
}

describe("a customer comes from the app", () => {
  it("the same total as on his screen, then the papers -- place, size and name are not asked", async () => {
    const w = world();
    const [sum, papers] = await w.say(message(seal(`${SUDAMAPURI}-SP-a1500f-r100-c-jb-d4000000`)));
    expect(sum).toContain("📍 सुदामापुरी (वार्ड 26), ग्वालियर");
    expect(sum).toContain("प्लॉट, 1,500 वर्गफुट, कॉर्नर, राष्ट्रीय राजमार्ग");
    expect(sum).toContain("*कुल सरकारी खर्च (दोनों के नाम): ₹6,70,646*");
    expect(sum).toContain("सौदे की राशि: ₹40,00,000 (गाइडलाइन से कम, शुल्क गाइडलाइन पर)");
    expect(papers).toBe(APP_PAPERS);
    expect(papers).not.toContain("पासपोर्ट");
    expect(w.outbox.alertOwners).toHaveBeenCalledWith(expect.stringContaining("📲 ऐप से नया ग्राहक (रजिस्ट्री): +91 90000 05648"));
    // The papers start the registry, with the estimate in the staff's note.
    const r = await w.file();
    expect(r.join("\n")).toContain("दस्तावेज़ मिल गया");
    expect(w.rows[0]).toMatchObject({ step: "CHOOSE_DEED", staffNote: expect.stringContaining("ऐप का हिसाब") });
    expect(w.rows[0].staffNote).toContain("कुल सरकारी खर्च (दोनों के नाम): ₹6,70,646");
    expect(w.contacts.get(PHONE).state).toBeNull();
  });

  it("a gift from the app is a gift's draft, not a registry; '1' again keeps a registry's figures", async () => {
    const w = world();
    const [sum, how] = await w.say(message(seal(`${place("gwalior", 2134)}-GA-a0.209h-y-s1-b1-kf`))); // a code with "2133" in it is no OTP
    expect(sum).toContain("दान पत्र: खेती की ज़मीन, 0.209 हेक्टेयर, सिंचित\nपरिवार में");
    expect(sum).toContain("*कुल सरकारी खर्च: ₹18,260*"); // a village's own rate
    expect(how).toContain("दान पत्र का ड्राफ्ट हम बना देंगे");
    await w.file();
    expect(w.rows[0].data).toMatchObject({ deedType: "other", requestedDeed: "दान पत्र" });

    const again = world();
    await again.say(message(seal(`${SUDAMAPURI}-SP-a1500f-jm`)));
    expect((await again.say("1"))[0]).toContain("पुरानी रजिस्ट्री की PDF");
    expect(again.contacts.get(PHONE).state).toMatchObject({ mode: "draft", note: expect.stringContaining("ऐप का हिसाब") });
  });

  it("a will and a co-ownership deed: the fixed cost, then that paper's draft", async () => {
    const [sum, how] = await world().say(message(seal("NSK-coown")));
    expect(sum).toContain("*कुल सरकारी खर्च: ₹1,200*");
    expect(how).toContain("सह-स्वामित्व विलेख का ड्राफ्ट हम बना देंगे");
    expect((await world().say(message(seal("NSK-will"))))[0]).toContain("*कुल सरकारी खर्च: ₹1,000*");
  });

  it("while a request is being filled in: the figures and how to go on, nothing overwritten", async () => {
    const w = world();
    const r = await w.front.appWhileBusy(PHONE, message(seal(`${SUDAMAPURI}-SP-a1500f-jm`)));
    expect(r![0]).toContain("*कुल सरकारी खर्च (पुरुष के नाम):");
    expect(r![1]).toContain('पहले "रद्द" लिखें');
    expect(w.contacts.size).toBe(0);
    expect(await w.front.appWhileBusy(PHONE, "श्याम शर्मा")).toBeNull();
  });

  it("a broken code is read as words: the usual start of a draft", async () => {
    const w = world();
    expect((await w.say(message(seal(`${SUDAMAPURI}-SP-a1500f-jm`).slice(0, -3))))[0]).toContain("पुरानी रजिस्ट्री की PDF");
  });
});
