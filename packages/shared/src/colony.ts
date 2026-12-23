import { z } from "zod";

/**
 * Colony auto-draft: a developer's project (first: FLORA CITY, ग्राम डोंगरपुर,
 * मेसर्स ग्रीन इन्फ्राटेक), its plot master, and plot sales whose deed is the
 * colony's standard text with only 4 blocks changed: buyer, plot, boundary,
 * payment. The owner sets a project "live" himself.
 */
export const COLONY_MARKERS = ["{{BUYER}}", "{{PLOT}}", "{{BOUNDARY}}", "{{PAYMENT}}"] as const;
/** Optional markers filled from the project master. */
export const COLONY_OPTIONAL_MARKERS = ["{{PARTNER}}", "{{DEV_PERMISSION}}", "{{MAINTENANCE}}"] as const;
/**
 * Single values a standard text may carry instead of a whole block, so a colony
 * whose deeds have their own wording ("9.14 मीटर वाय 15.24 मीटर …", "पूरब - …")
 * keeps it to the letter: only the values change.
 */
export const COLONY_VALUE_MARKERS = [
  "{{BUYER_LINES}}",
  "{{PLOT_NO}}",
  "{{BLOCK}}",
  "{{EW_M}}",
  "{{NS_M}}",
  "{{EW_FT}}",
  "{{NS_FT}}",
  "{{SQM}}",
  "{{SQFT}}",
  "{{EAST}}",
  "{{WEST}}",
  "{{NORTH}}",
  "{{SOUTH}}",
  "{{AMOUNT}}",
  "{{AMOUNT_WORDS}}",
  "{{PAYMENT_LINES}}",
  "{{EXPENSE_BY}}",
  "{{DEED_DATE}}",
] as const;
/** The value markers that together stand for each of the four blocks. */
export const COLONY_BLOCK_PARTS: Record<(typeof COLONY_MARKERS)[number], readonly string[]> = {
  "{{BUYER}}": ["{{BUYER_LINES}}"],
  "{{PLOT}}": ["{{PLOT_NO}}", "{{SQFT}}"],
  "{{BOUNDARY}}": ["{{EAST}}", "{{WEST}}", "{{NORTH}}", "{{SOUTH}}"],
  "{{PAYMENT}}": ["{{AMOUNT}}", "{{PAYMENT_LINES}}"],
};
/** A standard text in the colony's own wording (it uses value markers). */
export const usesOwnWording = (template: string): boolean => COLONY_VALUE_MARKERS.some((m) => template.includes(m));
/** What the colony's own buyer line / payment lines may carry. Of an Aadhaar only the last four digits ("XXXX XXXX 1234"). */
export const COLONY_BUYER_MARKERS = ["{{TITLE}}", "{{NAME}}", "{{RELATION}}", "{{GUARDIAN}}", "{{AADHAAR}}", "{{ADDRESS}}"] as const;
export const COLONY_PAYMENT_MARKERS = ["{{AMOUNT}}", "{{BANK}}", "{{REF}}", "{{DATE}}"] as const;

export const ColonyPartner = z.object({
  key: z.string().trim().min(1).max(30),
  /** Shown in the sale form ("महेश"). */
  label: z.string().trim().min(1).max(60),
  /** The text put in {{PARTNER}} (the whole seller block of that partner pair). */
  text: z.string().trim().min(5).max(4000),
});
export type ColonyPartner = z.infer<typeof ColonyPartner>;

/** PLOT: a plotted colony (block / plot). SHOP: a commercial building (unit no. / floor), e.g. "TF-16". */
export const ColonyProjectKind = z.enum(["PLOT", "SHOP"]);
export type ColonyProjectKind = z.infer<typeof ColonyProjectKind>;

export const PaymentMode = z.enum(["cash", "cheque", "upi", "rtgs", "dd", "loan"]);
export type PaymentMode = z.infer<typeof PaymentMode>;

/**
 * The colony's own lines for what repeats in a deed ({{BUYER_LINES}} and
 * {{PAYMENT_LINES}}): one buyer (may be several lines) with COLONY_BUYER_MARKERS,
 * one payment of each mode with COLONY_PAYMENT_MARKERS. Empty = the office
 * standard line. {{GUARDIAN}} comes with its "श्री" / "स्व. श्री".
 */
export const ColonyWording = z
  .object({
    buyer: z.string().trim().max(600).default(""),
    payments: z.record(PaymentMode, z.string().trim().max(300)).default({}),
  })
  .strict();
export type ColonyWording = z.infer<typeof ColonyWording>;
/** The payment modes whose line prints the bank (the sale form asks for it). */
export const modesWithBank = (w: ColonyWording): PaymentMode[] => PaymentMode.options.filter((m) => w.payments[m]?.includes("{{BANK}}"));

