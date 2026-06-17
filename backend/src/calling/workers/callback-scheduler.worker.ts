import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, Queue, Job } from 'bullmq';
import { DateTime } from 'luxon';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { QUEUE_NAMES } from './queue-config';
import { CallbackService } from '../callbacks/callbacks.service';
import { Campaign, CampaignStatus } from '../entities/campaign.entity';

export interface CallbackJobData {
  callbackId: string;
  leadId: string;
  campaignId: string;
  scheduledFor: string; // ISO string
}

@Injectable()
export class CallbackSchedulerWorker implements OnModuleInit {
  private readonly logger = new Logger(CallbackSchedulerWorker.name);
  private worker: Worker | null = null;
  private queue: Queue | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly callbackService: CallbackService,
    @InjectRepository(Campaign, 'calling')
    private readonly campaignRepo: Repository<Campaign>,
  ) {}

  onModuleInit(): void {
    const redisUrl =
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);
    const connection = {
      host: url.hostname,
      port: parseInt(url.port || '6379', 10),
    };

    this.queue = new Queue<CallbackJobData>(QUEUE_NAMES.CALLBACK_SCHEDULER, {
      connection,
    });

    this.worker = new Worker<CallbackJobData>(
      QUEUE_NAMES.CALLBACK_SCHEDULER,
      async (job: Job<CallbackJobData>) => this.process(job),
      { connection, concurrency: 5 },
    );

    this.worker.on('completed', (job) =>
      this.logger.log(`Callback job ${job.id} completed`),
    );
    this.worker.on('failed', (job, err) =>
      this.logger.error(`Callback job ${job?.id} failed: ${err.message}`),
    );
  }

  async enqueue(data: CallbackJobData): Promise<void> {
    if (!this.queue) return;
    const scheduledFor = new Date(data.scheduledFor);
    const delayMs = Math.max(0, scheduledFor.getTime() - Date.now());
    await this.queue.add('callback', data, { delay: delayMs, priority: 2 });
    this.logger.log(
      `Callback enqueued for lead ${data.leadId} in ${Math.round(delayMs / 1000)}s`,
    );
  }

  private async process(job: Job<CallbackJobData>): Promise<void> {
    const { callbackId, leadId, campaignId, scheduledFor } = job.data;

    const campaign = await this.campaignRepo.findOne({ where: { id: campaignId } });
    if (!campaign || campaign.status !== CampaignStatus.ACTIVE) {
      this.logger.warn(
        `Callback ${callbackId}: campaign ${campaignId} not active — marking missed`,
      );
      await this.callbackService.markMissed(callbackId);
      return;
    }

    // Check if scheduledFor time-of-day is inside permitted hours
    const dt = DateTime.fromISO(scheduledFor).setZone(campaign.timezone);
    const [startH, startM] = campaign.permittedHoursStart.split(':').map(Number);
    const [endH, endM] = campaign.permittedHoursEnd.split(':').map(Number);
    const windowStart = dt.set({ hour: startH, minute: startM, second: 0, millisecond: 0 });
    const windowEnd = dt.set({ hour: endH, minute: endM, second: 0, millisecond: 0 });

    if (dt < windowStart || dt > windowEnd) {
      // Re-enqueue at the start of the next permitted window
      const nextWindow = dt.plus({ days: 1 }).set({
        hour: startH,
        minute: startM,
        second: 0,
        millisecond: 0,
      });
      this.logger.log(
        `Callback ${callbackId}: outside permitted hours — re-queuing for ${nextWindow.toISO() ?? ''}`,
      );
      await this.enqueue({
        callbackId,
        leadId,
        campaignId,
        scheduledFor: nextWindow.toISO() ?? new Date().toISOString(),
      });
      return;
    }

    // Enqueue as a priority dialing job
    if (this.queue) {
      const dialQueue = new Queue(QUEUE_NAMES.DIALING, {
        connection: {
          host: new URL(
            this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379',
          ).hostname,
        },
      });
      await dialQueue.add(
        'callback-dial',
        { leadId, campaignId, callbackId, priority: true },
        { priority: 1 },
      );
      await dialQueue.close();
    }

    await this.callbackService.markCompleted(callbackId);
    this.logger.log(
      `Callback ${callbackId}: lead ${leadId} dispatched to dialing queue`,
    );
  }
}
