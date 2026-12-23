import { randomUUID } from "node:crypto";
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from "@nestjs/common";
import { ClsService } from "nestjs-cls";
import type { Prisma } from "@prisma/client";
import {
  BLANK,
  COLONY_MAX_PHOTOS,
  type ColonyBuyer,
  type ColonyCheck,
  type ColonyDashboard,
  type ColonyDeedPreview,
  type ColonyImportResult,
  type ColonyPartner,
  type ColonyPhotoForm,
  type ColonyPhotoResult,
  type ColonyPlot,
  type ColonyProject,
  type ColonyProjectInput,
  type ColonySale,
  type ColonySaleInput,
  type ColonyGuidelineRow,
  type ColonySetupFile,
  type ColonySetupResult,
  type ColonySetupSuggestion,
  type ColonySoldPlotsInput,
  ColonyWording,
  type Instalment,
  usesOwnWording,
} from "@sampada/shared";
import { boundaryNamesSelf, buildSetupSuggestion, colonyDuty, colonyGuideline, devanagariForms, duplicateClauses, guidelineCandidates, MAINT_RE, templateLeftovers } from "./colony-setup.js";
import type { StaffUser } from "../auth/jwt-staff.guard.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { tenantCreateData } from "../prisma/tenant-scope.extension.js";
import { requireTenantContext } from "../tenant/current-tenant.js";
import { TENANT_KEY } from "../tenant/tenant-context.js";
import {
  ColonyPaperExtractor,
  isLockedPdf,
  isMaskedAadhaar,
  isTooHeavy,
  joinReads,
  LOCKED_PDF,
  mapPaper,
  matchPartner,
  mergeSale,
  type PaperFile,
  type PaperSale,
  type SaleBuyer,
  saleGaps,
  saysSomething,
} from "./colony-paper.js";
import type { TenantContext } from "../tenant/tenant-context.js";
import { normalizePhone } from "../tasks/tasks.service.js";
import { decrypt, encrypt, mask } from "../whatsapp/pii-crypto.js";
import { maskPhone } from "../whatsapp/webhook-diagnostics.js";
import {
  boundaryBlock,
  buyerBlock,
  DEED_DATE_LABEL,
  deedTitle,
  fillTemplate,
  missingMarkers,
  ownWordingValues,
  parseCompanySale,
  parsePlotRef,
  parsePlots,
  parseUnitRef,
  paymentBlock,
  plotBlock,
  plotLabel,
  readTable,
  saleChecks,
  saleLines,
  suggestTemplate,
  unknownMarkers,
} from "./colony-rules.js";

const isManager = (role: string) => role === "OWNER" || role === "ADMIN";
/** A project still being tested is there for the owner only. */
const maySee = (p: { ownerOnly?: boolean | null }, role: string) => !p.ownerOnly || role === "OWNER";
/** A plotted colony that numbers its plots without a block ("प्लाट 95"). */
const blockless = (p: { kind: string; hasBlocks?: boolean | null }) => p.kind !== "SHOP" && p.hasBlocks === false;
type BuyerStored = Omit<SaleBuyer, "aadhaar" | "pan"> & { aadhaar: string | null; pan: string | null };
interface PlotRef {
  block: string;
  plotNo: string;
}
type CompanyReply = { replies: string[]; ownerAlert: string | null };
const say = (...replies: string[]): CompanyReply => ({ replies, ownerAlert: null });
/** Company mode remembers what it was talking about this long. */
const HALF_HOUR = 30 * 60_000;
const YES = /^\s*(हाँ|हां|हा|जी हाँ|जी हां|haan|han|haa|ha|yes|yep|सही|sahi|यही|yahi)(\s+(जी|ji|है|hai|सही|sahi|यही|yahi))*\s*[.।!]*\s*$/i;
/** A text that says something of a sale (not "ok" / "धन्यवाद"). */
const SALE_WORDS = /[\d०-९]|खर्च|kharch|expense|क्रेता|kreta|विक्रेता|vikreta|भागीदार|partner|नाम|naam|name|पता|pata|address|पुत्र|putr|पत्नी|patni|नकद|cash|चै?क|cheque/i;
/** Blanks of the colony's own wording that saleGaps already names in its own words. */
const TOLD_BY_GAPS = /^(प्रतिफल राशि|भुगतान का विवरण|क्रेता( \d)?( का नाम| का आधार| के पिता \/ पति का नाम| का संबंध.*)?)$/;
/** What a sale says, as stored. */
interface SaleFacts {
  partnerKey: string;
  buyers: BuyerStored[];
  consideration: number;
  instalments: Instalment[];
  expenseBy?: string | null;
  deedDate?: string | null;
}

/**
 * Colony auto-draft. Setup (project master, plot import, template) is
 * OWNER/ADMIN; "live" is OWNER only; any staff member enters sales and
 * creates deeds once the project is live. An "ownerOnly" project (still being
 * tested) does not exist for anyone but the owner. Company people write on
 * WhatsApp (company mode). Aadhaar/PAN are stored encrypted and never logged.
 */
@Injectable()
export class ColonyService {
  private readonly log = new Logger("Colony");
  private readonly orgId = process.env.WA_DEFAULT_ORG_ID ?? "";
  /** Company number → the project it last wrote about (company mode, several projects). */
  private readonly lastProject = new Map<string, { id: string; until: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
    @Optional() private readonly paper?: ColonyPaperExtractor,
  ) {}

  private manager(): TenantContext {
    const t = requireTenantContext(this.cls);
    if (!isManager(t.role)) throw new ForbiddenException("केवल मालिक या एडमिन।");
    return t;
  }

  private async project(id: string, t: TenantContext) {
    const p = await this.prisma.colonyProject.findFirst({ where: { id, organizationId: t.organizationId } });
    if (!p || !maySee(p, t.role)) throw new NotFoundException("प्रोजेक्ट नहीं मिला।");
    return p;
  }

  private async readiness(p: any): Promise<string[]> {
    const out: string[] = [];
    const miss = missingMarkers(p.template ?? "");
    if (miss.length) out.push(`मानक टेक्स्ट में ये हिस्से चिह्नित नहीं: ${miss.join(", ")}`);
    const unknown = unknownMarkers(p.template ?? "", p.wording as ColonyWording);
    if (unknown.length) out.push(`अनजान चिह्न (डीड में ऐसे ही छप जाएँगे): ${unknown.join(", ")}`);
    const partners = (p.partners as ColonyPartner[]) ?? [];
    if (!partners.length || partners.some((x) => x.text.includes("____"))) out.push("भागीदारों का पूरा विवरण भरें।");
    const tpl = String(p.template ?? "");
    const filled = (k: "devPermissions" | "maintenanceClauses") => ((p[k] as string[]) ?? []).some((x) => x.trim());
    // A marker with empty fields would drop the whole paragraph from every deed.
    if (tpl.includes("{{DEV_PERMISSION}}") && !filled("devPermissions")) out.push("मानक टेक्स्ट में {{DEV_PERMISSION}} है पर विकास अनुमति के खाने खाली हैं — पूरा पैरा डीड से छूट जाएगा।");
    if (!tpl.includes("{{DEV_PERMISSION}}") && !filled("devPermissions") && !/अनुमति|स्वीकृति|अनुज्ञा/.test(tpl)) out.push("विकास अनुमति न मानक टेक्स्ट में है न खानों में — भरें।");
    // One maintenance clause is enough (the second is optional); it must appear only once in the deed.
    if (tpl.includes("{{MAINTENANCE}}") && !filled("maintenanceClauses")) out.push("मानक टेक्स्ट में {{MAINTENANCE}} है पर रखरखाव की शर्त खाली है — भरें (एक काफ़ी है)।");
    if (!tpl.includes("{{MAINTENANCE}}") && !filled("maintenanceClauses") && !MAINT_RE.test(tpl)) out.push("रखरखाव की शर्त भरें (एक काफ़ी है)।");
    const left = templateLeftovers(tpl);
    if (left.length) out.push(`मानक टेक्स्ट में किसी पुरानी बिक्री की बातें बची हैं: ${left.join(", ")}।`);
    const dup = contentChecks({ ...p, template: p.template ?? "" }, null).find((c) => c.code === "duplicateClause");
    if (dup) out.push(dup.message);
    if (!(await this.prisma.colonyPlot.count({ where: { projectId: p.id } }))) out.push('प्लाट मास्टर भरें — Excel/CSV आयात, या सेटअप → "पुरानी डीड से Setup भरें" → बिके प्लाट आयात।');
    return out;
  }

  private async projectItem(p: any): Promise<ColonyProject> {
    return {
      id: p.id,
      name: p.name,
      kind: p.kind === "SHOP" ? "SHOP" : "PLOT",
      village: p.village,
      ward: p.ward ?? "",
      surveyNos: p.surveyNos ?? "",
      aliases: p.aliases ?? "",
      guidelineSno: p.guidelineSno ?? null,
      developer: p.developer,
      partners: (p.partners as ColonyPartner[]) ?? [],
      devPermissions: (p.devPermissions as string[]) ?? [],
      maintenanceClauses: (p.maintenanceClauses as string[]) ?? [],
      guidelineRatePerSqm: p.guidelineRatePerSqm,
      template: p.template,
      templateDeedId: p.templateDeedId,
      companyNumbers: (p.companyNumbers as string[]) ?? [],
      hasBlocks: p.hasBlocks !== false,
      ownerOnly: !!p.ownerOnly,
      wording: ColonyWording.parse(p.wording ?? {}),
      live: p.live,
      readiness: await this.readiness(p),
      createdAt: p.createdAt.toISOString(),
    };
  }

  // ---------- projects ----------
  async projects(): Promise<ColonyProject[]> {
    const t = requireTenantContext(this.cls);
    const rows = await this.prisma.colonyProject.findMany({ where: { organizationId: t.organizationId }, orderBy: { createdAt: "asc" } });
    return Promise.all(rows.filter((r) => maySee(r, t.role)).map((r) => this.projectItem(r)));
  }

  /** Saving a standard text that still carries one old sale's amount / UTR / cheque / DD / block line is refused. */
  private checkTemplate(template: string) {
    const left = templateLeftovers(template);
    if (left.length) throw new BadRequestException(`मानक टेक्स्ट में किसी पुरानी बिक्री की बातें बची हैं: ${left.join(", ")} — इन्हें {{PLOT}} / {{PAYMENT}} से बदलें।`);
  }

