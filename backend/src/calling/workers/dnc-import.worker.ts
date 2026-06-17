import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, Job } from 'bullmq';
import { QUEUE_NAMES } from './queue-config';
import { DncGateService } from '../compliance/dnc-gate.service';

export interface DncImportJobData {
  phones: string[];
  importedBy?: string;
  organisationId: string;
}

@Injectable()
export class DncImportWorker implements OnModuleInit {
  private readonly logger = new Logger(DncImportWorker.name);
  private worker: Worker | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly dncGate: DncGateService,
  ) {}

  onModuleInit(): void {
    const redisUrl =
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);

    this.worker = new Worker<DncImportJobData>(
      QUEUE_NAMES.DNC_IMPORT,
      async (job: Job<DncImportJobData>) => this.process(job),
      {
        connection: {
          host: url.hostname,
          port: parseInt(url.port || '6379', 10),
        },
        concurrency: 1,
      },
    );

    this.worker.on('completed', (job) =>
      this.logger.log(
        `DNC import job ${job.id} completed (${job.data.phones.length} phones)`,
      ),
    );
    this.worker.on('failed', (job, err) =>
      this.logger.error(`DNC import job ${job?.id} failed: ${err.message}`),
    );
  }

  private async process(job: Job<DncImportJobData>): Promise<void> {
    const { phones, importedBy, organisationId } = job.data;
    await this.dncGate.bulkLoad(phones);
    this.logger.log(
      `DNC import: ${phones.length} phones loaded by ${importedBy ?? 'system'} for org ${organisationId}`,
    );
  }
}
