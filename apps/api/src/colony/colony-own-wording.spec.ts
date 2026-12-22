import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { type ColonySaleInput, ColonySetupFile, type ColonyWording, FLORA_CITY_DEFAULTS, modesWithBank } from "@sampada/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GUIDELINE_DATA, stampDuty } from "../whatsapp/guideline/calculator.js";
import {
  deedTitle,
  fillTemplate,
  metresToFeet,
  missingMarkers,
  ownWordingValues,
  parseCompanySale,
  parsePlotRef,
  parsePlots,
  plotBlock,
  plotLabel,
  plotMeasures,
  sqmToSqft,
  unknownMarkers,
} from "./colony-rules.js";
import { buildSetupSuggestion, colonyDeedFacts, colonyDuty } from "./colony-setup.js";
import { ColonyService } from "./colony.service.js";

/** A made-up colony: plots without blocks, sizes in metres, its own buyer / payment lines. */
const TEMPLATE = `विक्रय पत्र

विक्रेता पक्ष - {{PARTNER}}

क्रेता पक्ष- {{BUYER_LINES}}

विक्रीत सम्पत्ति का विवरण:
प्लाट क्रमांक - {{PLOT_NO}}
क्षेत्रफल - {{EW_M}} मीटर वाय {{NS_M}} मीटर होकर {{SQM}} वर्गमीटर यानि {{SQFT}} वर्गफुट है।

पूरब - {{EAST}}
पश्चिम - {{WEST}}
उत्तर - {{NORTH}}
दक्षिण - {{SOUTH}}

विक्रयधन - राशि रूपये {{AMOUNT}}/- शब्देन {{AMOUNT_WORDS}} रूपये प्राप्त कर ली गयी है -

{{PAYMENT_LINES}}

कॉलोनी विकास की अनुमति क्रमांक 12/2020 है। मासिक मेन्टीनेंस राशि का भुगतान क्रेता को करना होगा।

पंजीयन का खर्चा {{EXPENSE_BY}} द्वारा अदा किया गया है, कमी भी {{EXPENSE_BY}} देगा।
इति दिनांक {{DEED_DATE}}`;
const WORDING: ColonyWording = {
  buyer: "{{TITLE}} {{NAME}} {{RELATION}} {{GUARDIAN}} (आ.नं. {{AADHAAR}})\nनिवासी - {{ADDRESS}}।",
  payments: {
    upi: "{{AMOUNT}}/- रूपये {{BANK}} से UPI No. {{REF}} दिनांक {{DATE}} के द्वारा।",
    dd: "{{AMOUNT}}/- रूपये {{BANK}} के डी.डी. क्रमांक {{REF}} दिनांक {{DATE}} के द्वारा।",
    cash: "{{AMOUNT}}/- रूपये नकद दिनांक {{DATE}} को।",
  },
};
const ROW = GUIDELINE_DATA.find((e) => /^\d{1,2}$/.test(e.ward ?? "") && e.pr >= 10_000)!;
const SETUP = {
  colonySetup: 1 as const,
  project: {
    name: "सूर्या एन्क्लेव",
    kind: "PLOT" as const,
    village: "परीक्षणपुर",
    ward: "",
    surveyNos: "",
    aliases: "Surya Enclave",
    guidelineSno: ROW.sno,
    developer: "मेसर्स सूर्या डेवलपर्स",
    partners: [{ key: "both", label: "दोनों", text: "मेसर्स सूर्या डेवलपर्स द्वारा पार्टनर\n1. श्री क ख पुत्र श्री ग घ\n2. श्री च छ पुत्र श्री ज झ" }],
    devPermissions: [],
    maintenanceClauses: [],
    guidelineRatePerSqm: null,
    template: TEMPLATE,
    templateDeedId: null,
    companyNumbers: ["9222222222"],
    hasBlocks: false,
    ownerOnly: true,
    wording: WORDING,
  },
  plots: [
    { block: "", plotNo: "7", ewFt: 30, nsFt: 50, areaSqft: 1500, east: "प्लाट 8", west: "प्लाट 6", north: "प्लाट 20", south: "कॉलोनी रोड", corner: false, floor: null },
    { block: "", plotNo: "8", ewFt: 30, nsFt: 50, areaSqft: 1500, east: null, west: "प्लाट 7", north: null, south: null, corner: false, floor: null, status: "SOLD" as const },
  ],
};
const BUYER = { name: "श्याम सुंदर", relation: "पुत्र" as const, guardian: "मोहन लाल", motherName: "सीता", address: "लश्कर, ग्वालियर", mobile: "9876543210", email: "s@x.in", aadhaar: "2345 6789 0123", pan: "" };
const SALE = (plotId: string, patch: Partial<ColonySaleInput> = {}): ColonySaleInput => ({
  plotId,
  partnerKey: "both",
  buyers: [BUYER],
  consideration: 1_250_000,
  instalments: [
    { date: "2026-10-01", amount: 50_000, mode: "upi", ref: "U1", bank: "SBI" },
    { date: "2026-10-05", amount: 1_200_000, mode: "dd", ref: "7788", bank: "PNB" },
  ],
  expenseBy: "BUYER",
  deedDate: "2026-10-05",
  ...patch,
});
const DEED = `विक्रय पत्र

विक्रेता पक्ष - मेसर्स सूर्या डेवलपर्स द्वारा पार्टनर
1. श्री क ख पुत्र श्री ग घ
2. श्री च छ पुत्र श्री ज झ

क्रेता पक्ष- श्री श्याम सुंदर पुत्र श्री मोहन लाल (आ.नं. XXXX XXXX 0123)
निवासी - लश्कर, ग्वालियर।

विक्रीत सम्पत्ति का विवरण:
प्लाट क्रमांक - 7
क्षेत्रफल - 9.14 मीटर वाय 15.24 मीटर होकर 139.29 वर्गमीटर यानि 1500 वर्गफुट है।

पूरब - प्लाट 8
पश्चिम - प्लाट 6
उत्तर - प्लाट 20
दक्षिण - कॉलोनी रोड

विक्रयधन - राशि रूपये 12,50,000/- शब्देन बारह लाख पचास हजार रूपये प्राप्त कर ली गयी है -

50,000/- रूपये SBI से UPI No. U1 दिनांक 01.10.2026 के द्वारा।
12,00,000/- रूपये PNB के डी.डी. क्रमांक 7788 दिनांक 05.10.2026 के द्वारा।

कॉलोनी विकास की अनुमति क्रमांक 12/2020 है। मासिक मेन्टीनेंस राशि का भुगतान क्रेता को करना होगा।

पंजीयन का खर्चा क्रेता पक्ष द्वारा अदा किया गया है, कमी भी क्रेता पक्ष देगा।
इति दिनांक 05.10.2026`;

