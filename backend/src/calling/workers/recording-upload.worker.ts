import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, Job } from 'bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs/promises';
import { QUEUE_NAMES } from './queue-config';
import { S3Service } from '../storage/s3.service';
import { CallRecord } from '../entities/call-record.entity';

export interface RecordingUploadJobData {
  callRecordId: string;
  campaignId: string;
  localFilePath: string;
  year: string;
  month: string;
}

@Injectable()
export class RecordingUploadWorker implements OnModuleInit {
  private readonly logger = new Logger(RecordingUploadWorker.name);
  private worker: Worker | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly s3: S3Service,
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
  ) {}

  onModuleInit(): void {
    const redisUrl =
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);

    this.worker = new Worker<RecordingUploadJobData>(
      QUEUE_NAMES.RECORDING_UPLOAD,
      async (job: Job<RecordingUploadJobData>) => this.process(job),
      {
        connection: {
          host: url.hostname,
          port: parseInt(url.port || '6379', 10),
        },
        concurrency: 4,
      },
    );
    this.worker.on('failed', (job, err) =>
      this.logger.error(`Recording upload ${job?.id} failed: ${err.message}`),
    );
  }

  private async process(job: Job<RecordingUploadJobData>): Promise<void> {
    const { callRecordId, campaignId, localFilePath, year, month } = job.data;
    const s3Key = `recordings/${year}/${month}/${campaignId}/${callRecordId}.wav`;

    const buffer = await fs.readFile(localFilePath);
    await this.s3.uploadRecording(buffer, s3Key);

    await this.callRecordRepo.update(callRecordId, { recordingRef: s3Key });

    // Clean up local file after successful upload
    await fs.unlink(localFilePath).catch(() => {});

    this.logger.log(`Recording uploaded: ${s3Key}`);
  }
}