  async create(input: ColonyProjectInput): Promise<ColonyProject> {
    const t = this.manager();
    this.checkTemplate(input.template);
    if (await this.prisma.colonyProject.findFirst({ where: { organizationId: t.organizationId, name: input.name } })) {
      throw new BadRequestException("इस नाम का प्रोजेक्ट पहले से है।");
    }
    const row = await this.prisma.colonyProject.create({ data: { organizationId: t.organizationId, ...this.projectData(input, t.role) } });
    this.log.log(`project created: ${row.name}`);
    return this.projectItem(row);
  }

  async update(id: string, input: ColonyProjectInput): Promise<ColonyProject> {
    const t = this.manager();
    this.checkTemplate(input.template);
    await this.project(id, t);
    const row = await this.prisma.colonyProject.update({ where: { id }, data: this.projectData(input, t.role) });
    return this.projectItem(row);
  }

  private projectData(i: ColonyProjectInput, role: string) {
    return {
      name: i.name,
      kind: i.kind,
      village: i.village,
      ward: i.ward,
      surveyNos: i.surveyNos,
      aliases: i.aliases,
      guidelineSno: i.guidelineSno,
      developer: i.developer,
      partners: i.partners as any,
      devPermissions: i.devPermissions as any,
      maintenanceClauses: i.maintenanceClauses as any,
      guidelineRatePerSqm: i.guidelineRatePerSqm,
      template: i.template,
      templateDeedId: i.templateDeedId,
      companyNumbers: i.companyNumbers.map((n) => normalizePhone(n)).filter((n): n is string => !!n) as any,
      // Left out = unchanged.
      ...(i.hasBlocks === undefined ? {} : { hasBlocks: i.hasBlocks }),
      ...(i.wording === undefined ? {} : { wording: i.wording as any }),
      ...(i.ownerOnly === undefined || role !== "OWNER" ? {} : { ownerOnly: i.ownerOnly }),
    };
  }

  /**
   * A whole project from one setup file (OWNER only): created, or -- while it is
   * not live -- updated by name; its plots added / updated. The file can mark a
   * free plot sold, never free a sold one.
   */
  async importSetup(input: ColonySetupFile): Promise<ColonySetupResult> {
    const t = requireTenantContext(this.cls);
    if (t.role !== "OWNER") throw new ForbiddenException("सेटअप फ़ाइल केवल मालिक लगा सकते हैं।");
    const existing = await this.prisma.colonyProject.findFirst({ where: { organizationId: t.organizationId, name: input.project.name } });
    if (existing?.live) throw new BadRequestException("यह प्रोजेक्ट लाइव है — पहले लाइव बंद करें, फिर सेटअप फ़ाइल लगाएँ।");
    const project = existing ? await this.update(existing.id, input.project) : await this.create(input.project);
    const plots: ColonyImportResult = { added: 0, updated: 0, errors: [] };
    for (const { status, ...x } of input.plots) {
      const data = { ...x, block: blockless(project) ? "" : x.block.toUpperCase() };
      const old = await this.prisma.colonyPlot.findFirst({ where: { projectId: project.id, block: data.block, plotNo: x.plotNo } });
      if (old) {
        await this.prisma.colonyPlot.update({ where: { id: old.id }, data: old.status === "AVAILABLE" ? { ...data, status } : data });
        plots.updated++;
      } else {
        await this.prisma.colonyPlot.create({ data: { organizationId: t.organizationId, projectId: project.id, ...data, status } });
        plots.added++;
      }
    }
    this.log.log(`setup file: ${project.name}, plots +${plots.added} ~${plots.updated}`);
    return { project: await this.projectItem(await this.project(project.id, t)), plots };
  }

  /** OWNER only; going live needs a complete project. */
  async setLive(id: string, live: boolean): Promise<ColonyProject> {
    const t = requireTenantContext(this.cls);
    if (t.role !== "OWNER") throw new ForbiddenException("प्रोजेक्ट को लाइव केवल मालिक कर सकते हैं।");
    const p = await this.project(id, t);
    if (live) {
      const r = await this.readiness(p);
      if (r.length) throw new BadRequestException(`अभी लाइव नहीं हो सकता: ${r.join(" ")}`);
    }
    const row = await this.prisma.colonyProject.update({ where: { id }, data: { live } });
    this.log.log(`project ${row.name}: live=${live}`);
    return this.projectItem(row);
  }

  /** Template suggested from an old deed of the project (owner checks it before saving). */
  async suggest(deedId: string): Promise<{ template: string; found: string[]; missing: string[] }> {
    this.manager();
    const deed = await this.prisma.deedTemplate.findFirst({ where: { id: deedId }, select: { content: true } });
    if (!deed) throw new NotFoundException("डीड नहीं मिली।");
    const s = suggestTemplate(deed.content);
    return { ...s, missing: missingMarkers(s.template) };
  }

  // ---------- plots ----------
  async plots(projectId: string): Promise<ColonyPlot[]> {
    const t = requireTenantContext(this.cls);
    await this.project(projectId, t);
    const rows = await this.prisma.colonyPlot.findMany({ where: { projectId }, orderBy: [{ block: "asc" }, { plotNo: "asc" }] });
    return rows
      .map((r) => ({ id: r.id, block: r.block, plotNo: r.plotNo, ewFt: r.ewFt, nsFt: r.nsFt, areaSqft: r.areaSqft, east: r.east, west: r.west, north: r.north, south: r.south, corner: r.corner, floor: r.floor, status: r.status as ColonyPlot["status"] }))
      .sort((a, b) => a.block.localeCompare(b.block) || a.plotNo.localeCompare(b.plotNo, undefined, { numeric: true }));
  }

  async importPlots(projectId: string, file: { buffer: Buffer; originalname: string }): Promise<ColonyImportResult> {
    const t = this.manager();
    const project = await this.project(projectId, t);
    let rows: string[][];
    try {
      rows = readTable(file.buffer, file.originalname);
    } catch {
      throw new BadRequestException("फ़ाइल पढ़ी नहीं जा सकी (Excel .xlsx या CSV भेजें)।");
    }
    const { plots, errors } = parsePlots(rows, !blockless(project));
    let added = 0;
    let updated = 0;
    for (const p of plots) {
      const { row: _row, status, ...data } = p;
      const existing = await this.prisma.colonyPlot.findFirst({ where: { projectId, block: p.block, plotNo: p.plotNo } });
      if (existing) {
        // "बिका" in the file marks a free plot; a plot with a sale entered here keeps its status.
        await this.prisma.colonyPlot.update({ where: { id: existing.id }, data: status && existing.status === "AVAILABLE" ? { ...data, status } : data });
        updated++;
      } else {
        await this.prisma.colonyPlot.create({ data: { organizationId: t.organizationId, projectId, ...data, ...(status ? { status } : {}) } });
        added++;
      }
    }
    this.log.log(`plots imported: +${added} ~${updated} errors=${errors.length}`);
    return { added, updated, errors };
  }

  // ---------- sales ----------
  private async nextNumber(projectId: string) {
    const last = await this.prisma.colonySale.findFirst({ where: { projectId }, orderBy: { number: "desc" }, select: { number: true } });
    return (last?.number ?? 0) + 1;
  }

  private storeBuyers(buyers: (SaleBuyer & { storedAs?: number | null })[], old: BuyerStored[] = []): BuyerStored[] {
    return buyers.map(({ storedAs, ...b }, i) => {
      // An empty Aadhaar / PAN on edit keeps the stored one -- of the same person, wherever the page now has them.
      const was = storedAs === null ? undefined : old[storedAs ?? i];
      return {
        ...b,
        aadhaar: b.aadhaar.replace(/\s+/g, "") ? encrypt(b.aadhaar.replace(/\s+/g, "")) : (was?.aadhaar ?? null),
        pan: b.pan.trim() ? encrypt(b.pan.trim().toUpperCase()) : (was?.pan ?? null),
      };
    });
  }

  /** Stored buyers with their numbers readable, in memory only: to put photos into the sale. */
  private readableBuyers(stored: BuyerStored[]): SaleBuyer[] {
    return stored.map((b) => ({ ...b, aadhaar: (b.aadhaar && safeDecrypt(b.aadhaar)) || "", pan: (b.pan && safeDecrypt(b.pan)) || "" }));
  }

  /** What the sale still lacks for its deed (Hindi), the deed's date apart. */
  private gapsOf(p: any, s: SaleFacts, plot: any, unclear: string[] = []): string[] {
    const own = usesOwnWording(p.template ?? "");
    const gaps = saleGaps({
      buyers: s.buyers.map((b) => ({
        name: b.name,
        guardian: b.guardian,
        hasAadhaar: !!b.aadhaar,
        // The colony's own wording prints only the last four digits; the office's line the whole number.
        maskedOnly: !own && !!b.aadhaar && isMaskedAadhaar(safeDecrypt(b.aadhaar) ?? ""),
        relationUnsure: b.relationUnsure,
      })),
      consideration: s.consideration || null,
      instalments: s.instalments,
    });
    const partner = ((p.partners as ColonyPartner[]) ?? []).some((x) => x.key === s.partnerKey);
    // A colony with its own wording also prints the bank, the address …: no deed by itself with a blank in it (but its date).
    const blanks = this.ownWording(p, s, plot).blanks.filter((x) => x !== DEED_DATE_LABEL && !TOLD_BY_GAPS.test(x));
    // A number misread now matters only to a buyer who still has none.
    const open = unclear.filter((u) => (/आधार/.test(u) ? s.buyers.some((b) => !b.aadhaar) : /PAN/.test(u) ? s.buyers.some((b) => !b.pan) : true));
    return [...new Set([...open, ...gaps.filter((g) => !open.some((u) => u.startsWith(`${g} (`))), ...(partner ? [] : ["भागीदार (कंपनी की ओर से कौन हस्ताक्षर करेगा)"]), ...blanks])];
  }

