import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/user.entity';
import { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { extractRequestMeta } from '../common/request-meta';
import { AuditService, AUDIT_SLUG, ActivityFilters } from './audit.service';
import { ActivityEventType } from './activity-log.entity';

/**
 * Admin-only audit view API at a hidden (non-obvious) base path. Access is
 * enforced by JwtAuthGuard + RolesGuard(@Roles ADMIN) — the obscure slug is a
 * convenience layer, NEVER the sole gate (FR-005 / FR-006).
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller(`api/v1/${AUDIT_SLUG}`)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get('activity')
  async activity(@Query() q: ActivityFilters, @Req() req: Request) {
    const user = (req as unknown as { user?: JwtPayload }).user;
    const meta = extractRequestMeta(req);
    // FR-010: viewing the audit log is itself an auditable action.
    await this.audit.record({
      actorId: user?.sub ?? null,
      actorUsername: user?.username ?? null,
      actorRole: user?.role ?? null,
      eventType: ActivityEventType.AUDIT_VIEWED,
      description: 'Viewed activity log',
      ipAddress: meta.ipAddress,
      device: meta.device,
    });
    return this.audit.listActivity(q);
  }

  @Get('sessions')
  async sessions(@Query() q: ActivityFilters) {
    return this.audit.listSessions(q);
  }
}
