import {
  Injectable,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DateTime } from 'luxon';
import { Callback, CallbackStatus } from '../entities/callback.entity';
import { Campaign } from '../entities/campaign.entity';

@Injectable()
export class CallbackService {
  private readonly logger = new Logger(CallbackService.name);

  constructor(
    @InjectRepository(Callback, 'calling')
    private readonly callbackRepo: Repository<Callback>,
    @InjectRepository(Campaign, 'calling')
    private readonly campaignRepo: Repository<Campaign>,
  ) {}

  async scheduleCallback(
    leadId: string,
    campaignId: string,
    scheduledFor: Date,
    sourceCallId: string,
  ): Promise<Callback> {
    if (scheduledFor <= new Date()) {
      throw new BadRequestException('Callback scheduledFor must be in the future');
    }

    const campaign = await this.campaignRepo.findOne({ where: { id: campaignId } });
    if (campaign) {
      const dt = DateTime.fromJSDate(scheduledFor).setZone(campaign.timezone);
      const [startH, startM] = campaign.permittedHoursStart.split(':').map(Number);
      const [endH, endM] = campaign.permittedHoursEnd.split(':').map(Number);
      const windowStart = dt.set({ hour: startH, minute: startM, second: 0, millisecond: 0 });
      const windowEnd = dt.set({ hour: endH, minute: endM, second: 0, millisecond: 0 });
      if (dt < windowStart || dt > windowEnd) {
        this.logger.warn(
          `Callback for lead ${leadId} at ${scheduledFor.toISOString()} is outside campaign permitted hours — worker will re-queue at next window`,
        );
      }
    }

    const callback = this.callbackRepo.create({
      leadId,
      campaignId,
      scheduledFor,
      sourceCallId,
      status: CallbackStatus.PENDING,
    });

    const saved = await this.callbackRepo.save(callback);
    this.logger.log(
      `Callback scheduled: lead=${leadId} campaign=${campaignId} at=${scheduledFor.toISOString()}`,
    );
    return saved;
  }

  async markCompleted(callbackId: string): Promise<void> {
    await this.callbackRepo.update(callbackId, {
      status: CallbackStatus.COMPLETED,
    });
  }

  async markMissed(callbackId: string): Promise<void> {
    await this.callbackRepo.update(callbackId, {
      status: CallbackStatus.MISSED,
    });
  }

  async findPending(campaignId: string): Promise<Callback[]> {
    return this.callbackRepo.find({
      where: { campaignId, status: CallbackStatus.PENDING },
      order: { scheduledFor: 'ASC' },
    });
  }
}