export const ColonyProjectInput = z
  .object({
    name: z.string().trim().min(2).max(100),
    kind: ColonyProjectKind.default("PLOT"),
    village: z.string().trim().max(100),
    ward: z.string().trim().max(40).default(""),
    /** Survey / khasra numbers of the project land ("123, 124/2"). */
    surveyNos: z.string().trim().max(400).default(""),
    /** Other names to find the old deeds / the project in a message ("फ्लोरा सिटी, phlora siti"). */
    aliases: z.string().trim().max(300).default(""),
    /** Guideline row (office calculator) the project lies in -- the guideline value comes from the calculator. */
    guidelineSno: z.number().int().min(1).max(100_000).nullable().default(null),
    developer: z.string().trim().max(200),
    partners: z.array(ColonyPartner).max(6),
    /** Two development-permission references (T&CP / colony permission ...). */
    devPermissions: z.array(z.string().trim().max(3000)).max(2),
    /** Two maintenance clauses. */
    maintenanceClauses: z.array(z.string().trim().max(3000)).max(2),
    /** Fallback only, when no guideline row is chosen: ₹ per square metre. */
    guidelineRatePerSqm: z.number().min(0).max(10_000_000).nullable(),
    /** Colony standard text with {{BUYER}} {{PLOT}} {{BOUNDARY}} {{PAYMENT}}. */
    template: z.string().max(60_000),
    templateDeedId: z.string().max(64).nullable(),
    /** WhatsApp numbers of the company's people (company mode); 10 digits or with 91. */
    companyNumbers: z.array(z.string().trim().max(20)).max(10),
    // The next three: left out = unchanged (a new project: has blocks, seen by all staff, standard lines).
    /** false: plots are numbered without a block ("प्लाट 95"). */
    hasBlocks: z.boolean().optional(),
    /** While testing: only the owner sees the project. Only the owner changes it. */
    ownerOnly: z.boolean().optional(),
    wording: ColonyWording.optional(),
  })
  .strict();
export type ColonyProjectInput = z.infer<typeof ColonyProjectInput>;

/** FLORA CITY, prefilled for the first project (partners' full text is the owner's to fill). */
export const FLORA_CITY_DEFAULTS: ColonyProjectInput = {
  name: "FLORA CITY",
  kind: "PLOT",
  village: "डोंगरपुर",
  ward: "",
  surveyNos: "",
  aliases: "फ्लोरा सिटी",
  guidelineSno: null,
  developer: "मेसर्स ग्रीन इन्फ्राटेक",
  partners: [
    { key: "mahesh", label: "महेश", text: "मेसर्स ग्रीन इन्फ्राटेक द्वारा भागीदार श्री महेश ____ पुत्र श्री ____" },
    { key: "rohit", label: "रोहित", text: "मेसर्स ग्रीन इन्फ्राटेक द्वारा भागीदार श्री रोहित ____ पुत्र श्री ____" },
  ],
  devPermissions: ["", ""],
  maintenanceClauses: ["", ""],
  guidelineRatePerSqm: null,
  template: "",
  templateDeedId: null,
  companyNumbers: [],
};

export interface ColonyProject extends ColonyProjectInput {
  id: string;
  hasBlocks: boolean;
  ownerOnly: boolean;
  wording: ColonyWording;
  live: boolean;
  /** What is still missing before it may go live (Hindi). */
  readiness: string[];
  createdAt: string;
}

export const ColonyPlotStatus = z.enum(["AVAILABLE", "DRAFTED", "SOLD"]);
export type ColonyPlotStatus = z.infer<typeof ColonyPlotStatus>;

export interface ColonyPlot {
  id: string;
  block: string;
  plotNo: string;
  ewFt: number | null;
  nsFt: number | null;
  areaSqft: number | null;
  east: string | null;
  west: string | null;
  north: string | null;
  south: string | null;
  /** Corner plot: the calculator's +10%. */
  corner: boolean;
  /** SHOP projects: the floor ("तृतीय तल"). */
  floor: string | null;
  status: ColonyPlotStatus;
}

export interface ColonyImportResult {
  added: number;
  updated: number;
  /** Row number (1-based, header = 1) + Hindi reason. */
  errors: { row: number; reason: string }[];
}

export const Instalment = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.number().int().min(1).max(1_000_000_000),
  mode: PaymentMode,
  ref: z.string().trim().max(120).default(""),
  /** The bank of the payment, for colonies whose payment lines print it ({{BANK}}). */
  bank: z.string().trim().max(80).optional(),
});
export type Instalment = z.infer<typeof Instalment>;