describe("a colony's own wording: rules", () => {
  const values = (patch: Partial<Parameters<typeof ownWordingValues>[0]> = {}) =>
    ownWordingValues({
      template: TEMPLATE,
      wording: WORDING,
      plot: SETUP.plots[0]!,
      buyers: [{ ...BUYER, aadhaarLast4: "0123" }],
      consideration: 1_250_000,
      instalments: SALE("p").instalments,
      expenseBy: "BUYER",
      deedDate: "2026-10-05",
      ...patch,
    });

  it("value markers stand for the four blocks; a marker nobody fills is named", () => {
    expect(missingMarkers(TEMPLATE)).toEqual([]);
    expect(missingMarkers(TEMPLATE.replace("{{SOUTH}}", ""))).toEqual(["{{BOUNDARY}}"]);
    expect(unknownMarkers(TEMPLATE, WORDING)).toEqual([]);
    expect(unknownMarkers("{{PLOTNO}} {{PLOT_NO}} {{plot}}", { buyer: "{{NAME}} {{AADHAR}}", payments: { dd: "{{BANK}} {{UTR}}" } })).toEqual(["{{PLOTNO}}", "{{plot}}", "{{AADHAR}}", "{{UTR}}"]);
    expect(modesWithBank(WORDING)).toEqual(["upi", "dd"]);
  });

  it("sizes: the printed metres multiply to the printed sq m; another shape goes by its area", () => {
    expect(plotMeasures({ ewFt: 30, nsFt: 50, areaSqft: 1500 })).toEqual({ ewM: "9.14", nsM: "15.24", ewFt: "30", nsFt: "50", sqm: "139.29", sqft: "1500" });
    expect(plotMeasures({ ewFt: 30, nsFt: 50, areaSqft: 1300 })).toMatchObject({ sqm: "120.77", sqft: "1300" });
    expect(plotMeasures({ ewFt: null, nsFt: null, areaSqft: null })).toEqual({ ewM: null, nsM: null, ewFt: null, nsFt: null, sqm: null, sqft: null });
  });

  it("several buyers are numbered; typed honorifics are not doubled, names are never cut, स्व. stays", () => {
    const { values: v, blanks } = values({
      buyers: [
        { name: "श्रीकांत वर्मा", relation: "पुत्र", guardian: "स्व. श्री श्रीराम वर्मा", address: "मुरार।", aadhaarLast4: "1111" },
        { name: "श्रीमती रानी वर्मा", relation: "पत्नी", guardian: "श्री श्रीकांत वर्मा", address: "मुरार", aadhaarLast4: null },
      ],
    });
    expect(v.BUYER_LINES).toBe(
      "1. श्री श्रीकांत वर्मा पुत्र स्व. श्री श्रीराम वर्मा (आ.नं. XXXX XXXX 1111)\nनिवासी - मुरार।\n2. श्रीमती रानी वर्मा पत्नी श्री श्रीकांत वर्मा (आ.नं. ____)\nनिवासी - मुरार।",
    );
    expect(blanks).toEqual(["क्रेता 2 का आधार"]);
  });

  it("what stays blank is listed, only for what the text prints; a mode without its own line uses the office line", () => {
    const { values: v, blanks } = values({
      plot: { ...SETUP.plots[0]!, north: null },
      instalments: [
        { date: "2026-10-01", amount: 50_000, mode: "dd", ref: "" },
        { date: "2026-10-02", amount: 1_200_000, mode: "rtgs", ref: "R9" },
      ],
      expenseBy: null,
      deedDate: null,
    });
    expect(v.PAYMENT_LINES).toBe("50,000/- रूपये ____ के डी.डी. क्रमांक ____ दिनांक 01.10.2026 के द्वारा।\nदिनांक 02.10.2026 को रूपये 12,00,000/- आर.टी.जी.एस./एन.ई.एफ.टी. (R9) द्वारा।");
    expect(blanks).toEqual(["भुगतान 1 का बैंक", "भुगतान 1 का नंबर", "उत्तर की सीमा", "पंजीयन खर्च कौन देगा", "विलेख दिनांक"]);
    expect(values({ template: "{{DEED_DATE}}", deedDate: null, buyers: [], instalments: [], expenseBy: null }).blanks).toEqual(["विलेख दिनांक"]);
    expect(fillTemplate("{{EAST}} {{X}}", { EAST: "{{WEST}}", WEST: "?" })).toBe("{{WEST}} {{X}}");
  });

  it("plots without a block: label, title, the standard block, what the company writes", () => {
    expect(plotLabel("", "7", "PLOT")).toBe("प्लाट 7");
    expect(plotLabel("", "TF-16", "SHOP")).toBe("यूनिट TF-16");
    expect(deedTitle("सूर्या एन्क्लेव", "", "7", "श्याम")).toBe("विक्रय पत्र — सूर्या एन्क्लेव प्लाट 7 — श्याम");
    expect(plotBlock({ block: "", plotNo: "7", ewFt: 30, nsFt: 50, areaSqft: 1500 })).toMatch(/^प्लाट क्रमांक - 7\nक्षेत्रफल/);
    expect(parsePlotRef("प्लाट ९५", false)).toEqual({ block: "", plotNo: "95" });
    expect(parsePlotRef("95a", false)).toEqual({ block: "", plotNo: "95A" });
    expect(parsePlotRef("95 लाख", false)).toBeNull();
    expect(parsePlotRef("95")).toBeNull();
    expect(parseCompanySale("बिक्री प्लाट 95\nक्रेता: श्याम पुत्र श्री मोहन\nराशि: 15 लाख", false)).toMatchObject({ plot: { block: "", plotNo: "95" }, amount: 1_500_000 });
  });

  it("plot master in metres (columns say so), already sold plots, no block column needed", () => {
    expect(metresToFeet(9.14)).toBe(30);
    expect(metresToFeet(9.2)).toBe(30.1837);
    expect(sqmToSqft(139.29, 30, 50)).toBe(1500);
    expect(sqmToSqft(100, null, null)).toBe(1076.39);
    const head = ["ब्लॉक", "प्लाट क्रमांक", "पूर्व-पश्चिम (मीटर)", "उत्तर-दक्षिण मीटर", "क्षेत्रफल (वर्गमीटर)", "पूर्व", "स्थिति"];
    const r = parsePlots([head, ["", "7", "9.14", "15.24", "139.29", "प्लाट 8", "बिका"], ["", "8", "9.2", "15.24", "", "", "उपलब्ध"], ["", "7", "", "", "", "", ""]], false);
    expect(r.plots).toEqual([
      { row: 2, block: "", plotNo: "7", ewFt: 30, nsFt: 50, areaSqft: 1500, east: "प्लाट 8", west: null, north: null, south: null, corner: false, floor: null, status: "SOLD" },
      { row: 3, block: "", plotNo: "8", ewFt: 30.1837, nsFt: 50, areaSqft: null, east: null, west: null, north: null, south: null, corner: false, floor: null },
    ]);
    expect(r.errors).toEqual([{ row: 4, reason: "प्लाट 7 दो बार है।" }]);
    // Both units in the file: feet are taken.
    expect(parsePlots([["प्लाट", "क्षेत्रफल (वर्गमीटर)", "क्षेत्रफल (वर्गफुट)"], ["1", "139.29", "1,500"]], false).plots[0]!.areaSqft).toBe(1500);
    // The same file for a colony with blocks still needs them.
    expect(parsePlots([head, ["", "7"]]).errors[0]!.reason).toContain("ब्लॉक");
  });

  it("old deeds of such a colony: metres read as feet, plots placed without a block, the maintenance paragraph found", () => {
    const old = DEED.replace("मासिक मेन्टीनेंस", "\n\nयह कि, मासिक मेन्टीनेंस").replace(" यानि 1500 वर्गफुट", "");
    const f = colonyDeedFacts(old);
    expect(f.plot).toMatchObject({ plotNo: "7", ewFt: 30, nsFt: 50, areaSqft: 1500, east: "प्लाट 8" });
    expect(f.maintenance).toHaveLength(1);
    const deeds = [
      { id: "d1", title: "सूर्या 7", content: old },
      { id: "d2", title: "सूर्या 9", content: old.replace("प्लाट क्रमांक - 7", "प्लाट क्रमांक - ए-9") },
    ];
    const s = buildSetupSuggestion(deeds, ["सूर्या एन्क्लेव"], "PLOT", false);
    expect(s.plots.map((p) => [p.block, p.plotNo])).toEqual([["", "7"]]);
    expect(s.unplaced).toEqual([{ plotNo: "A-9", from: { deedId: "d2", title: "सूर्या 9" }, reason: "प्लाट नंबर ब्लॉक के साथ लिखा है" }]);
    // A colony with blocks: the same deed is not placed.
    expect(buildSetupSuggestion(deeds.slice(0, 1), ["सूर्या एन्क्लेव"], "PLOT").unplaced[0]!.reason).toBe("ब्लॉक नहीं मिला");
  });

  it("duty by the office calculator; fee 1% only when every buyer is a woman", () => {
    const p = { kind: "PLOT", guidelineSno: ROW.sno, guidelineRatePerSqm: null };
    const plot = { ewFt: 30, nsFt: 50, areaSqft: 1500, corner: false };
    const want = stampDuty(ROW.pr * 139.3545, ROW, 9_000_000);
    const d = colonyDuty(p, plot, 9_000_000, [{ relation: "पुत्र" }, { relation: "पत्नी" }])!;
    expect(d).toMatchObject({ guideline: Math.ceil(ROW.pr * 139.3545), stampDuty: want.male.stampDuty, registration: want.male.registration, total: want.male.total, allWomen: false });
    expect(colonyDuty(p, plot, 9_000_000, [{ relation: "पत्नी" }])).toMatchObject({ registration: want.female.registration, allWomen: true });
    expect(colonyDuty({ ...p, guidelineSno: null, guidelineRatePerSqm: 9000 }, plot, 9_000_000, [])).toBeNull();
  });
});