  /** The colony's own wording filled for a sale (and what stays blank); nothing for a colony on the office's 4 blocks. */
  private ownWording(p: any, s: SaleFacts, plot: any): { values: Record<string, string>; blanks: string[] } {
    if (!plot || !usesOwnWording(p.template ?? "")) return { values: {}, blanks: [] };
    return ownWordingValues({
      template: p.template,
      wording: p.wording as ColonyWording,
      plot,
      buyers: s.buyers.map((b) => ({ ...b, aadhaarLast4: this.last4(b) })),
      consideration: s.consideration,
      instalments: s.instalments,
      expenseBy: s.expenseBy,
      deedDate: s.deedDate,
    });
  }

  private last4(b: BuyerStored): string | null {
    return (b.aadhaar && safeMask(b.aadhaar)?.match(/\d{4}$/)?.[0]) || null;
  }

  private async checksFor(sale: SaleFacts & { id?: string; plotId: string }, project: any): Promise<ColonyCheck[]> {
    const plot = await this.prisma.colonyPlot.findFirst({ where: { id: sale.plotId } });
    const other = await this.prisma.colonySale.findFirst({ where: { plotId: sale.plotId, status: { not: "CANCELLED" }, ...(sale.id ? { id: { not: sale.id } } : {}) } });
    const checks = saleChecks({
      consideration: sale.consideration,
      instalments: sale.instalments,
      buyers: sale.buyers.map((b) => ({ ...b, aadhaar: b.aadhaar ? "x" : "", pan: b.pan ? "x" : "" })),
      plot: { areaSqft: plot?.areaSqft ?? null, ewFt: plot?.ewFt ?? null, nsFt: plot?.nsFt ?? null },
      guideline: plot ? colonyGuideline(project, plot) : null,
      otherSaleOfPlot: !!other,
      plotSold: plot?.status === "SOLD",
    });
    if (!((project.partners as ColonyPartner[]) ?? []).some((p) => p.key === sale.partnerKey)) {
      checks.push({ level: "error", code: "partner", message: "भागीदार चुनें।" });
    }
    if (!project.live) checks.push({ level: "warning", code: "notLive", message: "प्रोजेक्ट अभी लाइव नहीं — डीड मालिक के लाइव करने के बाद बनेगी।" });
    checks.push(...contentChecks(project, plot));
    const { blanks } = this.ownWording(project, sale, plot);
    if (blanks.length) checks.push({ level: "warning", code: "deedBlanks", message: `डीड में ये जगहें खाली (${BLANK}) रहेंगी: ${blanks.join(", ")}।` });
    return checks;
  }

  private async saleItem(s: any, project: any): Promise<ColonySale> {
    const plot = await this.prisma.colonyPlot.findFirst({ where: { id: s.plotId } });
    const buyers = (s.buyers as BuyerStored[]).map(({ aadhaar, pan, ...b }) => ({
      ...b,
      aadhaarMasked: aadhaar ? safeMask(aadhaar) : null,
      panMasked: pan ? safeMask(pan) : null,
    }));
    const deed = s.deedId ? await this.prisma.deedTemplate.findFirst({ where: { id: s.deedId }, select: { type: true } }) : null;
    return {
      id: s.id,
      number: s.number,
      plotId: s.plotId,
      plotLabel: plot ? plotLabel(plot.block, plot.plotNo, project.kind) : "—",
      partnerKey: s.partnerKey,
      buyers,
      consideration: s.consideration,
      instalments: s.instalments as Instalment[],
      expenseBy: s.expenseBy ?? null,
      deedDate: s.deedDate ?? null,
      source: s.source,
      status: s.status,
      deedId: s.deedId,
      deedType: deed?.type ?? null,
      title: plot ? deedTitle(project.name, plot.block, plot.plotNo, buyers[0]?.name ?? "", project.kind) : "—",
      checks: s.status === "DRAFT" ? await this.checksFor({ ...s, instalments: s.instalments as Instalment[], buyers: s.buyers as BuyerStored[] }, project) : [],
      createdAt: s.createdAt.toISOString(),
    };
  }

  async sales(projectId: string): Promise<ColonySale[]> {
    const t = requireTenantContext(this.cls);
    const p = await this.project(projectId, t);
    const rows = await this.prisma.colonySale.findMany({ where: { projectId }, orderBy: { number: "desc" }, take: 500 });
    return Promise.all(rows.map((r) => this.saleItem(r, p)));
  }

  async createSale(projectId: string, input: ColonySaleInput, source: "web" | "excel" = "web"): Promise<ColonySale> {
    const t = requireTenantContext(this.cls);
    const p = await this.project(projectId, t);
    const plot = await this.prisma.colonyPlot.findFirst({ where: { id: input.plotId, projectId } });
    if (!plot) throw new BadRequestException("यह प्लाट इस प्रोजेक्ट में नहीं है।");
    const buyers = this.storeBuyers(input.buyers);
    const checks = await this.checksFor({ ...input, buyers }, p);
    if (checks.some((c) => c.code === "doubleSale")) throw new BadRequestException(checks.find((c) => c.code === "doubleSale")!.message);
    const row = await this.prisma.colonySale.create({
      data: {
        organizationId: t.organizationId,
        projectId,
        number: await this.nextNumber(projectId),
        plotId: plot.id,
        partnerKey: input.partnerKey,
        buyers: buyers as any,
        consideration: input.consideration,
        instalments: input.instalments as any,
        expenseBy: input.expenseBy ?? null,
        deedDate: input.deedDate ?? null,
        source,
        createdById: t.userId,
      },
    });
    await this.prisma.colonyPlot.update({ where: { id: plot.id }, data: { status: "DRAFTED" } });
    this.log.log(`sale #${row.number} (${source}) for ${plotLabel(plot.block, plot.plotNo, p.kind)}`);
    return this.saleItem(row, p);
  }

  async updateSale(projectId: string, saleId: string, input: ColonySaleInput): Promise<ColonySale> {
    const t = requireTenantContext(this.cls);
    const p = await this.project(projectId, t);
    const s = await this.prisma.colonySale.findFirst({ where: { id: saleId, projectId } });
    if (!s) throw new NotFoundException("बिक्री नहीं मिली।");
    if (s.status !== "DRAFT") throw new BadRequestException("डीड बन चुकी है — बदलाव डीड में करें।");
    if (input.plotId !== s.plotId) throw new BadRequestException("प्लाट बदलना हो तो यह बिक्री रद्द करके नई दर्ज करें।");
    const buyers = this.storeBuyers(input.buyers, s.buyers as BuyerStored[]);
    const row = await this.prisma.colonySale.update({
      where: { id: saleId },
      data: {
        partnerKey: input.partnerKey,
        buyers: buyers as any,
        consideration: input.consideration,
        instalments: input.instalments as any,
        ...(input.expenseBy === undefined ? {} : { expenseBy: input.expenseBy }),
        ...(input.deedDate === undefined ? {} : { deedDate: input.deedDate }),
      },
    });
    return this.saleItem(row, p);
  }

  /**
   * Aadhaar cards, payment proofs or the company's paper (photos / PDF) → the
   * sale's draft, filled in: a new one for a free plot, or the open one with
   * what the form says now. The files are read in memory and not kept; an
   * Aadhaar number goes from the photo to the encrypted store, never to the page.
   */
  async fillFromPhotos(projectId: string, input: { plotId?: string; saleId?: string; form: ColonyPhotoForm }, files: PaperFile[]): Promise<ColonyPhotoResult> {
    const t = requireTenantContext(this.cls);
    const p = await this.project(projectId, t);
    const old = input.saleId ? await this.prisma.colonySale.findFirst({ where: { id: input.saleId, projectId } }) : null;
    if (input.saleId && !old) throw new NotFoundException("बिक्री नहीं मिली।");
    if (old && old.status !== "DRAFT") throw new BadRequestException("डीड बन चुकी है — बदलाव डीड में करें।");
    const plot = await this.prisma.colonyPlot.findFirst({ where: { id: old?.plotId ?? input.plotId ?? "", projectId } });
    if (!plot) throw new BadRequestException("पहले प्लाट चुनें, फिर फ़ोटो डालें।");
    const label = plotLabel(plot.block, plot.plotNo, p.kind);
    if (!old) {
      const other = await this.prisma.colonySale.findFirst({ where: { plotId: plot.id, status: { not: "CANCELLED" } } });
      if (other) throw new BadRequestException(`${label} की बिक्री #${other.number} पहले से दर्ज है — सूची में उसी को "बदलें" से खोलें।`);
      if (plot.status === "SOLD") throw new BadRequestException(`${label} पहले ही बिक चुका है।`);
    }
    if (!this.paper || !process.env.ANTHROPIC_API_KEY) throw new BadRequestException("फ़ोटो पढ़ने की सुविधा अभी बंद है — जानकारी हाथ से भरें।");
    const open = files.filter((f) => !isLockedPdf(f));
    if (!open.length) throw new BadRequestException(files.length ? LOCKED_PDF : "फ़ोटो नहीं मिली।");
    const raw = await this.paper.extract(open);
    if (!raw) throw new BadRequestException("फ़ोटो पढ़ी नहीं जा सकी। साफ़ फ़ोटो (पूरा कार्ड, सीधा) दोबारा डालें।");
    const read = mapPaper(raw);
    if (!saysSomething(read)) throw new BadRequestException("इन फ़ोटो में आधार, भुगतान या बिक्री की जानकारी नहीं मिली।");

    // The form as it stands (typed, not saved yet) with the numbers the page does not have, then the photos.
    const { form } = input;
    const typed = this.readableBuyers(this.storeBuyers(form.buyers, (old?.buyers as BuyerStored[] | undefined) ?? [])).filter((b) => b.name || b.guardian || b.address || b.aadhaar || b.pan);
    const now = mergeSale({ buyers: typed, consideration: form.consideration || null, instalments: form.instalments.filter((x) => x.amount && x.date) }, read);
    const partners = (p.partners as ColonyPartner[]) ?? [];
    const data = {
      partnerKey: (matchPartner(partners, read.partner) ?? partners.find((x) => x.key === form.partnerKey))?.key ?? "",
      buyers: this.storeBuyers(now.buyers) as any,
      consideration: now.consideration ?? 0,
      instalments: now.instalments as any,
      expenseBy: read.expenseBy ?? form.expenseBy,
      deedDate: form.deedDate,
    };
    const row = old
      ? await this.prisma.colonySale.update({ where: { id: old.id }, data })
      : await this.prisma.colonySale.create({
          data: { organizationId: t.organizationId, projectId, number: await this.nextNumber(projectId), plotId: plot.id, source: "web", createdById: t.userId, ...data },
        });
    if (!old) await this.prisma.colonyPlot.update({ where: { id: plot.id }, data: { status: "DRAFTED" } });
    const missing = this.gapsOf(p, this.facts(row), plot, read.unclear);
    this.log.log(`sale #${row.number} filled from ${open.length} photo(s) on the web, missing=${missing.length}`);
    const paperPlot = read.plot && plotLabel(blockless(p) ? "" : read.plot.block, read.plot.plotNo, p.kind);
    const notes = [
      ...(paperPlot && paperPlot !== label ? [`कागज़ पर ${paperPlot} लिखा है, यहाँ ${label} चुना है — जाँचें।`] : []),
      ...(open.length < files.length ? [LOCKED_PDF] : []),
      ...read.notes,
      ...now.notes,
    ];
    return { sale: await this.saleItem(row, p), notes, missing };
  }

