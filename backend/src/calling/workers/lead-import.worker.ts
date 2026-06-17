import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, Job } from 'bullmq';
import { QUEUE_NAMES } from './queue-config';
import { CsvImporterService } from '../leads/csv-importer.service';

export interface LeadImportJobData {
  csvBuffer: number[]; // Buffer serialized as number array for BullMQ
  listName: string;
  organisationId: string;
  importedBy?: string;
}

@Injectable()
export class LeadImportWorker implements OnModuleInit {
  private readonly logger = new Logger(LeadImportWorker.name);
  private worker: Worker | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly csvImporter: CsvImporterService,
  ) {}

  onModuleInit(): void {
    const redisUrl =
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);

    this.worker = new Worker<LeadImportJobData>(
      QUEUE_NAMES.LEAD_IMPORT,
      async (job: Job<LeadImportJobData>) => this.process(job),
      {
        connection: {
          host: url.hostname,
          port: parseInt(url.port || '6379', 10),
        },
        concurrency: 2,
      },
    );

    this.worker.on('completed', (job) =>
      this.logger.log(`Lead import job ${job.id} completed`),
    );
    this.worker.on('failed', (job, err) =>
      this.logger.error(`Lead import job ${job?.id} failed: ${err.message}`),
    );
  }

  private async process(job: Job<LeadImportJobData>): Promise<void> {
    const { csvBuffer, listName, organisationId, importedBy } = job.data;
    const buffer = Buffer.from(csvBuffer);
    await this.csvImporter.importCsv(
      buffer,
      listName,
      organisationId,
      importedBy,
    );
  }
}
