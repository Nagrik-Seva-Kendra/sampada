/**
 * In-memory sliding-window counter: "at most `max` hits per key in `windowMs`".
 * Same spirit as the OTP store (lost on restart, which is fine for abuse limits).
 * Old hits are pruned on every check and idle keys are swept, so memory stays small.
 */
export class RateWindow {
  private readonly hits = new Map<string, number[]>();
  private lastSweep = 0;

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Records a hit and returns true, or returns false (no hit recorded) when the key is over its limit. */
  take(key: string, now = Date.now()): boolean {
    this.sweep(now);
    const from = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > from);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    return true;
  }

  /** Milliseconds until the key may hit again (0 when it may now). */
  retryAfter(key: string, now = Date.now()): number {
    const list = (this.hits.get(key) ?? []).filter((t) => t > now - this.windowMs);
    if (list.length < this.max) return 0;
    return Math.max(0, list[0]! + this.windowMs - now);
  }

  private sweep(now: number): void {
    if (now - this.lastSweep < this.windowMs) return;
    this.lastSweep = now;
    for (const [k, list] of this.hits) {
      if (!list.some((t) => t > now - this.windowMs)) this.hits.delete(k);
    }
  }
}