  private facts(row: any): SaleFacts {
    return { ...row, buyers: (row.buyers as BuyerStored[]) ?? [], instalments: (row.instalments as Instalment[]) ?? [] };
  }

  async cancelSale(projectId: string, saleId: string): Promise<ColonySale> {
    const t = requireTenantContext(this.cls);
    const p = await this.project(projectId, t);
    const s = await this.prisma.colonySale.findFirst({ where: { id: saleId, projectId } });
    if (!s) throw new NotFoundException("बिक्री नहीं मिली।");
    if (s.status === "DEED_CREATED" && !isManager(t.role)) throw new ForbiddenException("डीड बनी बिक्री केवल मालिक/एडमिन रद्द कर सकते हैं।");
    const row = await this.prisma.colonySale.update({ where: { id: saleId }, data: { status: "CANCELLED" } });
    const others = await this.prisma.colonySale.count({ where: { plotId: s.plotId, status: { not: "CANCELLED" } } });
    if (!others) await this.prisma.colonyPlot.update({ where: { id: s.plotId }, data: { status: "AVAILABLE" } });
    return this.saleItem(row, p);
  }

  /** Fills the 4 blocks into the colony text and saves the deed (live projects, no error checks). */
  async createDeed(projectId: string, saleId: string, user: StaffUser): Promise<ColonySale> {
    const t = requireTenantContext(this.cls);
    const p = await this.project(projectId, t);
    if (!p.live) throw new BadRequestException("प्रोजेक्ट अभी लाइव नहीं है (मालिक लाइव करेंगे)।");
    const s = await this.prisma.colonySale.findFirst({ where: { id: saleId, projectId } });
    if (!s) throw new NotFoundException("बिक्री नहीं मिली।");
    if (s.status !== "DRAFT") throw new BadRequestException("इस बिक्री की डीड पहले बन चुकी है या बिक्री रद्द है।");
    const buyers = s.buyers as BuyerStored[];
    const instalments = s.instalments as Instalment[];
    const errors = (await this.checksFor({ ...s, buyers, instalments }, p)).filter((c) => c.level === "error");
    if (errors.length) throw new BadRequestException(errors.map((e) => e.message).join(" "));
    const row = await this.makeDeed(p, s, { id: user.id, name: user.name, role: user.role });
    return this.saleItem(row, p);
  }

  /**
   * The deed text without saving anything (OWNER/ADMIN), to test a project
   * before it goes live: with what is still blank, and the duty by the office
   * calculator. Aadhaar / PAN masked.
   */
  async previewDeed(projectId: string, saleId: string): Promise<ColonyDeedPreview> {
    const t = this.manager();
    const p = await this.project(projectId, t);
    const s = await this.prisma.colonySale.findFirst({ where: { id: saleId, projectId } });
    const plot = s && (await this.prisma.colonyPlot.findFirst({ where: { id: s.plotId } }));
    if (!s || !plot) throw new NotFoundException("बिक्री नहीं मिली।");
    const facts = { ...s, buyers: s.buyers as BuyerStored[], instalments: s.instalments as Instalment[] } as SaleFacts;
    const { content, blanks } = this.deedText(p, facts, plot, true);
    const left = content.split(BLANK).length - 1;
    return {
      title: deedTitle(p.name, plot.block, plot.plotNo, facts.buyers[0]?.name ?? "", p.kind),
      content,
      blanks: blanks.length || !left ? blanks : [`${left} जगह ${BLANK}`],
      duty: colonyDuty(p, plot, s.consideration, facts.buyers),
    };
  }

  /** The colony text filled for a sale. `masked`: only the last four characters of an Aadhaar / PAN. */
  private deedText(p: any, s: SaleFacts, plot: any, masked: boolean): { content: string; blanks: string[] } {
    const partner = ((p.partners as ColonyPartner[]) ?? []).find((x) => x.key === s.partnerKey);
    const id = (v: string | null) => (v ? ((masked ? safeMask(v) : safeDecrypt(v)) ?? undefined) : undefined);
    const own = this.ownWording(p, s, plot);
    const content = fillTemplate(p.template, {
      ...own.values,
      BUYER: buyerBlock(s.buyers.map((b) => ({ ...b, aadhaar: "", pan: "", aadhaarText: id(b.aadhaar), panText: id(b.pan) }))),
      PLOT: plotBlock(plot, p.kind),
      BOUNDARY: boundaryBlock(plot, p.kind),
      PAYMENT: paymentBlock(s.consideration, s.instalments),
      PARTNER: partner?.text ?? BLANK,
      DEV_PERMISSION: ((p.devPermissions as string[]) ?? []).filter(Boolean).join("\n"),
      MAINTENANCE: ((p.maintenanceClauses as string[]) ?? []).filter(Boolean).join("\n\n"),
    });
    return { content, blanks: [...(partner ? [] : ["भागीदार"]), ...own.blanks] };
  }

  /** The deed from the colony text (tenant context must be set: DeedTemplate is tenant-scoped). */
  private async makeDeed(p: any, s: any, creator: { id: string; name: string; role: string }) {
    const buyers = s.buyers as BuyerStored[];
    const plot = (await this.prisma.colonyPlot.findFirst({ where: { id: s.plotId } }))!;
    const { content } = this.deedText(p, s, plot, false);
    const deedId = randomUUID();
    await this.prisma.deedTemplate.create({
      data: tenantCreateData<Prisma.DeedTemplateUncheckedCreateInput>({
        id: deedId,
        type: "sale-deed",
        title: deedTitle(p.name, plot.block, plot.plotNo, buyers[0]?.name ?? "", p.kind),
        content,
        status: "active",
        createdById: creator.id,
        createdByName: creator.name,
        createdByRole: creator.role,
        createdAt: new Date(),
      }),
    });
    const row = await this.prisma.colonySale.update({ where: { id: s.id }, data: { status: "DEED_CREATED", deedId } });
    await this.prisma.colonyPlot.update({ where: { id: plot.id }, data: { status: "SOLD" } });
    this.log.log(`sale #${s.number}: deed created`);
    return row;
  }

  /**
   * Excel sales: one row per sale -- ब्लॉक, प्लाट, क्रेता, संबंध, पिता/पति,
   * माता, पता, मोबाइल, ईमेल, राशि, भुगतान दिनांक, माध्यम, भागीदार. Aadhaar
   * is added on the web form.
   */
  async importSales(projectId: string, file: { buffer: Buffer; originalname: string }): Promise<ColonyImportResult> {
    const t = requireTenantContext(this.cls);
    const p = await this.project(projectId, t);
    const rows = readTable(file.buffer, file.originalname);
    const head = (rows[0] ?? []).map((h) => h.trim());
    const col = (re: RegExp) => head.findIndex((h) => re.test(h));
    const c = {
      block: col(/^(ब्लॉक|ब्लाक|block)$/i),
      plot: col(/^(प्ला(ट|ॅट)|plot)/i),
      name: col(/^(क्रेता|खरीदार|buyer)/i),
      rel: col(/^(संबंध|relation)/i),
      guardian: col(/^(पिता|पति|पिता\/पति|father|guardian)/i),
      mother: col(/^(माता|mother)/i),
      address: col(/^(पता|address)/i),
      mobile: col(/^(मोबाइल|mobile)/i),
      email: col(/^(ईमेल|email)/i),
      amount: col(/^(राशि|प्रतिफल|amount)/i),
      date: col(/^(भुगतान\s*दिनांक|दिनांक|date)/i),
      mode: col(/^(माध्यम|mode)/i),
      partner: col(/^(भागीदार|partner)/i),
    };
    const errors: { row: number; reason: string }[] = [];
    let added = 0;
    const noBlock = blockless(p);
    if ((c.block < 0 && !noBlock) || c.plot < 0 || c.name < 0 || c.amount < 0) {
      return { added: 0, updated: 0, errors: [{ row: 1, reason: `${noBlock ? "" : "ब्लॉक, "}प्लाट, क्रेता और राशि के कॉलम चाहिए।` }] };
    }
    const partners = (p.partners as ColonyPartner[]) ?? [];
    for (const [i, r] of rows.slice(1).entries()) {
      const row = i + 2;
      const get = (k: number) => (k >= 0 ? (r[k] ?? "").trim() : "");
      const block = noBlock ? "" : get(c.block).toUpperCase();
      const plot = await this.prisma.colonyPlot.findFirst({ where: { projectId, block, plotNo: get(c.plot) } });
      if (!plot) {
        errors.push({ row, reason: `${noBlock ? "" : `ब्लॉक ${get(c.block)} `}प्लाट ${get(c.plot)} प्लाट मास्टर में नहीं।` });
        continue;
      }
      const amount = Number(get(c.amount).replace(/[^\d]/g, ""));
      const rel = /पत्नी|wife|w\/o/i.test(get(c.rel)) ? "पत्नी" : /पुत्री|daughter|d\/o/i.test(get(c.rel)) ? "पुत्री" : "पुत्र";
      const mode = /नकद|cash/i.test(get(c.mode)) ? "cash" : /चै?क|cheque/i.test(get(c.mode)) ? "cheque" : /upi/i.test(get(c.mode)) ? "upi" : "rtgs";
      const dateRaw = get(c.date).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
      const date = dateRaw ? `${dateRaw[3]}-${dateRaw[2]!.padStart(2, "0")}-${dateRaw[1]!.padStart(2, "0")}` : new Date().toISOString().slice(0, 10);
      const partner = partners.find((x) => x.label === get(c.partner) || x.key === get(c.partner).toLowerCase())?.key ?? partners[0]?.key ?? "";
      try {
        await this.createSale(
          projectId,
          {
            plotId: plot.id,
            partnerKey: partner,
            consideration: amount,
            instalments: [{ date, amount, mode: mode as Instalment["mode"], ref: "" }],
            buyers: [
              {
                name: get(c.name),
                relation: rel as ColonyBuyer["relation"],
                guardian: get(c.guardian),
                motherName: get(c.mother),
                address: get(c.address),
                mobile: get(c.mobile).replace(/\D/g, "").slice(-10),
                email: get(c.email),
                aadhaar: "",
                pan: "",
              },
            ],
          },
          "excel",
        );
        added++;
      } catch (e: any) {
        errors.push({ row, reason: e?.message ?? "दर्ज नहीं हुई" });
      }
    }
    return { added, updated: 0, errors };
  }

