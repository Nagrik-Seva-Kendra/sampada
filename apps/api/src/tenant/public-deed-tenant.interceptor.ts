import { CallHandler, ExecutionContext, GoneException, Injectable, NestInterceptor } from "@nestjs/common";
import type { Observable } from "rxjs";
import { ClsService } from "nestjs-cls";
import { PrismaService } from "../prisma/prisma.service.js";
import { TENANT_KEY } from "./tenant-context.js";

/** Days a share link stays open after the deed was last worked on (PUBLIC_LINK_DAYS; 0 = never closes). */
export function publicLinkDays(): number {
  const raw = process.env.PUBLIC_LINK_DAYS;
  const n = raw === undefined || raw.trim() === "" ? 30 : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 30;
}

/**
 * A share link closes when its deed is no longer active, or when nobody (staff or
 * party) has touched the deed for `days` days. Any edit reopens it, so a party
 * still filling the form is never cut off; an old link found later is.
 */
export function isLinkExpired(deed: { status: string; updatedAt: Date }, now: Date, days: number): boolean {
  if (deed.status !== "active") return true;
  if (days <= 0) return false;
  return now.getTime() - deed.updatedAt.getTime() > days * 24 * 60 * 60 * 1000;
}

export const LINK_CLOSED_MESSAGE = "यह लिंक अब बंद हो चुका है। नया लिंक पाने के लिए कार्यालय से संपर्क करें।";

/**
 * Party-facing (no-auth) deed routes need an org in context so the shared,
 * tenant-scoped services work. We resolve the org from the deed (or party) the
 * route is keyed on — via the UNSCOPED client — and set it in CLS: a share link
 * "adopts" the deed's organization. If nothing matches, a sentinel org is set so
 * downstream scoped reads simply return nothing (clean not-found) rather than
 * leaking across orgs or throwing.
 */
@Injectable()
export class PublicDeedTenantInterceptor implements NestInterceptor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<{ params?: Record<string, string> }>();
    const id = req.params?.deedId ?? req.params?.id;
    let organizationId = "__no_org__";
    if (id) {
      const now = new Date();
      const days = publicLinkDays();
      const deed = await this.prisma.$unscoped.deedTemplate.findUnique({
        where: { id },
        select: { organizationId: true, status: true, updatedAt: true },
      });
      if (deed?.organizationId) {
        if (isLinkExpired(deed, now, days)) throw new GoneException(LINK_CLOSED_MESSAGE);
        organizationId = deed.organizationId;
      } else {
        const party = await this.prisma.$unscoped.party.findUnique({
          where: { id },
          select: { organizationId: true },
        });
        if (party?.organizationId) {
          // A party link is open while any deed the party is on is still open.
          const links = await this.prisma.$unscoped.deedParty.findMany({ where: { partyId: id }, select: { deedId: true } });
          const deeds = links.length
            ? await this.prisma.$unscoped.deedTemplate.findMany({
                where: { id: { in: links.map((l: { deedId: string }) => l.deedId) } },
                select: { status: true, updatedAt: true },
              })
            : [];
          if (deeds.length && deeds.every((d: { status: string; updatedAt: Date }) => isLinkExpired(d, now, days))) throw new GoneException(LINK_CLOSED_MESSAGE);
          organizationId = party.organizationId;
        }
      }
    }
    this.cls.set(TENANT_KEY, {
      userId: "public",
      organizationId,
      membershipId: "public",
      role: "EMPLOYEE",
    });
    return next.handle();
  }
}
