import {
  Controller,
  Get,
  Query,
  UseGuards,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { CallRecord } from '../entities/call-record.entity';

interface MetricsRow {
  campaign_id: string;
  totalcalls: string;
  answeredcalls: string;
  avgduration: string;
  transfercount: string;
}

interface CampaignMetrics {
  campaignId: string;
  totalCalls: number;
  answeredCalls: number;
  answerRate: number;
  transferCount: number;
  transferRate: number;
  avgDurationSeconds: number;
}

@UseGuards(JwtAuthGuard)
@Controller('api/v1/calling')
export class MetricsController {
  private readonly logger = new Logger(MetricsController.name);

  constructor(
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
  ) {}

  @Get('metrics')
  async getMetrics(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('campaignId') campaignId?: string,
  ): Promise<CampaignMetrics[]> {
    const qb = this.callRecordRepo
      .createQueryBuilder('cr')
      .select('cr.campaignId', 'campaign_id')
      .addSelect('COUNT(*)', 'totalcalls')
      .addSelect(
        "SUM(CASE WHEN cr.endedAt IS NOT NULL THEN 1 ELSE 0 END)",
        'answeredcalls',
      )
      .addSelect('AVG(cr.durationSeconds)', 'avgduration')
      .addSelect(
        "COUNT(CASE WHEN cr.status = 'transferring' OR cr.dispositionCode = 'transferred' THEN 1 END)",
        'transfercount',
      )
      .groupBy('cr.campaignId');

    if (from) {
      qb.andWhere('cr.dialedAt >= :from', { from: new Date(from) });
    }
    if (to) {
      qb.andWhere('cr.dialedAt <= :to', { to: new Date(to) });
    }
    if (campaignId) {
      qb.andWhere('cr.campaignId = :campaignId', { campaignId });
    }

    const rows = (await qb.getRawMany()) as MetricsRow[];

    return rows.map((row) => {
      const total = parseInt(row.totalcalls, 10) || 0;
      const answered = parseInt(row.answeredcalls, 10) || 0;
      const transfers = parseInt(row.transfercount, 10) || 0;
      const avgDur = parseFloat(row.avgduration) || 0;

      return {
        campaignId: row.campaign_id,
        totalCalls: total,
        answeredCalls: answered,
        answerRate: total > 0 ? Math.round((answered / total) * 10000) / 100 : 0,
        transferCount: transfers,
        transferRate: answered > 0 ? Math.round((transfers / answered) * 10000) / 100 : 0,
        avgDurationSeconds: Math.round(avgDur),
      };
    });
  }
}