  async dashboard(projectId: string): Promise<ColonyDashboard> {
    const t = requireTenantContext(this.cls);
    const p = await this.project(projectId, t);
    const plots = await this.prisma.colonyPlot.findMany({ where: { projectId }, select: { block: true, status: true } });
    const sales = await this.sales(projectId);
    const live = sales.filter((s) => s.status !== "CANCELLED");
    const blocks = [...new Set(plots.map((x) => x.block))].filter(Boolean).sort();
    return {
      project: await this.projectItem(p),
      plots: {
        total: plots.length,
        available: plots.filter((x) => x.status === "AVAILABLE").length,
        drafted: plots.filter((x) => x.status === "DRAFTED").length,
        sold: plots.filter((x) => x.status === "SOLD").length,
        byBlock: blocks.map((b) => ({ block: b, total: plots.filter((x) => x.block === b).length, available: plots.filter((x) => x.block === b && x.status === "AVAILABLE").length })),
      },
      sales: {
        total: live.length,
        deeds: live.filter((s) => s.status === "DEED_CREATED").length,
        consideration: live.reduce((a, s) => a + s.consideration, 0),
        withErrors: live.filter((s) => s.checks.some((c) => c.level === "error")).length,
        withWarnings: live.filter((s) => s.checks.some((c) => c.level === "warning")).length,
      },
    };
  }

  // ---------- Setup from the project's old deeds ----------
  /** The words to find the project's old deeds / to spot it in a message: name + aliases. */
  static names(p: { name: string; aliases?: string | null }): string[] {
    return [p.name, ...String(p.aliases ?? "").split(/[,\n]/)].map((x) => x.trim()).filter((x) => x.length >= 3);
  }

