import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  ComplianceCheckType,
  ComplianceResult,
} from '../entities/compliance-log.entity';

export interface AuditLogEntry {
  leadId: string;
  campaignId: string;
  callRecordId?: string | null;
  checkType: ComplianceCheckType;
  result: ComplianceResult;
  reason?: string | null;
}

@Injectable()
export class AuditLoggerService {
  private readonly logger = new Logger(AuditLoggerService.name);

  constructor(
    @InjectDataSource('calling') private readonly dataSource: DataSource,
  ) {}

  async log(entry: AuditLogEntry): Promise<void> {
    await this.dataSource
      .createQueryBuilder()
      .insert()
      .into('compliance_logs')
      .values({
        lead_id: entry.leadId,
        campaign_id: entry.campaignId,
        call_record_id: entry.callRecordId ?? null,
        check_type: entry.checkType,
        result: entry.result,
        reason: entry.reason ?? null,
      })
      .execute();
  }

  async logBatch(entries: AuditLogEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const values = entries.map((e) => ({
      lead_id: e.leadId,
      campaign_id: e.campaignId,
      call_record_id: e.callRecordId ?? null,
      check_type: e.checkType,
      result: e.result,
      reason: e.reason ?? null,
    }));
    await this.dataSource
      .createQueryBuilder()
      .insert()
      .into('compliance_logs')
      .values(values)
      .execute();
  }
}
