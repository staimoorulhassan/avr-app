import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { QUEUE_NAMES } from '../workers/queue-config';

export interface DispositionStat {
  dispositionCode: string;
  count: number;
  percentage: number;
}

export interface CampaignReport {
  campaignId: string;
  from: string;
  to: string;
  totalDials: number;
  totalConnects: number;
  connectRate: number;
  totalOptOuts: number;
  totalCallbacks: number;
  avgDurationSeconds: number;
  dispositionBreakdown: DispositionStat[];
  hourlyStats?: Array<{ hour: string; dials: number; connects: number }>;
}

export interface AgentReport {
  agentId: string;
  totalCalls: number;
  avgHandleTimeSeconds: number;
  dispositionBreakdown: DispositionStat[];
}

export type GroupBy = 'hour' | 'day' | 'none';

@Injectable()
export class ReportingService {
  private readonly logger = new Logger(ReportingService.name);

  constructor(
    @InjectDataSource('calling') private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  async getCampaignReport(
    campaignId: string,
    from: Date,
    to: Date,
    groupBy: GroupBy = 'none',
  ): Promise<CampaignReport> {
    const conn = this.dataSource;

    const summary = await conn.query<
      Array<{
        total_dials: string;
        total_connects: string;
        total_opt_outs: string;
        total_callbacks: string;
        avg_duration: string;
      }>
    >(
      `SELECT
         COUNT(*) AS total_dials,
         COUNT(*) FILTER (WHERE ended_at IS NOT NULL AND disposition_code NOT IN ('NO_ANSWER','BUSY','VOICEMAIL','SYS_ERROR')) AS total_connects,
         COUNT(*) FILTER (WHERE disposition_code = 'ANS_OPT_OUT') AS total_opt_outs,
         COUNT(*) FILTER (WHERE disposition_code = 'ANS_CALLBACK') AS total_callbacks,
         COALESCE(AVG(EXTRACT(EPOCH FROM (ended_at - dialed_at))), 0) AS avg_duration
       FROM call_records
       WHERE campaign_id = $1 AND dialed_at >= $2 AND dialed_at <= $3`,
      [campaignId, from, to],
    );

    const dispositions = await conn.query<
      Array<{ disposition_code: string; cnt: string }>
    >(
      `SELECT disposition_code, COUNT(*) AS cnt
       FROM call_records
       WHERE campaign_id = $1 AND dialed_at >= $2 AND dialed_at <= $3
         AND disposition_code IS NOT NULL
       GROUP BY disposition_code
       ORDER BY cnt DESC`,
      [campaignId, from, to],
    );

    const row = summary[0];
    const totalDials = parseInt(row?.total_dials ?? '0', 10);
    const totalConnects = parseInt(row?.total_connects ?? '0', 10);

    const dispositionBreakdown: DispositionStat[] = dispositions.map((d) => ({
      dispositionCode: d.disposition_code,
      count: parseInt(d.cnt, 10),
      percentage: totalDials > 0 ? (parseInt(d.cnt, 10) / totalDials) * 100 : 0,
    }));

    let hourlyStats:
      | Array<{ hour: string; dials: number; connects: number }>
      | undefined;

    if (groupBy === 'hour' || groupBy === 'day') {
      const trunc = groupBy === 'hour' ? 'hour' : 'day';
      const rows = await conn.query<
        Array<{ bucket: string; dials: string; connects: string }>
      >(
        `SELECT
           date_trunc($1, dialed_at) AS bucket,
           COUNT(*) AS dials,
           COUNT(*) FILTER (WHERE ended_at IS NOT NULL AND disposition_code NOT IN ('NO_ANSWER','BUSY','VOICEMAIL','SYS_ERROR')) AS connects
         FROM call_records
         WHERE campaign_id = $2 AND dialed_at >= $3 AND dialed_at <= $4
         GROUP BY bucket
         ORDER BY bucket ASC`,
        [trunc, campaignId, from, to],
      );
      hourlyStats = rows.map((r) => ({
        hour: r.bucket,
        dials: parseInt(r.dials, 10),
        connects: parseInt(r.connects, 10),
      }));
    }

    return {
      campaignId,
      from: from.toISOString(),
      to: to.toISOString(),
      totalDials,
      totalConnects,
      connectRate: totalDials > 0 ? totalConnects / totalDials : 0,
      totalOptOuts: parseInt(row?.total_opt_outs ?? '0', 10),
      totalCallbacks: parseInt(row?.total_callbacks ?? '0', 10),
      avgDurationSeconds: Math.round(parseFloat(row?.avg_duration ?? '0')),
      dispositionBreakdown,
      hourlyStats,
    };
  }

  async getAgentReport(agentId: string, from: Date, to: Date): Promise<AgentReport> {
    const conn = this.dataSource;

    const summary = await conn.query<
      Array<{ total_calls: string; avg_handle: string }>
    >(
      `SELECT COUNT(*) AS total_calls,
              COALESCE(AVG(EXTRACT(EPOCH FROM (ended_at - dialed_at))), 0) AS avg_handle
       FROM call_records
       WHERE agent_id = $1 AND dialed_at >= $2 AND dialed_at <= $3`,
      [agentId, from, to],
    );

    const dispositions = await conn.query<
      Array<{ disposition_code: string; cnt: string }>
    >(
      `SELECT disposition_code, COUNT(*) AS cnt
       FROM call_records
       WHERE agent_id = $1 AND dialed_at >= $2 AND dialed_at <= $3
         AND disposition_code IS NOT NULL
       GROUP BY disposition_code ORDER BY cnt DESC`,
      [agentId, from, to],
    );

    const row = summary[0];
    const totalCalls = parseInt(row?.total_calls ?? '0', 10);

    return {
      agentId,
      totalCalls,
      avgHandleTimeSeconds: Math.round(parseFloat(row?.avg_handle ?? '0')),
      dispositionBreakdown: dispositions.map((d) => ({
        dispositionCode: d.disposition_code,
        count: parseInt(d.cnt, 10),
        percentage: totalCalls > 0 ? (parseInt(d.cnt, 10) / totalCalls) * 100 : 0,
      })),
    };
  }

  async enqueueExport(
    campaignId: string,
    from: Date,
    to: Date,
  ): Promise<string> {
    const redisUrl =
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);
    const queue = new Queue(QUEUE_NAMES.REPORT_EXPORT, {
      connection: { host: url.hostname, port: parseInt(url.port || '6379', 10) },
    });
    const job = await queue.add('export', {
      campaignId,
      from: from.toISOString(),
      to: to.toISOString(),
    });
    await queue.close();
    this.logger.log(`Report export enqueued: job=${job.id} campaign=${campaignId}`);
    return job.id ?? '';
  }

