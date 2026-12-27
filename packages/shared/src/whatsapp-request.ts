import { z } from "zod";
import type { IdPhotoKind } from "./id-photos.js";
import type { WaNotification } from "./wa-notify.js";

/**
 * API contract for the web "WhatsApp अनुरोध" pages: draft requests collected
 * by the WhatsApp bot (DraftIntake rows), shown to the office for follow-up.
 */

/** Office workflow once the customer has submitted the request. */
export const WaWorkStatus = z.enum([
  "NEW",
  "IN_PROGRESS",
  "DRAFT_READY",
  /** The customer replied "सही है" to the draft sent on WhatsApp. */
  "CUSTOMER_APPROVED",
  /** The customer replied with a correction to the draft. */
  "CORRECTION_REQUESTED",
  "DONE",
  "REJECTED",
]);
export type WaWorkStatus = z.infer<typeof WaWorkStatus>;

/** The bot conversation's own state. */
export const WaIntakeStatus = z.enum(["ACTIVE", "SUBMITTED", "CANCELLED"]);
export type WaIntakeStatus = z.infer<typeof WaIntakeStatus>;

export interface WaPropertySummary {
  district: string | null;
  tehsil: string | null;
  village: string | null;
  locality: string | null;
  khasraOrPlotNo: string | null;
  propertyType: string | null;
  areaValue: number | null;
  areaUnit: string | null;
}

/** Row on the list page. Phone is masked to its last 4 digits. */
export interface WaRequestListItem {
  id: string;
  /** Request number the customer was given: last 6 chars of id, uppercase. */
  ref: string;
  customerName: string | null;
  phoneMasked: string;
  status: WaIntakeStatus;
  workStatus: WaWorkStatus | null;
  needsStaff: boolean;
  createdAt: string;
  buyerName: string | null;
  amount: number | null;
  amountMode: "CUSTOM" | "GUIDELINE" | null;
  /** e.g. "वार्ड 12, ग्वालियर · खसरा 45/2" (null when nothing was read from the registry). */
  propertySummary: string | null;
  assigneeName: string | null;
  /** Which document the customer asked for (older requests: "sale"). */
  deedType: WaDeedType;
  /** Registry date (customer's choice, then the staff-confirmed one) and geo-tag photo. */
  schedule?: WaRegistrySchedule;
}

/** Registry date + geo-tag photo of a request. Days are IST "YYYY-MM-DD". */
export interface WaRegistrySchedule {
  preferredDate: string | null;
  alternateDate: string | null;
  timeOfDay: "MORNING" | "AFTERNOON" | null;
  /** Confirmed by staff (the customer is told and reminded a day before). */
  registryDate: string | null;
  registryTime: string | null;
  reminderSentAt: string | null;
  /** SELF: customer with the Sampada 2.0 app; STAFF: office staff, paid per photo. */
  geoTagMode: "SELF" | "STAFF" | null;
  geoTagPhotos: number | null;
  geoTagTakenAt: string | null;
  /** What the office takes for the property's geo tag (GEOTAG_FEE), however many photos. */
  geoTagFee: number;
  /** Anywhere Registration: the other SRO the customer chose (null = the property's own SRO / not asked). */
  anywhereSro: string | null;
  /** Anywhere Registration over ₹10 lakh with no PAN collected yet. */
  anywherePanPending: boolean;
}

/** List filter on the registry date (confirmed, else the customer's preferred one). */
export const WaRegistryWhen = z.enum(["today", "tomorrow", "week"]);
export type WaRegistryWhen = z.infer<typeof WaRegistryWhen>;

export type WaDeedType = "sale" | "mortgage" | "other";
export type WaDocState = "received" | "later" | null;

/** One person on a mortgage deed (the mortgagor or a witness). Aadhaar masked. */
export interface WaPerson {
  role: string; // "बंधककर्ता" | "पहला गवाह" | "दूसरा गवाह"
  name: string | null;
  /** पुत्र / पुत्री / पत्नी -- decides "पुत्र श्री" / "पत्नी श्री" and the honorific. */
  relation: "पुत्र" | "पुत्री" | "पत्नी" | null;
  fatherName: string | null;
  motherName: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
  aadhaarMasked: string | null;
  /** Read from the Aadhaar/PAN card when the customer confirmed it. */
  dob?: string | null;
  gender?: string | null;
  panMasked?: string | null;
}

/** State of one ID photo: received (viewable), customer will send later, deleted by retention, or not yet. */
export type WaIdPhotoState = "received" | "later" | "deleted" | null;

