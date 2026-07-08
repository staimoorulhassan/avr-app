import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { Request } from 'express';
import { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { extractRequestMeta } from '../common/request-meta';
import { AuditService } from './audit.service';
import { ActivityEventType } from './activity-log.entity';

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Global coverage (FR-001, "most of the logs"): record a generic ACTION entry for
 * state-changing requests. Paths already captured explicitly elsewhere (auth
 * login/logout, recording listen) are skipped to avoid duplicate entries.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    const method = req.method?.toUpperCase();
    const path = req.originalUrl || req.url || '';

    const skip =
      !STATE_CHANGING.has(method) ||
      path.startsWith('/auth/') ||               // login/logout logged explicitly
      /\/calls\/[^/]+\/listen/.test(path) ||     // RECORDING_LISTENED logged explicitly
      path.includes('/recordings/');             // recording actions logged explicitly

    return next.handle().pipe(
      tap(() => {
        if (skip) return;
        const user = (req as unknown as { user?: JwtPayload }).user;
        const meta = extractRequestMeta(req);
        void this.audit.record({
          actorId: user?.sub ?? null,
          actorUsername: user?.username ?? null,
          actorRole: user?.role ?? null,
          eventType: ActivityEventType.ACTION,
          description: `${method} ${path.split('?')[0]}`,
          ipAddress: meta.ipAddress,
          device: meta.device,
        });
      }),
    );
  }
}
