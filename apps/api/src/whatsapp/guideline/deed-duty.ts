/**
 * Stamp duty and registration fee of the documents other than a registry, as SAMPADA's own duty
 * page works them out (sampada.mpigr.gov.in, Stamp Duty / Registration Fees Calculation, every
 * document below tried there on 24-12-2026). Every duty in a sum is rounded up on its own. Pure.
 */
import { conveyanceParts, partsTotal, rupees } from "./calculator.js";

export interface Duty {
  stamp: number;
  registration: number;
  total: number;
  /** Per cent of the base; null = a fixed amount. */
  stampPct: number | null;
  regPct: number | null;
}
const duty = (stamp: number, registration: number, stampPct: number | null, regPct: number | null): Duty => ({ stamp, registration, total: stamp + registration, stampPct, regPct });

/** Who counts as family for a gift, a release and a partition (Schedule 1-A of the Stamp Act in MP, as SAMPADA prints it). */
export const FAMILY_HI = "माता-पिता, पति-पत्नी, बेटा-बेटी, बहू, भाई-बहन, पोता-पोती, नाती-नातिन";
/**
 * Gift or release (हक त्याग) on the guideline value; `kin` = to a member of the family (FAMILY_HI).
 * A gift within the family takes half of the govt duty of a sale (2.5%), the rest as in a sale: 6.75% in a
 * city, 3.75% in a village (Rs 4,41,600 there: 11,040 + 0 + 4,416 + 1,104 = Rs 16,560, fee 3,533).
 * A release has the govt duty alone, the same everywhere (the same land: Rs 2,208, fee 3,533).
 */
export function kinDeedDuty(deed: "gift" | "release", value: number, kin: boolean, urban: boolean): Duty {
  if (deed === "release") return duty(Math.max(1000, rupees(value * (kin ? 0.005 : 0.05))), rupees(value * 0.008), kin ? 0.5 : 5, 0.8);
  const stamp = partsTotal(conveyanceParts(value, urban, 0, kin ? 0.025 : 0.05));
  return kin ? duty(stamp, rupees(value * 0.008), urban ? 6.75 : 3.75, 0.8) : duty(stamp, rupees(value * 0.03), urban ? 9.5 : 6.5, 3);
}

export interface LeaseTerms {
  /** Rent for a month. */
  rent: number;
  /** The whole time, in months. */
  months: number;
  /** The rent goes up by this per cent (0 = never) every `riseEvery` years. */
  risePct?: number;
  riseEvery?: number;
}
/** The rent of an average year, over the whole time. */
export function leaseRent(t: LeaseTerms): number {
  let sum = 0;
  for (let y = 0; y * 12 < t.months; y++) sum += t.rent * (1 + (t.risePct ?? 0) / 100) ** Math.floor(y / (t.riseEvery || 1)) * Math.min(12, t.months - y * 12);
  return t.months ? rupees((sum * 12) / t.months) : 0;
}
/** Up to five years 0.1%, ten 0.5%, twenty 1%, under thirty 2%; thirty or more 5%, and upkar on that. */
const LEASE_SLABS: [upToMonths: number, govtPct: number][] = [[60, 0.1], [120, 0.5], [240, 1], [359, 2], [Infinity, 5]];
/**
 * Lease: under a year a fixed amount, else by the slab on the higher of one average year's rent and the guideline
 * value, at least Rs 500; the fee is 3/4 of the govt duty (never of the upkar), at least Rs 1,000. Checked:
 * 3 years at Rs 95,123 a month = 0.1% of Rs 11,41,476 = Rs 1,142 + 1,000; 30 years on a value of Rs 4,41,600
 * = 22,080 + 2,208 = Rs 24,288, fee 16,560.
 */
export function leaseDuty(t: LeaseTerms, value: number): Duty & { rent: number; base: number } {
  const rent = leaseRent(t);
  const base = Math.max(rent, value);
  if (t.months < 12) return { ...duty(500, 1000, null, null), rent, base };
  const pct = LEASE_SLABS.find(([m]) => t.months <= m)![1];
  const govt = Math.max(500, rupees((base * pct) / 100));
  const long = pct === 5;
  return { ...duty(govt + (long ? rupees(govt * 0.1) : 0), Math.max(1000, rupees(govt * 0.75)), long ? 5.5 : pct, null), rent, base };
}

export type LoanDeed = "emHome" | "emBusiness" | "mortgage" | "mortgagePossession" | "nagarNigam";
export const LOAN_DEEDS: LoanDeed[] = ["emHome", "emBusiness", "mortgage", "mortgagePossession", "nagarNigam"];
/** The stamp on an equitable mortgage never goes above this (Rs 5 lakh govt + 5 lakh janpad). */
export const EM_STAMP_MAX = 1_000_000;
/** The home-loan rate of an equitable mortgage is for loans up to this. */
export const EM_HOME_MAX = 100_000_000;
/**
 * Mortgage deeds on the loan amount: half govt, half janpad duty, each rounded up (Rs 12,34,567: EM of a home loan
 * 1,544 + 1,544, mortgage 6,173 + 6,173, fee 9,877). With possession it is the duty of a sale, so it needs to know
 * whether the property is inside a nagar nigam / nagar palika. `full` = the stamp before the EM limit.
 */
export function loanDuty(deed: LoanDeed, amount: number, urban = true): Duty & { full: number } {
  if (deed === "mortgagePossession") {
    const stamp = partsTotal(conveyanceParts(amount, urban));
    return { ...duty(stamp, rupees(amount * 0.008), urban ? 9.5 : 6.5, 0.8), full: stamp };
  }
  const em = deed === "emHome" || deed === "emBusiness";
  const pct = em ? (deed === "emHome" && amount <= EM_HOME_MAX ? 0.25 : 0.5) : 1;
  const half = rupees((amount * pct) / 200);
  const full = half * 2;
  return { ...duty(em ? Math.min(EM_STAMP_MAX, full) : full, em ? 1000 : rupees(amount * 0.008), pct, em ? null : 0.8), full };
}

export const RECONVEYANCE_DUTY = duty(5000, 1000, null, null);
export const WILL_DUTY = duty(0, 1000, null, null);
/**
 * The wife or a daughter taken in as co-owner (सह-स्वामित्व विलेख), and nobody else: the same whatever the property is
 * worth. The State keeps it to Rs 1,000 with the upkar of 10% on it, and a fee of Rs 100 (in force since 01-07-2019);
 * the office's own bill of 26-12-2026 has these two amounts.
 */
export const COOWNER_DUTY = duty(1100, 100, null, null);