/** One person's ID-card photos and the checks made on them. */
export interface WaIdCards {
  /** "buyer" | "mortgagor" | "witness1" | "witness2" -- used by GET /:id/id-photo?party=. */
  party: string;
  heading: string;
  photos: { kind: IdPhotoKind; label: string; state: WaIdPhotoState }[];
  /** Filled from the card after the customer said "हाँ" (else typed). */
  aadhaarFromCard: boolean;
  panFromCard: boolean;
  /** Hindi warnings ("आधार और PAN कार्ड पर नाम मेल नहीं खाता" ...). */
  warnings: string[];
  /** Same warnings as keys, for the UI's language. */
  warningKinds?: import("./id-photos.js").IdWarningKind[];
}

export interface WaRequestList {
  data: WaRequestListItem[];
  /** Badge count: NEW for OWNER/ADMIN; for others their own NEW + IN_PROGRESS. */
  newCount: number;
}

/** GET /whatsapp/requests/summary -- drives the sidebar item. */
export interface WaRequestSummary {
  newCount: number;
  /** OWNER/ADMIN: sees every request, assigns, reveals. */
  canManage: boolean;
  /** Show the sidebar item: always for managers, others only with ≥1 assigned request. */
  visible: boolean;
}

export interface WaDeedParty {
  name: string;
  relation: string | null;
}

/** Full request. Aadhaar/PAN are masked here; POST /reveal returns them (OWNER/ADMIN only). */
export interface WaRequestDetail extends WaRequestListItem {
  /** Full WhatsApp number -- staff need it to contact the customer. */
  phone: string;
  step: string;
  updatedAt: string;
  assigneeId: string | null;
  staffNote: string | null;
  buyer: {
    name: string | null;
    relation: "पुत्र" | "पुत्री" | "पत्नी" | null;
    fatherName: string | null;
    motherName: string | null;
    mobile: string | null;
    email: string | null;
    address: string | null;
    aadhaarMasked: string | null;
    panMasked: string | null;
    dob?: string | null;
    gender?: string | null;
  };
  sellerPanMasked: string | null;
  tax: { panRequired: boolean; sftReported: boolean; tdsApplies: boolean } | null;
  registry: {
    isSaleDeed: boolean;
    documentType: string | null;
    registrationNo: string | null;
    registrationDate: string | null;
    /** Buyers of the old deed = current owners (sellers of the new one). */
    currentOwners: WaDeedParty[];
    previousSellers: WaDeedParty[];
    property: WaPropertySummary | null;
    consideration: number | null;
  } | null;
  /**
   * The customer's answers for a plot deed (null when not asked -- not a plot,
   * or the conversation predates the questions). Each: true/false, null = "पता नहीं".
   */
  plot: { hasBuilding: boolean | null; corner: boolean | null; boundaryWall: boolean | null } | null;
  /** बंधक पत्र: papers, owner check, and the mortgagor + two witnesses in that order (null for other documents). */
  mortgage: {
    people: WaPerson[];
    /** Each required paper: received, customer will send it later, or not yet. */
    docs: { sanction: WaDocState; registry: WaDocState; transfer: WaDocState };
    /** Registry's owner is still the owner (false: died / will / mutation ... → transfer paper). null = पता नहीं, undefined → not asked yet. */
    ownerIsCurrent: boolean | null | undefined;
    /** Owners named in the registry, as read from it. */
    registryOwners: string[];
  } | null;
  /** "कोई और दस्तावेज़": what the customer wrote they want (e.g. "दान पत्र"). */
  requestedDeed: string | null;
  /** ID-card photos per person (empty when none were asked). */
  idCards: WaIdCards[];
  /** When the ID photos were deleted by the retention job (ISO), else null. */
  idPhotosPurgedAt: string | null;
  /** Request number(s) whose details the returning customer chose to reuse (same WhatsApp number). */
  reusedFrom?: string[];
  /** The deed (in the app) drafted for this request, once linked. */
  deed?: { id: string; type: string; title: string } | null;
  /** Draft sent to the customer for checking, and their answer. */
  draftReview?: {
    /** pending: not delivered yet (24h window closed); sent: waiting for the answer; approved / correction: answered. */
    state: "pending" | "sent" | "approved" | "correction";
    sentAt: string | null;
    reply: string | null;
    replyAt: string | null;
  } | null;
  /** OWNER/ADMIN, linked deed and status DRAFT_READY: may send the draft to the customer. */
  canSendDraft?: boolean;
  /** WhatsApp messages sent for this request (status updates ...), oldest first. PENDING ones can be resent. */
  notifications?: WaNotification[];
  /** Follow-up reminders for this request (after it is DONE). */
  followUp?: {
    kind: "auto" | "none" | "agreement" | "patta";
    termEndDate: string | null;
    /** The kind the rules use: auto → sale / mortgage; null → no follow-up. */
    effectiveKind: import("./wa-calls.js").FollowUpKind | null;
    items: import("./wa-calls.js").FollowUpItem[];
    optedOut: boolean;
  };
  /** Rating, feedback, corrections the customer sent after submitting, packet sent. */
  satisfaction?: import("./satisfaction.js").WaSatisfaction;
  /** Files the customer sent: index 0 is the registry, then extras. */
  documents: {
    index: number;
    /** Hindi label (kept for older clients). */
    label: string;
    /** What the file is, for the UI's language; extra → "additional document n". */
    kind?: "sanction" | "registry" | "transfer" | "first" | "oldRegistry" | "extra";
    n?: number;
  }[];
  /** Whether the caller may use POST /reveal. */
  canReveal: boolean;
  /** Whether the caller may change the assignee (OWNER/ADMIN). */
  canAssign: boolean;
}

