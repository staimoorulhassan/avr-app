import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, Job } from 'bullmq';
import { QUEUE_NAMES } from './queue-config';
import { DialingEngineService } from '../dialing/dialing-engine.service';

export interface DialingJobData {
  campaignId: string;
}

@Injectable()
export class DialingWorker implements OnModuleInit {
  private readonly logger = new Logger(DialingWorker.name);
  private worker: Worker | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly dialingEngine: DialingEngineService,
  ) {}

  onModuleInit(): void {
    const redisUrl =
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);

    this.worker = new Worker<DialingJobData>(
      QUEUE_NAMES.DIALING,
      async (job: Job<DialingJobData>) => this.process(job),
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
        `Dialing job ${job.id} for campaign ${job.data.campaignId} completed`,
      ),
    );
    this.worker.on('failed', (job, err) =>
      this.logger.error(
        `Dialing job ${job?.id} for campaign ${job?.data?.campaignId} failed: ${err.message}`,
      ),
    );
  }

  private async process(job: Job<DialingJobData>): Promise<void> {
    const { campaignId } = job.data;
    this.logger.log(`Starting dialing engine for campaign ${campaignId}`);
    await this.dialingEngine.startCampaign(campaignId);
  }
}
