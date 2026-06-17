import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Lead, LeadStatus } from '../entities/lead.entity';
import { CallEventService } from '../realtime/call-event.service';
import { CallEventType } from '../entities/call-event.entity';
import { DncGateService } from './dnc-gate.service';
import { AuditLoggerService } from './audit-logger.service';
import {
  ComplianceCheckType,
  ComplianceResult,
} from '../entities/compliance-log.entity';

export interface OptOutRequest {
  phone: string;
  leadId: string;
  callRecordId: string;
  campaignId: string;
  source: 'dtmf' | 'verbal';
}

@Injectable()
export class OptOutProcessorService {
  private readonly logger = new Logger(OptOutProcessorService.name);

  constructor(
    @InjectRepository(Lead, 'calling')
    private readonly leadRepo: Repository<Lead>,
    private readonly dncGate: DncGateService,
    private readonly auditLogger: AuditLoggerService,
    private readonly callEventService: CallEventService,
  ) {}

  async process(request: OptOutRequest): Promise<void> {
    const startMs = Date.now();
    this.logger.log(
      `Processing opt-out for lead ${request.leadId} phone=${request.phone}`,
    );

    // 1. Update Redis DNC hot cache (immediate)
    await this.dncGate.suppress(request.phone);

    // 2. Update Lead status to suppressed
    await this.leadRepo.update(request.leadId, {
      status: LeadStatus.SUPPRESSED,
      optOutFlag: true,
      optOutAt: new Date(),
    });

    // 3. Append-only compliance log (no UPDATE/DELETE — Constitution IV)
    await this.auditLogger.log({
      leadId: request.leadId,
      campaignId: request.campaignId,
      callRecordId: request.callRecordId,
      checkType: ComplianceCheckType.OPT_OUT,
      result: ComplianceResult.FAIL,
      reason: `Opt-out via ${request.source}`,
    });

    // 4. Emit structured CallEvent (Constitution IV)
    await this.callEventService.emit({
      callId: request.callRecordId,
      campaignId: request.campaignId,
      eventType: CallEventType.OPT_OUT_DETECTED,
      metadata: { phone: request.phone, source: request.source },
    });

    const elapsedMs = Date.now() - startMs;
    this.logger.log(
      `Opt-out processed in ${elapsedMs}ms for lead ${request.leadId}`,
    );

    if (elapsedMs > 60_000) {
      this.logger.error(
        `Opt-out SLA violation: ${elapsedMs}ms > 60s for lead ${request.leadId}`,
      );
    }
  }
}