export const ColonyBuyer = z.object({
  name: z.string().trim().min(2).max(120),
  relation: z.enum(["पुत्र", "पुत्री", "पत्नी"]),
  guardian: z.string().trim().max(120),
  motherName: z.string().trim().max(120).default(""),
  address: z.string().trim().max(400).default(""),
  mobile: z.string().trim().max(20).default(""),
  email: z.string().trim().max(120).default(""),
  /** Sent in full once; stored encrypted, shown masked. */
  aadhaar: z.string().trim().max(20).default(""),
  pan: z.string().trim().max(12).default(""),
});
export type ColonyBuyer = z.infer<typeof ColonyBuyer>;

/** A buyer as the sale form sends it. */
export const ColonyBuyerInput = ColonyBuyer.extend({
  /** Position of this person in the saved sale, whose Aadhaar / PAN stays when left empty; null: a new person. Left out: the same position. */
  storedAs: z.number().int().min(0).max(3).nullable().optional(),
});
export type ColonyBuyerInput = z.infer<typeof ColonyBuyerInput>;

/** Who pays the registration expenses ({{EXPENSE_BY}}). */
export const ColonyExpenseBy = z.enum(["BUYER", "SELLER"]);
export type ColonyExpenseBy = z.infer<typeof ColonyExpenseBy>;

export const ColonySaleInput = z
  .object({
    plotId: z.string().min(1).max(64),
    partnerKey: z.string().max(30),
    buyers: z.array(ColonyBuyerInput).min(1).max(4),
    consideration: z.number().int().min(1).max(1_000_000_000),
    instalments: z.array(Instalment).min(1).max(20),
    // Both: left out = unchanged; null = not said yet, a blank ("____") in the deed.
    /** {{EXPENSE_BY}} */
    expenseBy: ColonyExpenseBy.nullable().optional(),
    /** {{DEED_DATE}} */
    deedDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
  })
  .strict();
export type ColonySaleInput = z.infer<typeof ColonySaleInput>;

export type ColonyCheckLevel = "error" | "warning";
export interface ColonyCheck {
  level: ColonyCheckLevel;
  code:
    | "doubleSale"
    | "belowGuideline"
    | "areaMismatch"
    | "sampadaFields"
    | "paymentTotal"
    | "incomplete"
    | "relation"
    | "cashLimit"
    | "notLive"
    | "partner"
    | "boundarySelf"
    | "duplicateClause"
    | "deedBlanks";
  message: string;
}

export interface ColonySale {
  id: string;
  number: number;
  plotId: string;
  plotLabel: string;
  partnerKey: string;
  buyers: (Omit<ColonyBuyer, "aadhaar" | "pan"> & {
    aadhaarMasked: string | null;
    panMasked: string | null;
    /** Read from a card that says only C/O: पुत्र / पुत्री / पत्नी is still to be chosen. */
    relationUnsure?: boolean;
  })[];
  consideration: number;
  instalments: Instalment[];
  expenseBy: ColonyExpenseBy | null;
  deedDate: string | null;
  /** whatsapp | web | excel */
  source: string;
  status: "DRAFT" | "DEED_CREATED" | "CANCELLED";
  deedId: string | null;
  deedType: string | null;
  title: string;
  checks: ColonyCheck[];
  createdAt: string;
}

// ---------- a sale filled from photos ----------
/** Photos / PDFs taken at once (both sides of up to four cards, payment proofs). */
export const COLONY_MAX_PHOTOS = 12;
/** The sale form as it stands when the photos are sent: nothing in it is required yet. */
export const ColonyPhotoForm = z.object({
  partnerKey: z.string().max(30).default(""),
  buyers: z
    .array(ColonyBuyerInput.extend({ name: z.string().trim().max(120).default(""), relationUnsure: z.boolean().optional() }))
    .max(4)
    .default([]),
  consideration: z.number().int().min(0).max(1_000_000_000).default(0),
  instalments: z
    .array(Instalment.extend({ date: z.string().max(10), amount: z.number().int().min(0).max(1_000_000_000) }))
    .max(20)
    .default([]),
  expenseBy: ColonyExpenseBy.nullable().default(null),
  deedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .default(null),
});
export type ColonyPhotoForm = z.infer<typeof ColonyPhotoForm>;
/** The draft the photos were read into, and what a person has to look at. */
export interface ColonyPhotoResult {
  sale: ColonySale;
  /** Read, but to be compared with the photo (Hindi). */
  notes: string[];
  /** What the deed still needs (Hindi). */
  missing: string[];
}

