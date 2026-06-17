import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, Job } from 'bullmq';
import { QUEUE_NAMES } from './queue-config';
import { ReportingService } from '../reporting/reporting.service';
import { S3Service } from '../storage/s3.service';

export interface ReportExportJobData {
  campaignId: string;
  from: string;
  to: string;
}

const LARGE_EXPORT_THRESHOLD = 50_000;

function rowsToCsv(rows: Array<Record<string, unknown>>): Buffer {
  if (rows.length === 0) return Buffer.from('');
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.join(','),
    ...rows.map((row) =>
      headers
        .map((h) => {
          const val = row[h];
          if (val === null || val === undefined) return '';
          const str = String(val).replace(/"/g, '""');
          return str.includes(',') || str.includes('"') || str.includes('\n')
            ? `"${str}"`
            : str;
        })
        .join(','),
    ),
  ];
  return Buffer.from(lines.join('\n'), 'utf-8');
}

@Injectable()
export class ReportExportWorker implements OnModuleInit {
  private readonly logger = new Logger(ReportExportWorker.name);
  private worker: Worker | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly reporting: ReportingService,
    private readonly s3: S3Service,
  ) {}

  onModuleInit(): void {
    const redisUrl =
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);

    this.worker = new Worker<ReportExportJobData>(
      QUEUE_NAMES.REPORT_EXPORT,
      async (job: Job<ReportExportJobData>) => this.process(job),
      {
        connection: {
          host: url.hostname,
          port: parseInt(url.port || '6379', 10),
        },
        concurrency: 2,
      },
    );

    this.worker.on('completed', (job) =>
      this.logger.log(`Report export job ${job.id} completed`),
    );
    this.worker.on('failed', (job, err) =>
      this.logger.error(
        `Report export job ${job?.id} failed: ${err.message}`,
      ),
    );
  }

  private async process(job: Job<ReportExportJobData>): Promise<{ downloadUrl: string }> {
    const { campaignId, from, to } = job.data;
    const fromDate = new Date(from);
    const toDate = new Date(to);

    const rows = await this.reporting.streamCsvRows(campaignId, fromDate, toDate);

    if (rows.length > LARGE_EXPORT_THRESHOLD) {
      this.logger.warn(
        `Large export: ${rows.length} rows for campaign ${campaignId}`,
      );
    }

    const csv = rowsToCsv(rows);
    const key = `reports/${campaignId}/${job.id ?? Date.now().toString()}.csv`;
    await this.s3.uploadRecording(csv, key);
    const downloadUrl = await this.s3.getPresignedUrl(key, 3600);

    this.logger.log(
      `Report exported: ${rows.length} rows → ${key}`,
    );
    return { downloadUrl };
  }
}