/** In-memory Prisma for the service. */
function fakePrisma() {
  const t: Record<string, any[]> = {};
  let seq = 0;
  const match = (row: any, where: any = {}): boolean =>
    Object.entries(where).every(([k, v]: [string, any]) => (v && typeof v === "object" ? ("not" in v ? row[k] !== v.not : "in" in v ? v.in.includes(row[k]) : true) : row[k] === v));
  const model = (name: string, defaults: Record<string, unknown> = {}) => {
    const rows = (t[name] ??= []);
    return {
      findMany: async (a: any = {}) => rows.filter((r) => match(r, a.where)),
      findFirst: async (a: any = {}) => rows.filter((r) => match(r, a.where)).sort((x, y) => (a.orderBy?.number === "desc" ? y.number - x.number : 0))[0] ?? null,
      count: async (a: any = {}) => rows.filter((r) => match(r, a.where)).length,
      create: async (a: any) => {
        const row = { id: `${name}-${++seq}`, createdAt: new Date(), ...defaults, ...a.data };
        rows.push(row);
        return row;
      },
      update: async (a: any) => Object.assign(rows.find((r) => match(r, a.where)), a.data),
    };
  };
  return {
    t,
    colonyProject: model("colonyProject", { live: false, hasBlocks: true, ownerOnly: false, wording: {} }),
    colonyPlot: model("colonyPlot", { status: "AVAILABLE" }),
    colonySale: model("colonySale", { status: "DRAFT", deedId: null, source: "web", expenseBy: null, deedDate: null }),
    deedTemplate: model("deedTemplate"),
    membership: { findFirst: async () => ({ id: "m", userId: "u", organizationId: "org-1", role: "OWNER", user: { id: "u", fname: "O", lname: "W" } }) },
  } as any;
}