/** The deed text of a sale without saving a deed (to test a project before it goes live). Aadhaar / PAN masked. */
export interface ColonyDeedPreview {
  title: string;
  content: string;
  /** What is still blank ("____") in the text (Hindi). */
  blanks: string[];
  /** Guideline value and duty from the office calculator; null without a guideline row / area. */
  duty: {
    guideline: number;
    how: string;
    stampDuty: number;
    registration: number;
    total: number;
    /** Every buyer is a woman: registration 1%. */
    allWomen: boolean;
  } | null;
}

export interface ColonyDashboard {
  project: ColonyProject;
  plots: { total: number; available: number; drafted: number; sold: number; byBlock: { block: string; total: number; available: number }[] };
  sales: { total: number; deeds: number; consideration: number; withErrors: number; withWarnings: number };
}

// ---------- Setup from the old deeds of the project ----------
/** Which old deed(s) a suggested value came from (shown next to every field). */
export interface ColonySource {
  deedId: string;
  title: string;
}
export interface ColonySourced<T> {
  value: T;
  from: ColonySource[];
}

export interface ColonySetupSuggestion {
  /** The project this result is for -- the panel never applies a result to another project. */
  projectId?: string;
  /** The old deeds that were read (most recent first). */
  deeds: ColonySource[];
  kind: ColonySourced<ColonyProjectKind> | null;
  developer: ColonySourced<string> | null;
  village: ColonySourced<string> | null;
  ward: ColonySourced<string> | null;
  surveyNos: ColonySourced<string> | null;
  /** One variant per distinct partner pair; label = the partner who changes. */
  partners: (ColonyPartner & { from: ColonySource[] })[];
  devPermissions: ColonySourced<string>[];
  maintenanceClauses: ColonySourced<string>[];
  /**
   * When the deeds carry the same maintenance clause in two forms, which one
   * was kept: the owner's final form is "रजिस्ट्री दिनांक से देय".
   */
  maintenanceChoices: { chosenStart: string | null; droppedStarts: string[] }[];
  /** Standard text with the markers; no party Aadhaar / PAN / mobile. */
  template: (ColonySourced<string> & { found: string[]; missing: string[] }) | null;
  /** Sold plots / units read from the deeds (import as SOLD). */
  plots: (Omit<ColonyPlot, "id" | "status"> & { from: ColonySource; /** As the deed writes it when it differs ("FF - 004"). */ written?: string })[];
  /** Plots whose block the deed does not say (no block line, title or neighbours): fill by hand, never imported. */
  unplaced: { plotNo: string; from: ColonySource; reason?: string }[];
  /** Guideline rows matching the project name (office calculator). */
  guideline: ColonyGuidelineRow[];
  /** Things the owner should look at (Hindi). */
  warnings: string[];
}

export interface ColonyGuidelineRow {
  sno: number;
  hi: string;
  en: string;
  ward: string;
  /** ₹ / sqm: residential plot, commercial plot, multi-storey commercial (shops). */
  plotRes: number;
  plotCom: number;
  multiCom: number;
}

export const ColonySoldPlotsInput = z
  .object({
    plots: z
      .array(
        z.object({
          block: z.string().trim().max(20),
          plotNo: z.string().trim().min(1).max(20),
          ewFt: z.number().positive().nullable(),
          nsFt: z.number().positive().nullable(),
          areaSqft: z.number().positive().nullable(),
          east: z.string().trim().max(300).nullable(),
          west: z.string().trim().max(300).nullable(),
          north: z.string().trim().max(300).nullable(),
          south: z.string().trim().max(300).nullable(),
          corner: z.boolean(),
          floor: z.string().trim().max(60).nullable(),
        }),
      )
      .min(1)
      .max(1000),
  })
  .strict();
export type ColonySoldPlotsInput = z.infer<typeof ColonySoldPlotsInput>;

// ---------- a project's setup as one file ----------
export const ColonySetupPlot = ColonySoldPlotsInput.shape.plots.element.extend({
  status: z.enum(["AVAILABLE", "SOLD"]).default("AVAILABLE"),
});
export type ColonySetupPlot = z.infer<typeof ColonySetupPlot>;
/**
 * A whole project setup in one JSON file (owner only): the project master with
 * its standard text, and the plots. The same file again updates the project
 * while it is not live; it can mark a free plot sold, never free a sold one.
 */
export const ColonySetupFile = z
  .object({
    colonySetup: z.literal(1),
    project: ColonyProjectInput,
    plots: z.array(ColonySetupPlot).max(2000).default([]),
  })
  .strict();
export type ColonySetupFile = z.infer<typeof ColonySetupFile>;
export interface ColonySetupResult {
  project: ColonyProject;
  plots: ColonyImportResult;
}