export interface WaRevealResult {
  aadhaar: string | null;
  pan: string | null;
  sellerPan: string | null;
  /** Mortgage deeds: each person's Aadhaar, same order as detail.mortgage.people. */
  people: { role: string; aadhaar: string | null }[];
}

export interface WaAssignee {
  id: string;
  name: string;
}

export const WaRequestUpdateInput = z
  .object({
    workStatus: WaWorkStatus.optional(),
    assigneeId: z.string().trim().min(1).max(64).nullable().optional(),
    staffNote: z.string().max(2000).nullable().optional(),
    /** Link (or unlink with null) the deed drafted for this request. */
    deedTemplateId: z.string().trim().min(1).max(64).nullable().optional(),
    /** Confirmed registry day and time; the customer gets a WhatsApp when both are set or changed. */
    registryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    registryTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    /** Geo-tag photos taken by staff: count, and taken (true) / not yet (false). */
    geoTagPhotos: z.number().int().min(0).max(50).nullable().optional(),
    geoTagTaken: z.boolean().optional(),
    /** Follow-up after the registry: auto (from the deed type), none, or agreement / patta for "other" documents. */
    followUpKind: z.enum(["auto", "none", "agreement", "patta"]).optional(),
    /** End of the agreement / loan / patta period (IST "YYYY-MM-DD"); null = not known. */
    termEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  })
  .strict();
export type WaRequestUpdateInput = z.infer<typeof WaRequestUpdateInput>;

/** DELETE /whatsapp/requests/:id -- confirm must be the request number (last 6 of the id, uppercase). */
export const WaDeleteInput = z.object({ confirm: z.string().max(40) }).strict();
export type WaDeleteInput = z.infer<typeof WaDeleteInput>;

/** POST /whatsapp/requests/bulk-delete -- confirm must be "DELETE <count>". */
export const WaBulkDeleteInput = z
  .object({ ids: z.array(z.string().trim().min(1).max(64)).min(1).max(100), confirm: z.string().max(40) })
  .strict();
export type WaBulkDeleteInput = z.infer<typeof WaBulkDeleteInput>;

export interface WaDeleteResult {
  ref: string;
  /** The deed made from this request is NOT deleted -- only unlinked; delete it separately if needed. */
  deedTemplateId: string | null;
  filesDeleted: number;
}

export interface WaBulkDeleteResult {
  deleted: WaDeleteResult[];
  failed: { id: string; ref: string; reason: string }[];
}

/** POST /whatsapp/requests/:id/send-draft -- the customer-copy PDF built in the browser. */
export const WaSendDraftInput = z.object({ pdfBase64: z.string().min(10).max(14_000_000) }).strict();
export type WaSendDraftInput = z.infer<typeof WaSendDraftInput>;

/** GET /whatsapp/requests/:id/draft-for-customer -- deed text with every Aadhaar/PAN cut to its last 4. */
export interface WaDraftForCustomer {
  title: string;
  content: string;
  fileName: string;
}

const AADHAAR_IN_TEXT = /(?<![\d०-९])([2-9२-९][\d०-९]{3})[\s-]?([\d०-९]{4})[\s-]?([\d०-९]{4})(?![\d०-९])/g;
const PAN_IN_TEXT = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;

/**
 * Customer copy of a deed: every Aadhaar number (12 digits, spaced or not,
 * Devanagari digits too) becomes "XXXX XXXX 1234" and every PAN "XXXXXX234F"
 * -- only the last 4 characters stay.
 */
export function maskIdNumbers(text: string): string {
  return text
    .replace(AADHAAR_IN_TEXT, (_m, _a, _b, c: string) => `XXXX XXXX ${c}`)
    .replace(PAN_IN_TEXT, (p) => `XXXXXX${p.slice(-4)}`);
}