  /**
   * Reads the office's old sale deeds of this project (title / text with the
   * name or an alias; similar titles too, e.g. "phlora siti") and suggests the
   * whole Setup with the deed each value came from. Nothing is saved here.
   */
  async setupSuggest(projectId: string, extra = ""): Promise<ColonySetupSuggestion> {
    const t = this.manager();
    const p = await this.project(projectId, t);
    const base = [...ColonyService.names(p), ...extra.split(",").map((x) => x.trim()).filter((x) => x.length >= 3)];
    // A Latin name also in Devanagari ("FLORA CITY" → "फ्लोरा सिटी", "फ्लोरा"): most deeds are written in Hindi.
    const names = [...new Set([...base, ...base.flatMap((n) => devanagariForms(n))])];
    const generated = new Set(
      (await this.prisma.colonySale.findMany({ where: { projectId, deedId: { not: null } }, select: { deedId: true } })).map((x) => x.deedId),
    );
    // Sale deeds only (never mortgage / agreement deeds); invisible joiners ignored; similar titles too ("phlora siti").
    let ids: string[] = [];
    try {
      const patterns = names.map((n) => `%${n.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      ids = (
        await this.prisma.$unscoped.$queryRaw<{ id: string }[]>`
          SELECT id FROM "DeedTemplate"
          WHERE "organizationId" = ${t.organizationId} AND status = 'active' AND type = 'sale-deed'
            AND (translate(title || ' ' || content, chr(8203) || chr(8204) || chr(8205) || chr(65279), '') ILIKE ANY (${patterns})
                 OR similarity(title, ${p.name}) > 0.25)
          ORDER BY "createdAt" DESC LIMIT 400`
      ).map((x) => x.id);
    } catch {
      ids = (
        await this.prisma.deedTemplate.findMany({
          where: { status: "active", type: "sale-deed", OR: names.flatMap((n) => [{ title: { contains: n, mode: "insensitive" as const } }, { content: { contains: n, mode: "insensitive" as const } }]) },
          select: { id: true },
          orderBy: { createdAt: "desc" },
          take: 400,
        })
      ).map((x) => x.id);
    }
    const rows = ids.length
      ? await this.prisma.deedTemplate.findMany({ where: { id: { in: ids.filter((id) => !generated.has(id)) }, type: "sale-deed" }, select: { id: true, title: true, content: true, createdAt: true } })
      : [];
    const deeds = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((d) => ({ id: d.id, title: d.title, content: d.content, date: d.createdAt }));
    const suggestion = { ...buildSetupSuggestion(deeds, names, p.kind === "SHOP" ? "SHOP" : "PLOT", !blockless(p)), projectId };
    this.log.log(`setup suggestion for ${p.name}: ${deeds.length} deed(s), ${suggestion.plots.length} plot(s), ${suggestion.partners.length} partner variant(s)`);
    return suggestion;
  }

  /** Plots / units read from the old deeds, imported as SOLD (existing rows are updated and marked SOLD). */
  async importSoldPlots(projectId: string, input: ColonySoldPlotsInput): Promise<ColonyImportResult> {
    const t = this.manager();
    const project = await this.project(projectId, t);
    let added = 0;
    let updated = 0;
    for (const x of input.plots) {
      const data = { ...x, block: blockless(project) ? "" : x.block.toUpperCase(), status: "SOLD" };
      const existing = await this.prisma.colonyPlot.findFirst({ where: { projectId, block: data.block, plotNo: x.plotNo } });
      if (existing) {
        await this.prisma.colonyPlot.update({ where: { id: existing.id }, data });
        updated++;
      } else {
        await this.prisma.colonyPlot.create({ data: { organizationId: t.organizationId, projectId, ...data } });
        added++;
      }
    }
    this.log.log(`sold plots from old deeds: +${added} ~${updated}`);
    return { added, updated, errors: [] };
  }

  async setCorner(projectId: string, plotId: string, corner: boolean): Promise<ColonyPlot[]> {
    const t = this.manager();
    await this.project(projectId, t);
    const r = await this.prisma.colonyPlot.updateMany({ where: { id: plotId, projectId }, data: { corner } });
    if (!r.count) throw new NotFoundException("प्लाट नहीं मिला।");
    return this.plots(projectId);
  }

  /** Guideline rows of the office calculator matching a name (for the Setup picker). */
  guidelineSearch(q: string): ColonyGuidelineRow[] {
    this.manager();
    return guidelineCandidates([q], undefined, 8);
  }

  /** Company mode for a SHOP project: "TF-16" (unit status), "स्थिति". Sales of units are entered on the web. */
  private async handleCompanyUnits(p: any, phone: string, text: string): Promise<string[]> {
    const s = text.trim();
    const units = await this.prisma.colonyPlot.findMany({ where: { projectId: p.id } });
    if (/(स्थिति|status|डैशबोर्ड|dashboard|हिसाब)/i.test(s)) {
      const n = (st: string) => units.filter((x) => x.status === st).length;
      return [`${p.name}: कुल ${units.length} यूनिट — उपलब्ध ${n("AVAILABLE")}, ड्राफ्ट ${n("DRAFTED")}, बिके ${n("SOLD")}।`];
    }
    const ref = parseUnitRef(s.replace(new RegExp(p.name, "i"), ""));
    if (ref) {
      const u = units.find((x) => x.plotNo.replace(/\s+/g, "").toUpperCase() === ref);
      if (!u) return [`${p.name}: यूनिट ${ref} मास्टर में नहीं है।`];
      const st = u.status === "AVAILABLE" ? "उपलब्ध" : u.status === "DRAFTED" ? "बिक्री दर्ज (डीड बाकी)" : "बिक चुका";
      this.log.log(`company unit lookup from ${maskPhone(phone)}`);
      return [`${p.name} यूनिट ${u.plotNo}: ${st}\n${plotBlock(u, "SHOP")}`];
    }
    return [`${p.name} — कंपनी मोड:\n• यूनिट देखें: "TF-16"\n• कुल स्थिति: "स्थिति"\n• बिक्री: ऑफिस वेब पर दर्ज होगी।`];
  }

  // ---------- company paper (WhatsApp photo / PDF) ----------
  /** The colony projects this number sends for (company numbers). */
  private async companyProjects(phone: string) {
    if (!this.orgId) return [];
    const all = await this.prisma.colonyProject.findMany({ where: { organizationId: this.orgId } });
    // The owner in "कंपनी मोड" sends for any project, like a company number.
    if (this.inOwnerCompanyMode(phone)) return all;
    return all.filter((x) => !x.ownerOnly && ((x.companyNumbers as string[]) ?? []).includes(phone));
  }

  /** The owner's "कंपनी मोड" (30 minutes): their papers / texts go the company way. In memory: a restart ends it. */
  private readonly ownerCompanyMode = new Map<string, number>();
  startOwnerCompanyMode(phone: string, now = Date.now()): string[] {
    this.ownerCompanyMode.set(phone, now + 30 * 60_000);
    return [
      "🏢 कंपनी मोड 30 मिनट के लिए चालू। प्रोजेक्ट का नाम और प्लाट नंबर लिखें, साथ में फ़ोटो / PDF भेजें — बिक्री अपने आप भर जाएगी:\n" +
        "• हर क्रेता का आधार (आगे और पीछे)\n• भुगतान की फ़ोटो (UPI / DD / चैक)\n• या कंपनी का पूरा कागज़ (सारे पन्ने एक साथ)\n" +
        "प्लाट देखें: \"E-47\" • कुल स्थिति: \"स्थिति\"\n" +
        'वापस आने के लिए "ओनर मोड" लिखें।',
    ];
  }
  endOwnerCompanyMode(phone: string): boolean {
    return this.ownerCompanyMode.delete(phone);
  }
  inOwnerCompanyMode(phone: string, now = Date.now()): boolean {
    const until = this.ownerCompanyMode.get(phone);
    if (until && until > now) return true;
    if (until) this.ownerCompanyMode.delete(phone);
    return false;
  }

  async isCompanyNumber(phone: string): Promise<boolean> {
    return (await this.companyProjects(phone)).length > 0;
  }

  /**
   * What the photos of a sender said while its project / plot is still to be
   * told. In memory only and for half an hour: it carries Aadhaar numbers.
   */
  private readonly waitingSale = new Map<string, { sale: PaperSale; projectId: string | null; guess: PlotRef | null; timer: NodeJS.Timeout }>();
  private keepWaiting(phone: string, w: { sale: PaperSale; projectId: string | null; guess: PlotRef | null }): void {
    this.dropWaiting(phone);
    const timer = setTimeout(() => this.waitingSale.delete(phone), HALF_HOUR);
    timer.unref?.();
    this.waitingSale.set(phone, { ...w, timer });
  }
  private dropWaiting(phone: string): void {
    clearTimeout(this.waitingSale.get(phone)?.timer);
    this.waitingSale.delete(phone);
  }
  /** The plot a number last asked about ("95" → its status): the photos that follow are most likely of it. */
  private readonly lastPlot = new Map<string, { projectId: string; ref: PlotRef; until: number }>();

  /**
   * Photos of a sale from a company number (its own sale paper, the buyers'
   * Aadhaar cards, payment proofs): read them, enter the sale and -- when
   * nothing is missing and the project is live -- make the deed at once. More
   * photos of the same plot fill its draft; a sale paper sent again replaces
   * it. null for anyone else. Logs carry sale numbers and masked numbers only.
   */
  async handleCompanyFile(phone: string, files: PaperFile[], caption: string): Promise<CompanyReply | null> {
    const projects = await this.companyProjects(phone);
    if (!projects.length) return null;
    if (!this.paper || !process.env.ANTHROPIC_API_KEY) return say("कागज़ पढ़ने की सुविधा अभी बंद है — बिक्री ऑफिस वेब पर दर्ज होगी।");
    const open = files.filter((f) => !isLockedPdf(f));
    if (!open.length && files.length) return say(LOCKED_PDF);
    const raw = await this.paper.extract(open, caption);
    if (!raw) return say(`कागज़ पढ़ा नहीं जा सका। साफ़ फ़ोटो (पूरा पन्ना, सीधा) या PDF दोबारा भेजें।${open.some(isTooHeavy) ? " फ़ोटो को दस्तावेज़ (document) की तरह नहीं, सीधे फ़ोटो की तरह भेजें।" : ""}`);
    let sale = mapPaper(raw, caption);
    if (!saysSomething(sale)) return say("इन फ़ोटो में आधार, भुगतान या बिक्री की जानकारी नहीं मिली। साफ़ फ़ोटो दोबारा भेजें।");
    if (open.length < files.length) sale.notes.push(LOCKED_PDF);
    if (open.length > COLONY_MAX_PHOTOS) sale.notes.push(`एक बार में ${COLONY_MAX_PHOTOS} फ़ोटो पढ़ी जाती हैं — आख़िरी ${open.length - COLONY_MAX_PHOTOS} दोबारा भेजें।`);
    const waiting = this.waitingSale.get(phone);
    if (waiting) sale = joinReads(waiting.sale, sale);
    return this.takeCompanySale(phone, projects, sale, caption, waiting?.projectId ?? null);
  }

  /**
   * A text of a company number that belongs to a sale it is sending: the
   * project / plot of photos already read, or what its draft still lacks
   * ("कुल राशि 25.5 लाख, खर्च क्रेता का"). null: some other message.
   */
  async companyNote(phone: string, text: string): Promise<CompanyReply | null> {
    const projects = await this.companyProjects(phone);
    if (!projects.length) return null;
    const waiting = this.waitingSale.get(phone);
    if (waiting) {
      if (/^\s*(रद्द|cancel|raddh?)\s*[.।!]*\s*$/i.test(text)) {
        this.dropWaiting(phone);
        return say("ठीक है, भेजी हुई फ़ोटो की जानकारी हटा दी।");
      }
      const named = pickProject(projects, text);
      const p = named ?? projects.find((x) => x.id === waiting.projectId) ?? (projects.length === 1 ? projects[0]! : null);
      const plot = plotIn(text, p) ?? (waiting.guess && YES.test(text) ? waiting.guess : null);
      if (named || plot) return this.takeCompanySale(phone, projects, { ...waiting.sale, plot: plot ?? waiting.sale.plot }, text, p?.id ?? null);
      const more = await this.readNote(text);
      return more ? this.takeCompanySale(phone, projects, joinReads(waiting.sale, more), text, p?.id ?? null) : null;
    }

    const last = this.lastSale.get(phone);
    if (!last || last.until < Date.now()) return null;
    const row = await this.prisma.colonySale.findFirst({ where: { id: last.id, status: "DRAFT" } });
    const p = row && projects.find((x) => x.id === row.projectId);
    const plot = p && (await this.prisma.colonyPlot.findFirst({ where: { id: row.plotId } }));
    if (!row || !p || !plot) return null;
    const label = plotLabel(plot.block, plot.plotNo, p.kind);
    const facts = this.facts(row);
    const paid = facts.instalments.reduce((a, x) => a + x.amount, 0);
    if (YES.test(text)) {
      // "कुल राशि — भुगतानों का जोड़ ₹… है": yes, that is the price.
      if (row.consideration || !paid) return null;
      const priced = await this.prisma.colonySale.update({ where: { id: row.id }, data: { consideration: paid } });
      return this.finishSale(p, priced, label);
    }
    // Another plot, project or command is not about this sale.
    const other = pickProject(projects, text);
    if ((other && other.id !== p.id) || plotIn(text, p) || parseCompanySale(text, !blockless(p))) return null;
    const more = await this.readNote(text);
    return more ? this.putIntoSale(phone, p, plot, row, more) : null;
  }

  /** What a typed text says of a sale; null when nothing. */
  private async readNote(text: string): Promise<PaperSale | null> {
    if (!SALE_WORDS.test(text) || !this.paper || !process.env.ANTHROPIC_API_KEY) return null;
    const raw = await this.paper.extract([], text);
    if (!raw) return null;
    // A note adds to the sale; it is not the company's whole paper.
    const sale = { ...mapPaper(raw, text), whole: false };
    return saysSomething(sale) ? sale : null;
  }

  /** The project and plot of what was read (asked for when not said), then its draft. */
  private async takeCompanySale(phone: string, projects: any[], sale: PaperSale, text: string, projectId: string | null): Promise<CompanyReply> {
    const remembered = this.lastProject.get(phone);
    const p =
      pickProject(projects, `${text} ${sale.project ?? ""}`) ??
      projects.find((x) => x.id === projectId) ??
      (projects.length === 1 ? projects[0]! : remembered && remembered.until > Date.now() ? projects.find((x) => x.id === remembered.id) : undefined);
    const look = [...new Set([...sale.unclear, ...sale.notes])].map((x) => `⚠️ ${x}`);
    if (!p) {
      this.keepWaiting(phone, { sale, projectId: null, guess: null });
      return say(["फ़ोटो पढ़ ली ✅", ...look, `यह किस प्रोजेक्ट की बिक्री है? नाम${sale.plot ? "" : " और प्लाट नंबर"} लिखें:`, ...projects.map((x) => `• ${x.name}`)].join("\n"));
    }
    this.lastProject.set(phone, { id: p.id, until: Date.now() + HALF_HOUR });
    if (this.inOwnerCompanyMode(phone)) this.ownerCompanyMode.set(phone, Date.now() + HALF_HOUR);
    const ref = sale.plot ?? plotIn(text, p);
    if (!ref) {
      const seen = this.lastPlot.get(phone);
      const asked = seen && seen.until > Date.now() && seen.projectId === p.id ? seen : null;
      const last = this.lastSale.get(phone);
      const draft = last && last.until > Math.max(Date.now(), asked?.until ?? 0) ? await this.prisma.colonySale.findFirst({ where: { id: last.id, projectId: p.id, status: "DRAFT" } }) : null;
      const its = draft && (await this.prisma.colonyPlot.findFirst({ where: { id: draft.plotId } }));
      if (its) {
        // Payments, or the other side of a card: more of the sale just sent. A new person may be another sale.
        const buyers = this.readableBuyers(this.facts(draft).buyers);
        const more = mergeSale({ buyers, consideration: null, instalments: [] }, { ...sale, whole: false });
        if (more.buyers.length === buyers.length) {
          this.dropWaiting(phone);
          return this.putIntoSale(phone, p, its, draft, sale);
        }
      }
      const guess = its ? { block: its.block, plotNo: its.plotNo } : (asked?.ref ?? null);
      this.keepWaiting(phone, { sale, projectId: p.id, guess });
      return say(
        [
          `${p.name}: फ़ोटो पढ़ ली ✅`,
          ...look,
          guess
            ? `क्या यह ${plotLabel(guess.block, guess.plotNo, p.kind)} की बिक्री है? "हाँ" लिखें, या सही प्लाट नंबर।`
            : `यह किस प्लाट की बिक्री है? सिर्फ़ प्लाट नंबर लिखें, जैसे "${p.kind === "SHOP" ? "TF-16" : blockless(p) ? "95" : "E-47"}"।`,
        ].join("\n"),
      );
    }

    const block = blockless(p) ? "" : ref.block;
    const plot =
      p.kind === "SHOP"
        ? await this.prisma.colonyPlot.findFirst({ where: { projectId: p.id, plotNo: block ? `${block}-${ref.plotNo}` : ref.plotNo } })
        : await this.prisma.colonyPlot.findFirst({ where: { projectId: p.id, block, plotNo: ref.plotNo } });
    const label = plotLabel(block, ref.plotNo, p.kind);
    if (!plot) {
      this.keepWaiting(phone, { sale: { ...sale, plot: null }, projectId: p.id, guess: null });
      return say(`${p.name}: ${label} प्लाट मास्टर में नहीं है। सही प्लाट नंबर लिखें (फ़ोटो दोबारा भेजने की ज़रूरत नहीं)।`);
    }
    // A draft of this plot (from a paper, the web or Excel) is filled in; a made deed or an old sold record blocks.
    const existing = await this.prisma.colonySale.findFirst({ where: { plotId: plot.id, status: { not: "CANCELLED" } }, orderBy: { number: "desc" } });
    if (existing?.status === "DEED_CREATED") {
      this.dropWaiting(phone);
      return say(
        `${p.name} ${label}: बिक्री #${existing.number} की डीड पहले ही बन चुकी है (ऐप में "कॉलोनी डीड" → बिक्री #${existing.number})।\n` +
          `वह गलत / टेस्ट थी तो ऑफिस वेब पर बिक्री #${existing.number} "रद्द" करें (मालिक / एडमिन), फिर यह कागज़ दोबारा भेजें।`,
      );
    }
    if (!existing && plot.status === "SOLD") {
      this.dropWaiting(phone);
      return say(`${p.name} ${label} पुरानी डीड से "बिका" दर्ज है — दोबारा बिक्री नहीं हो सकती। गलत दर्ज हो तो ऑफिस वेब पर प्लाट की स्थिति ठीक करें।`);
    }
    this.dropWaiting(phone);
    return this.putIntoSale(phone, p, plot, existing, sale);
  }