  /**
   * T106: AMD false-negative rate — calls that answered and ran >30 s but have no ivr_hangup
   * event and were not intentionally transferred. These are likely voicemails that bypassed AMD.
   * Expose via GET /calling/reports/amd-fnr?campaignId=&from=&to=
   */
  async getAmdFalseNegativeRate(
    campaignId: string,
    from: Date,
    to: Date,
  ): Promise<{ suspectedFalseNegatives: number; totalDials: number; fnrPercent: number }> {
    const fnrRows = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(DISTINCT cr.id) AS count
       FROM call_records cr
       JOIN call_events ce ON ce.call_id = cr.id AND ce.event_type = 'answered'
       WHERE cr.campaign_id = $1
         AND cr.dialed_at >= $2 AND cr.dialed_at <= $3
         AND cr.disposition_code NOT IN ('IVR','VOICEMAIL','ANS_XFER','ANS_XFER_FAIL')
         AND EXTRACT(EPOCH FROM (cr.ended_at - cr.dialed_at)) > 30
         AND NOT EXISTS (
           SELECT 1 FROM call_events ce2
           WHERE ce2.call_id = cr.id AND ce2.event_type = 'ivr_hangup'
         )`,
      [campaignId, from, to],
    );
    const totalRows = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count FROM call_records
       WHERE campaign_id = $1 AND dialed_at >= $2 AND dialed_at <= $3`,
      [campaignId, from, to],
    );
    const suspected = parseInt(fnrRows[0]?.count ?? '0', 10);
    const total = parseInt(totalRows[0]?.count ?? '0', 10);
    return {
      suspectedFalseNegatives: suspected,
      totalDials: total,
      fnrPercent: total > 0 ? Math.round((suspected / total) * 10000) / 100 : 0,
    };
  }

  async streamCsvRows(
    campaignId: string,
    from: Date,
    to: Date,
  ): Promise<Array<Record<string, unknown>>> {
    return this.dataSource.query<Array<Record<string, unknown>>>(
      `SELECT id, lead_id, campaign_id, agent_id, dialed_at, ended_at,
              disposition_code, notes, ai_first_byte_ms, recording_ref
       FROM call_records
       WHERE campaign_id = $1 AND dialed_at >= $2 AND dialed_at <= $3
       ORDER BY dialed_at ASC`,
      [campaignId, from, to],
    );
  }
}
