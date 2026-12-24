/**
 * Stamp duty and registration fee of the documents other than a registry, by the
 * rates the owner gave for the calculator app (lease slabs confirmed 24-12-2026).
 * Every rupee figure is rounded up, as SAMPADA does (release to a blood relation on
 * Rs 4,01,280: stamp Rs 2,007 + fee Rs 3,211, checked there 05-12-2026). Pure.
 */
import { rupees } from "./calculator.js";

export interface Duty {
  stamp: number;
  registration: number;
  total: number;
  /** Per cent of the base; null = a fixed amount. */
  stampPct: number | null;
  regPct: number | null;
}
const duty = (stamp: number, registration: number, stampPct: number | null, regPct: number | null): Duty => ({ stamp, registration, total: stamp + registration, stampPct, regPct });

/** Gift or release (हक त्याग) on the guideline value; `kin` = to a blood relation. */
export function kinDeedDuty(deed: "gift" | "release", value: number, kin: boolean, urban: boolean): Duty {
  const [s, r] = deed === "gift" ? (kin ? [0.0675, 0.008] : [urban ? 0.095 : 0.065, 0.03]) : kin ? [0.005, 0.008] : [0.05, 0.008];
  const stamp = rupees(value * s);
  return duty(deed === "release" ? Math.max(1000, stamp) : stamp, rupees(value * r), +(s * 100).toFixed(2), +(r * 100).toFixed(2));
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
/** The rent of the whole time. */
export function leaseRent(t: LeaseTerms): number {
  let sum = 0;
  for (let y = 0; y * 12 < t.months; y++) sum += t.rent * (1 + (t.risePct ?? 0) / 100) ** Math.floor(y / (t.riseEvery || 1)) * Math.min(12, t.months - y * 12);
  return rupees(sum);
}
const LEASE_SLABS: [upToMonths: number, pct: number][] = [[60, 0.1], [120, 0.5], [240, 1], [359, 2], [Infinity, 5.5]];
/** Lease: under a year a fixed amount, else by the slab on the higher of the whole rent and the guideline value; the fee is 3/4 of the stamp. */
export function leaseDuty(t: LeaseTerms, value: number): Duty & { rent: number; base: number } {
  const rent = leaseRent(t);
  const base = Math.max(rent, value);
  if (t.months < 12) return { ...duty(500, 1000, null, null), rent, base };
  const pct = LEASE_SLABS.find(([m]) => t.months <= m)![1];
  const stamp = Math.max(500, rupees((base * pct) / 100));
  return { ...duty(stamp, Math.max(1000, rupees(stamp * 0.75)), pct, null), rent, base };
}

export type LoanDeed = "emHome" | "emBusiness" | "mortgage" | "mortgagePossession" | "nagarNigam";
export const LOAN_DEEDS: LoanDeed[] = ["emHome", "emBusiness", "mortgage", "mortgagePossession", "nagarNigam"];
/** The stamp on an equitable mortgage never goes above this. */
export const EM_STAMP_MAX = 1_000_000;
/** Mortgage deeds on the loan amount; `full` = the stamp before the EM limit. */
export function loanDuty(deed: LoanDeed, amount: number): Duty & { full: number } {
  const pct = { emHome: 0.25, emBusiness: 0.5, mortgage: 1, mortgagePossession: 9.5, nagarNigam: 1 }[deed];
  const em = deed === "emHome" || deed === "emBusiness";
  const full = rupees((amount * pct) / 100);
  return { ...duty(em ? Math.min(EM_STAMP_MAX, full) : full, em ? 1000 : rupees((amount * 0.8) / 100), pct, em ? null : 0.8), full };
}

export const RECONVEYANCE_DUTY = duty(5000, 1000, null, null);
export const WILL_DUTY = duty(0, 1000, null, null);