  /** What was read → the plot's draft (a new one, or the one it has): later photos fill in, they never wipe what came before. */
  private async putIntoSale(phone: string, p: any, plot: any, existing: any, sale: PaperSale): Promise<CompanyReply> {
    const partners = (p.partners as ColonyPartner[]) ?? [];
    const partner = matchPartner(partners, sale.partner) ?? partners.find((x) => x.key === existing?.partnerKey) ?? null;
    const old = existing ? this.facts(existing) : null;
    const now = mergeSale({ buyers: this.readableBuyers(old?.buyers ?? []), consideration: old?.consideration || null, instalments: old?.instalments ?? [] }, sale);
    const data = {
      partnerKey: partner?.key ?? "",
      buyers: this.storeBuyers(now.buyers) as any,
      consideration: now.consideration ?? 0,
      instalments: now.instalments as any,
      ...(sale.expenseBy ? { expenseBy: sale.expenseBy } : {}),
    };
    const row = existing
      ? await this.prisma.colonySale.update({ where: { id: existing.id }, data })
      : await this.prisma.colonySale.create({
          data: { organizationId: p.organizationId, projectId: p.id, number: await this.nextNumber(p.id), plotId: plot.id, source: "whatsapp", ...data },
        });
    await this.prisma.colonyPlot.update({ where: { id: plot.id }, data: { status: "DRAFTED" } });
    this.lastSale.set(phone, { id: row.id, until: Date.now() + HALF_HOUR });
    this.log.log(`sale #${row.number} from company photos (${maskPhone(phone)})`);
    return this.finishSale(p, row, plotLabel(plot.block, plot.plotNo, p.kind), sale.unclear, [...sale.notes, ...now.notes]);
  }

  /** The last sale this number sent photos for (for "डीड बना दो" / "सब भेज दिया", and half an hour for what it still lacks). */
  private readonly lastSale = new Map<string, { id: string; until: number }>();

  /**
   * "डीड बना दो" from a company number / the owner in कंपनी मोड: the last
   * paper's sale is checked again and its deed made when nothing is missing.
   * null when there is no such sale (the caller answers with the help).
   */
  async companyFinish(phone: string): Promise<CompanyReply | null> {
    const projects = await this.companyProjects(phone);
    if (!projects.length) return null;
    // Photos are read, but nobody said of which plot yet: ask again.
    const waiting = this.waitingSale.get(phone);
    if (waiting) return this.takeCompanySale(phone, projects, waiting.sale, "", waiting.projectId);
    const id = this.lastSale.get(phone)?.id;
    if (!id) return null;
    const row = await this.prisma.colonySale.findFirst({ where: { id } });
    if (!row) return null;
    const p = await this.prisma.colonyProject.findFirst({ where: { id: row.projectId } });
    const plot = await this.prisma.colonyPlot.findFirst({ where: { id: row.plotId } });
    if (!p || !plot || (p.ownerOnly && !this.inOwnerCompanyMode(phone))) return null;
    const label = plotLabel(plot.block, plot.plotNo, p.kind);
    if (row.status === "DEED_CREATED") return say(`${p.name} ${label}: बिक्री #${row.number} की डीड बन चुकी है ✅`);
    if (row.status !== "DRAFT") return null;
    return this.finishSale(p, row, label);
  }

  /** What the saved sale now says and still lacks, or its deed (live project, checks pass). */
  private async finishSale(p: any, row: any, label: string, unclear: string[] = [], notes: string[] = []): Promise<CompanyReply> {
    const facts = this.facts(row);
    const plot = await this.prisma.colonyPlot.findFirst({ where: { id: row.plotId } });
    const missing = this.gapsOf(p, facts, plot, unclear);
    const who = facts.buyers.map((b) => b.name).filter(Boolean).join(", ") || "—";
    const head = `${p.name} — बिक्री #${row.number}: ${label}, क्रेता ${who}, राशि ₹${(row.consideration ?? 0).toLocaleString("en-IN")}`;
    // For the sender to compare with the papers: an Aadhaar's last four digits only.
    const read = [...saleLines(facts.buyers.map((b) => ({ ...b, aadhaarLast4: this.last4(b) })), facts.instalments).map((x) => `• ${x}`), ...[...new Set(notes)].map((x) => `⚠️ ${x}`)].join("\n");
    const shown = read ? `\n${read}\n` : "";
    if (missing.length) {
      const paid = facts.instalments.reduce((a, x) => a + x.amount, 0);
      return say(
        `📝 ${head} — ड्राफ्ट दर्ज।${shown}\nडीड के लिए यह बाकी है:\n${missing.map((m) => `• ${m}`).join("\n")}\n\n` +
          (!row.consideration && paid ? 'भुगतानों का जोड़ ही कुल राशि हो तो "हाँ" लिखें। ' : "") +
          `बाकी बातें यहीं लिख दें (जैसे "कुल राशि 15 लाख, खर्च क्रेता का") या उनकी फ़ोटो भेजें — यही बिक्री अपडेट होगी। ऑफिस वेब पर भी भर सकता है।`,
      );
    }
    const checks = await this.checksFor({ ...facts, id: row.id, plotId: row.plotId }, p);
    const errors = checks.filter((c) => c.level === "error");
    if (errors.length || !p.live) {
      const why = !p.live ? ["प्रोजेक्ट अभी लाइव नहीं है (मालिक लाइव करेंगे)"] : errors.map((e) => e.message);
      return say(
        `📝 ${head} — ड्राफ्ट दर्ज।${shown}\nसब भर गया, पर डीड अभी नहीं बनी:\n${why.map((m) => `• ${m}`).join("\n")}` +
          (p.live ? "" : `\nमालिक ऐप में "कॉलोनी डीड" → बिक्री #${row.number} → "डीड देखें" से पूरी डीड पढ़ सकते हैं।`),
      );
    }
    const creator = await this.deedCreator(p.organizationId);
    if (!creator) return say(`📝 ${head} — ड्राफ्ट दर्ज। डीड ऑफिस वेब से बनेगी।`);
    const made = await this.cls.run(async () => {
      this.cls.set(TENANT_KEY, creator.tenant);
      return this.makeDeed(p, row, creator.user);
    });
    const warnings = checks.filter((c) => c.level === "warning" && c.code !== "notLive").map((c) => `⚠️ ${c.message}`);
    this.log.log(`sale #${made.number}: deed from a company paper`);
    return {
      replies: [`✅ ${head}\nडीड बन गई — ऑफिस जाँचकर रजिस्ट्री की तैयारी करेगा।${shown}${warnings.length ? `\n${warnings.join("\n")}` : ""}`],
      ownerAlert: `📄 ${p.name}: कंपनी के कागज़ से डीड बनी — बिक्री #${made.number}, ${label}। ऐप में "कॉलोनी डीड" में देखें।${warnings.length + notes.length ? ` (${warnings.length + notes.length} चेतावनी)` : ""}`,
    };
  }

  /** Deeds made from WhatsApp are saved in the organization owner's name (DeedTemplate needs a tenant and a creator). */
  private async deedCreator(organizationId: string) {
    const m = await this.prisma.membership.findFirst({
      where: { organizationId, role: "OWNER", status: "ACTIVE" },
      include: { user: { select: { id: true, fname: true, lname: true } } },
      orderBy: { createdAt: "asc" },
    });
    if (!m) return null;
    return {
      tenant: { userId: m.userId, organizationId, membershipId: m.id, role: m.role } as TenantContext,
      user: { id: m.userId, name: `WhatsApp कंपनी (${`${m.user.fname} ${m.user.lname}`.trim()})`, role: "ADMIN" },
    };
  }