describe("a colony's own wording: service", () => {
  let prisma: any;
  const svc = (role = "OWNER") => new ColonyService(prisma, { get: () => ({ userId: "u1", organizationId: "org-1", membershipId: "m", role }) } as any);
  const user = { id: "u1", email: "o@x", role: "ADMIN" as const, name: "Owner" };
  const setup = (patch: object = {}) => ColonySetupFile.parse({ ...SETUP, project: { ...SETUP.project, ...patch } });

  beforeEach(() => {
    vi.stubEnv("DATA_ENC_KEY", "c".repeat(64));
    vi.stubEnv("WA_DEFAULT_ORG_ID", "org-1");
    prisma = fakePrisma();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("setup file: owner only; a ready project with its plots; again = updated, never frees a plot; never a live project", async () => {
    await expect(svc("ADMIN").importSetup(setup())).rejects.toBeInstanceOf(ForbiddenException);
    const r = await svc().importSetup(setup());
    expect(r.plots).toEqual({ added: 2, updated: 0, errors: [] });
    expect(r.project).toMatchObject({ name: "सूर्या एन्क्लेव", hasBlocks: false, ownerOnly: true, live: false, readiness: [], wording: WORDING });
    const plots = await svc().plots(r.project.id);
    expect(plots.map((p) => [p.plotNo, p.status])).toEqual([["7", "AVAILABLE"], ["8", "SOLD"]]);
    await svc().createSale(r.project.id, SALE(plots[0]!.id));
    const again = await svc().importSetup(setup({ village: "नया ग्राम" }));
    expect(again.plots).toEqual({ added: 0, updated: 2, errors: [] });
    expect(again.project).toMatchObject({ id: r.project.id, village: "नया ग्राम" });
    expect((await svc().plots(r.project.id)).map((p) => p.status)).toEqual(["DRAFTED", "SOLD"]);
    // Sold by an old deed, "available" in the file: stays sold.
    const { status: _s, ...eight } = SETUP.plots[1]!;
    await svc().importSetup(ColonySetupFile.parse({ ...SETUP, plots: [eight] }));
    expect((await svc().plots(r.project.id)).map((p) => p.status)).toEqual(["DRAFTED", "SOLD"]);
    await svc().setLive(r.project.id, true);
    await expect(svc().importSetup(setup())).rejects.toBeInstanceOf(BadRequestException);
    expect(ColonySetupFile.safeParse({ project: SETUP.project }).success).toBe(false);
  });

  it("while testing only the owner sees it: list, by id, sales, WhatsApp company number; staff after the owner says so", async () => {
    const { project } = await svc().importSetup(setup());
    const plot = (await svc().plots(project.id))[0]!;
    const sale = await svc().createSale(project.id, SALE(plot.id));
    for (const role of ["ADMIN", "EMPLOYEE"]) {
      expect(await svc(role).projects()).toEqual([]);
      await expect(svc(role).dashboard(project.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(svc(role).sales(project.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(svc(role).createSale(project.id, SALE(plot.id))).rejects.toBeInstanceOf(NotFoundException);
      await expect(svc(role).createDeed(project.id, sale.id, user)).rejects.toBeInstanceOf(NotFoundException);
    }
    await expect(svc("ADMIN").previewDeed(project.id, sale.id)).rejects.toBeInstanceOf(NotFoundException);
    expect(await svc().isCompanyNumber("919222222222")).toBe(false);
    expect(await svc().handleCompany("919222222222", "स्थिति")).toBeNull();
    // The owner's own "कंपनी मोड" reaches it.
    const own = svc();
    own.startOwnerCompanyMode("919999900000");
    expect((await own.handleCompany("919999900000", "सूर्या एन्क्लेव 8"))![0]).toContain("सूर्या एन्क्लेव प्लाट 8: बिक चुका");

    // An admin's save never changes it; the owner's does.
    const { id: _i, live: _l, readiness: _r, createdAt: _c, ...input } = project;
    await svc().update(project.id, { ...input, ownerOnly: false });
    expect((await svc("EMPLOYEE").projects()).map((p) => p.name)).toEqual(["सूर्या एन्क्लेव"]);
    expect((await svc("ADMIN").update(project.id, { ...input, ownerOnly: true })).ownerOnly).toBe(false);
    expect(await svc().isCompanyNumber("919222222222")).toBe(true);
  });

  it("the deed keeps the colony's wording to the letter; the preview is the same text and saves nothing", async () => {
    const { project } = await svc().importSetup(setup());
    const plot = (await svc().plots(project.id))[0]!;
    const s = await svc().createSale(project.id, SALE(plot.id));
    expect(s).toMatchObject({ plotLabel: "प्लाट 7", title: "विक्रय पत्र — सूर्या एन्क्लेव प्लाट 7 — श्याम सुंदर", expenseBy: "BUYER", deedDate: "2026-10-05" });
    expect(s.checks.map((c) => c.code).filter((c) => c !== "belowGuideline")).toEqual(["notLive"]);
    const p = await svc().previewDeed(project.id, s.id);
    expect(p.content).toBe(DEED);
    expect(p.blanks).toEqual([]);
    expect(p.duty!.total).toBe(p.duty!.stampDuty + p.duty!.registration);
    expect(prisma.t.deedTemplate).toHaveLength(0);
    await expect(svc().createDeed(project.id, s.id, user)).rejects.toThrow(/लाइव/);
    await svc().setLive(project.id, true);
    await svc().createDeed(project.id, s.id, user);
    expect(prisma.t.deedTemplate[0]).toMatchObject({ title: s.title, content: DEED });
    expect(DEED).not.toMatch(/2345|\{\{/);
  });

  it("an unfinished sale: what will be blank is a warning; left-out fields stay as they were", async () => {
    const { project } = await svc().importSetup(setup());
    const plot = (await svc().plots(project.id))[0]!;
    const { expenseBy: _e, deedDate: _d, ...bare } = SALE(plot.id);
    const s = await svc().createSale(project.id, bare);
    const blanks = s.checks.find((c) => c.code === "deedBlanks");
    expect(blanks).toMatchObject({ level: "warning" });
    expect(blanks!.message).toBe("डीड में ये जगहें खाली (____) रहेंगी: पंजीयन खर्च कौन देगा, विलेख दिनांक।");
    expect((await svc().previewDeed(project.id, s.id)).content).toContain("इति दिनांक ____");
    await svc().updateSale(project.id, s.id, SALE(plot.id, { expenseBy: "SELLER" }));
    const kept = await svc().updateSale(project.id, s.id, bare);
    expect(kept).toMatchObject({ expenseBy: "SELLER", deedDate: "2026-10-05" });
  });

  it("not ready for live with a marker nobody fills", async () => {
    const { project } = await svc().importSetup(setup({ template: `${TEMPLATE}\n{{PLOTNO}}` }));
    expect(project.readiness.join(" ")).toContain("{{PLOTNO}}");
    await expect(svc().setLive(project.id, true)).rejects.toThrow(/PLOTNO/);
  });

  it("a company paper: no deed by itself while the bank or who pays is not known", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    const { project } = await svc().importSetup(setup({ ownerOnly: false }));
    await svc().setLive(project.id, true);
    const raw = { project: "सूर्या एन्क्लेव", plot: { block: null, plotNo: "7" }, buyers: [BUYER], consideration: 1_250_000, instalments: [{ date: "2026-10-05", amount: 1_250_000, mode: "dd", ref: "7788" }], partner: null };
    const wa = new ColonyService(prisma, { get: () => undefined, set: vi.fn(), run: (fn: () => any) => fn() } as any, { extract: async () => raw } as any);
    const r = await wa.handleCompanyFile("919222222222", [{ buf: Buffer.from("x"), mime: "image/jpeg" }], "");
    expect(r!.replies[0]).toContain("प्लाट 7");
    expect(r!.replies[0]).toContain("• भुगतान का बैंक");
    expect(r!.replies[0]).toContain("• पंजीयन खर्च कौन देगा");
    expect(r!.replies[0]).not.toContain("विलेख दिनांक");
    expect(prisma.t.deedTemplate).toHaveLength(0);
  });

  it("plots and sales from Excel / CSV without a block column", async () => {
    const { project } = await svc().importSetup(setup());
    const csv = (s: string) => ({ buffer: Buffer.from(s), originalname: "x.csv" });
    expect(await svc().importPlots(project.id, csv("प्लाट क्रमांक,पूर्व-पश्चिम (मीटर),उत्तर-दक्षिण (मीटर),स्थिति\n7,9.14,15.24,बिका\n21,9.14,15.24,\n"))).toEqual({ added: 1, updated: 1, errors: [] });
    expect((await svc().plots(project.id)).map((p) => [p.plotNo, p.ewFt, p.status])).toEqual([["7", 30, "SOLD"], ["8", 30, "SOLD"], ["21", 30, "AVAILABLE"]]);
    const r = await svc().importSales(project.id, csv("प्लाट,क्रेता,पिता,राशि,भुगतान दिनांक,माध्यम\n21,श्याम,मोहन,500000,01.10.2026,RTGS\n99,राम,मोहन,1,01.10.2026,RTGS\n"));
    expect(r).toEqual({ added: 1, updated: 0, errors: [{ row: 3, reason: "प्लाट 99 प्लाट मास्टर में नहीं।" }] });
  });

  it("a colony on the office's 4 blocks is as before: preview masks the Aadhaar, the deed carries it", async () => {
    const p = await svc().create({
      ...FLORA_CITY_DEFAULTS,
      partners: [{ key: "a", label: "अ", text: "मेसर्स क द्वारा भागीदार श्री ख" }],
      devPermissions: ["अनुमति 1"],
      maintenanceClauses: ["रखरखाव 1"],
      template: "{{PARTNER}}\n\n{{BUYER}}\n\n{{PLOT}}\n{{BOUNDARY}}\n\n{{PAYMENT}}\n\n{{DEV_PERMISSION}}\n\n{{MAINTENANCE}}",
    });
    expect(p).toMatchObject({ hasBlocks: true, ownerOnly: false, wording: { buyer: "", payments: {} } });
    await svc().importPlots(p.id, { buffer: Buffer.from("ब्लॉक,प्लाट,पूर्व-पश्चिम,उत्तर-दक्षिण\nE,47,30,50\n"), originalname: "p.csv" });
    const plot = (await svc().plots(p.id))[0]!;
    const s = await svc().createSale(p.id, { ...SALE(plot.id), partnerKey: "a" });
    expect(s.checks.some((c) => c.code === "deedBlanks")).toBe(false);
    const view = await svc().previewDeed(p.id, s.id);
    expect(view.content).toContain("क्रेता पक्ष - श्री श्याम सुंदर पुत्र श्री मोहन लाल (आधार नं. XXXX XXXX 0123)");
    expect(view.content).toContain("2. दिनांक 05.10.2026 को रूपये 12,00,000/- डिमांड ड्राफ्ट (7788) द्वारा");
    expect(view.blanks).toEqual(["4 जगह ____"]);
    await svc().setLive(p.id, true);
    await svc().createDeed(p.id, s.id, user);
    expect(prisma.t.deedTemplate[0].content).toBe(view.content.replace("XXXX XXXX 0123", "2345 6789 0123"));
  });
});
