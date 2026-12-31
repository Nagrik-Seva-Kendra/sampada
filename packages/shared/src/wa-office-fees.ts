import { z } from "zod";

/**
 * The office's own charges quoted by the WhatsApp bot ("रजिस्ट्री खर्च जानना").
 * Total charges, writing fee included. Stamp duty / registration fee are
 * separate (government). Owner-editable from the web (PUT /whatsapp/fees).
 * Where nothing is filled in the bot tells no amount: the customer asks the
 * office by phone (null from officeFeeFor).
 */
export const WaOfficeFees = z
  .object({
    /** Sale deed (registry): by the higher of consideration and guideline value; ascending. */
    registrySlabs: z
      .array(z.object({ upTo: z.number().int().positive(), fee: z.number().int().nonnegative() }))
      .max(10),
    /** Above the last slab, or without any. */
    registryAbove: z.number().int().nonnegative().nullable(),
    gdaPatta: z.number().int().nonnegative().nullable(),
    otherDocs: z.number().int().nonnegative().nullable(),
  })
  .strict();
export type WaOfficeFees = z.infer<typeof WaOfficeFees>;

/** The owner's word of 31-12-2026: no amounts, for no document. */
export const DEFAULT_OFFICE_FEES: WaOfficeFees = { registrySlabs: [], registryAbove: null, gdaPatta: null, otherDocs: null };
/** An amount is filled in somewhere. */
export const tellsOfficeFees = (cfg: WaOfficeFees): boolean => cfg.registrySlabs.length > 0 || [cfg.registryAbove, cfg.gdaPatta, cfg.otherDocs].some((x) => x !== null);

export type WaFeeKind = "registry" | "gdaPatta" | "other";

/**
 * Office fee for a document. Registry: the slab of max(consideration, guideline
 * value) -- "up to 50 lakh" includes 50 lakh exactly. null = the office tells it by phone.
 */
export function officeFeeFor(kind: WaFeeKind, value: number | null | undefined, cfg: WaOfficeFees = DEFAULT_OFFICE_FEES): number | null {
  if (kind === "gdaPatta") return cfg.gdaPatta;
  if (kind === "other") return cfg.otherDocs;
  if (!(typeof value === "number" && value > 0)) return null;
  const slabs = [...cfg.registrySlabs].sort((a, b) => a.upTo - b.upTo);
  return slabs.find((s) => value <= s.upTo)?.fee ?? cfg.registryAbove;
}

/** A WhatsApp number the bot stopped answering (spam / abuse); OWNER/ADMIN can unblock. */
export interface WaBlockedContact {
  phone: string;
  phoneMasked: string;
  reason: "spam" | "abuse";
  blockedAt: string;
}