  // ---------- company mode (WhatsApp) ----------
  /** Messages from a project's company numbers: plot status, counts, or a sale draft. null for anyone else. */
  async handleCompany(phone: string, text: string): Promise<string[] | null> {
    if (!this.orgId) return null;
    // Company numbers, and the owner in "कंपनी मोड".
    const projects = await this.companyProjects(phone);
    if (!projects.length) return null;
    // One number may send for several projects: the project's name / alias in the message picks it,
    // else the one this number last wrote about (30 minutes), else ask.
    const named = pickProject(projects, text);
    const remembered = this.lastProject.get(phone);
    const p =
      named ??
      (projects.length === 1 ? projects[0]! : remembered && remembered.until > Date.now() ? projects.find((x) => x.id === remembered.id) : undefined);
    if (!p) {
      return [`यह नंबर ${projects.length} प्रोजेक्ट से जुड़ा है — संदेश में प्रोजेक्ट का नाम लिखें:\n${projects.map((x) => `• ${x.name}`).join("\n")}`];
    }
    this.lastProject.set(phone, { id: p.id, until: Date.now() + 30 * 60_000 });
    if (p.kind === "SHOP") return this.handleCompanyUnits(p, phone, text);
    // A colony without blocks: "95" / "प्लाट 95", with or without the project's name in front.
    const noBlock = blockless(p);
    const eg = noBlock ? "95" : "E-47";
    const s = noBlock ? withoutNames(text.trim(), p) : text.trim();
    const sale = parseCompanySale(s, !noBlock);
    if (sale) {
      if (!sale.plot) return [`प्लाट समझ नहीं आया। पहली पंक्ति ऐसे लिखें: "बिक्री ${eg}"`];
      const plot = await this.prisma.colonyPlot.findFirst({ where: { projectId: p.id, block: sale.plot.block, plotNo: sale.plot.plotNo } });
      if (!plot) return [`${plotLabel(sale.plot.block, sale.plot.plotNo, p.kind)} प्लाट मास्टर में नहीं है।`];
      if (plot.status !== "AVAILABLE") return [`${plotLabel(plot.block, plot.plotNo, p.kind)} पहले से दर्ज / बिका हुआ है — दोबारा बिक्री नहीं हो सकती।`];
      if (!sale.buyer || !sale.amount) return [`क्रेता और राशि लिखें, जैसे:\nबिक्री ${eg}\nक्रेता: श्याम पुत्र श्री मोहन\nपता: ...\nमोबाइल: ...\nराशि: 1500000\nभागीदार: महेश`];
      const partners = (p.partners as ColonyPartner[]) ?? [];
      const partner = partners.find((x) => x.label === sale.partner || x.key === sale.partner.toLowerCase())?.key ?? "";
      const last = await this.prisma.colonySale.findFirst({ where: { projectId: p.id }, orderBy: { number: "desc" }, select: { number: true } });
      const row = await this.prisma.colonySale.create({
        data: {
          organizationId: p.organizationId,
          projectId: p.id,
          number: (last?.number ?? 0) + 1,
          plotId: plot.id,
          partnerKey: partner,
          buyers: [{ ...sale.buyer, motherName: "", address: sale.address, mobile: sale.mobile, email: "", aadhaar: null, pan: null }] as any,
          consideration: sale.amount,
          instalments: [] as any,
          source: "whatsapp",
        },
      });
      await this.prisma.colonyPlot.update({ where: { id: plot.id }, data: { status: "DRAFTED" } });
      this.lastSale.set(phone, { id: row.id, until: Date.now() + HALF_HOUR });
      this.log.log(`sale #${row.number} (whatsapp) from ${maskPhone(phone)}`);
      return [
        `✅ बिक्री #${row.number} दर्ज (ड्राफ्ट): ${plotLabel(plot.block, plot.plotNo, p.kind)}, राशि ₹${sale.amount.toLocaleString("en-IN")}।` +
          `\nअब क्रेता का आधार और भुगतान की फ़ोटो भेजें — इसी बिक्री में भर जाएँगी${partner ? "" : "। भागीदार का नाम भी लिख दें"}। ऑफिस वेब पर भी भर सकता है।`,
      ];
    }
    if (/^(स्थिति|status|डैशबोर्ड|dashboard|हिसाब)$/i.test(s)) {
      const plots = await this.prisma.colonyPlot.findMany({ where: { projectId: p.id }, select: { status: true } });
      const n = (st: string) => plots.filter((x) => x.status === st).length;
      return [`${p.name}: कुल ${plots.length} प्लाट — उपलब्ध ${n("AVAILABLE")}, ड्राफ्ट ${n("DRAFTED")}, बिके ${n("SOLD")}।`];
    }
    const ref = noBlock ? plotIn(text, p) : parsePlotRef(s);
    if (ref && s.length <= 30) {
      const plot = await this.prisma.colonyPlot.findFirst({ where: { projectId: p.id, block: ref.block, plotNo: ref.plotNo } });
      if (!plot) return [`${plotLabel(ref.block, ref.plotNo, p.kind)} प्लाट मास्टर में नहीं है।`];
      const st = plot.status === "AVAILABLE" ? "उपलब्ध" : plot.status === "DRAFTED" ? "बिक्री दर्ज (डीड बाकी)" : "बिक चुका";
      if (plot.status !== "SOLD") this.lastPlot.set(phone, { projectId: p.id, ref: { block: plot.block, plotNo: plot.plotNo }, until: Date.now() + HALF_HOUR });
      return [
        `${p.name} ${plotLabel(plot.block, plot.plotNo, p.kind)}: ${st}\n${plotBlock(plot)}\n${boundaryBlock(plot)}` +
          (plot.status === "SOLD" ? "" : "\n\nइसकी बिक्री भरने के लिए क्रेता का आधार और भुगतान की फ़ोटो भेजें।"),
      ];
    }
    return [
      `${p.name} — कंपनी मोड:\n• बिक्री फ़ोटो से: प्लाट नंबर लिखें और क्रेता का आधार (आगे-पीछे), भुगतान की फ़ोटो या कंपनी का पूरा कागज़ (फ़ोटो / PDF) भेजें — बिक्री अपने आप भरेगी\n• प्लाट देखें: "${eg}"\n• कुल स्थिति: "स्थिति"\n• बिक्री दर्ज (लिखकर): पहली पंक्ति "बिक्री ${eg}", फिर क्रेता:, पता:, मोबाइल:, राशि:, भागीदार:`,
    ];
  }
}

/** A message's first line without the project's name / aliases ("बिक्री फ्लोरा 95" → "बिक्री 95"). */
function withoutNames(text: string, p: { name: string; aliases?: string | null }): string {
  const [first = "", ...rest] = text.split("\n");
  const bare = ColonyService.names(p).reduce((x, n) => x.replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " "), first);
  return [bare.replace(/\s+/g, " ").trim(), ...rest].join("\n");
}

/** A plot / unit named on a line of its own ("95", "प्लाट 95", "Surya 95"), read the project's way; before the project is known, either way. */
function plotIn(text: string, p: any): PlotRef | null {
  const words = p ? ColonyService.names(p).flatMap((n) => n.toLowerCase().split(/\s+/)).filter((w) => w.length >= 4) : [];
  const lines = (p ? withoutNames(text.trim(), p) : text).split("\n").map((l) => l.split(/\s+/).filter((w) => w && !words.includes(w.toLowerCase())).join(" "));
  for (const l of lines) {
    if (!l || l.length > 20) continue;
    if (p?.kind === "SHOP") {
      const unit = /^\D{0,12}[A-Za-z]{1,3}\s*-?\s*[\d०-९]{1,4}[A-Za-z]?$/.test(l) ? parseUnitRef(l) : null;
      if (unit) return { block: "", plotNo: unit };
      continue;
    }
    // "E-47" and nothing else; the block pattern alone would also find one in "total 40".
    const withBlock = !p || !blockless(p) ? (/^(?:ब्लॉक|ब्लाक|block)?\s*[A-Za-z]\s*[-/ ]?\s*(?:प्लाट|प्लॉट|plot)?\s*[\d०-९]{1,4}[A-Za-z]?$/i.test(l) ? parsePlotRef(l.replace(/^((?:ब्लॉक|ब्लाक|block)?\s*[A-Za-z])\s*(?=[\d०-९])/i, "$1-")) : null) : null;
    const ref = withBlock ?? (!p || blockless(p) ? parsePlotRef(l, false) : null);
    if (ref) return ref;
  }
  return null;
}

/** The project a company message names (name or an alias, spaces / case ignored). */
export function pickProject<T extends { name: string; aliases?: string | null }>(projects: T[], text: string): T | null {
  const flat = (x: string) => x.toLowerCase().replace(/[\s.-]/g, "");
  const msg = flat(text);
  const full = projects.filter((p) => ColonyService.names(p).some((n) => msg.includes(flat(n))));
  if (full.length === 1) return full[0]!;
  // A distinctive word of the name ("Woods", "Flora") that no other project of this number has.
  const words = (p: T) => ColonyService.names(p).flatMap((n) => n.toLowerCase().split(/\s+/)).filter((w) => w.length >= 4 && !/^(city|colony|business|courtyard|residency|nagar|सिटी|कॉलोनी|नगर)$/.test(w));
  const hits = projects.filter((p) => words(p).some((w) => msg.includes(w) && !projects.some((o) => o !== p && words(o).includes(w))));
  return hits.length === 1 ? hits[0]! : null;
}

/**
 * Checks on what the deed will say (warnings): a boundary that names the very
 * plot / unit being sold, and a maintenance paragraph that appears twice
 * (e.g. one "1 अप्रैल 2026 से", the other "रजिस्ट्री दिनांक से").
 */
export function contentChecks(project: any, plot: any): ColonyCheck[] {
  const out: ColonyCheck[] = [];
  const dir = plot ? boundaryNamesSelf(plot) : null;
  if (dir) out.push({ level: "warning", code: "boundarySelf", message: `चतुःसीमा (${dir}) में वही नंबर (${plot.plotNo}) लिखा है जो बिक रहा है — प्लाट मास्टर में सही पड़ोसी लिखें।` });
  const preview = fillTemplate(project.template ?? "", {
    DEV_PERMISSION: ((project.devPermissions as string[]) ?? []).filter(Boolean).join("\n"),
    MAINTENANCE: ((project.maintenanceClauses as string[]) ?? []).filter(Boolean).join("\n\n"),
  });
  const dup = duplicateClauses(preview);
  if (dup) {
    out.push({
      level: "warning",
      code: "duplicateClause",
      message: `रखरखाव वाला पैरा डीड में दो बार आएगा ("${dup.a}" / "${dup.b}") — मानक टेक्स्ट या रखरखाव शर्तों में से एक हटाएँ।`,
    });
  }
  return out;
}

function safeDecrypt(v: string): string | undefined {
  try {
    return decrypt(v);
  } catch {
    return undefined;
  }
}
function safeMask(v: string): string | null {
  const d = safeDecrypt(v);
  return d ? mask(d) : null;
}
