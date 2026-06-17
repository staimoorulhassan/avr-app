import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { Campaign } from '../entities/campaign.entity';

export interface CampaignKpi {
  campaignId: string;
  activeCalls: number;
  callsPerHour: number;
  connectRate: number;
  totalDials: number;
  totalConnects: number;
  optOuts: number;
  alertFired: boolean;
}

@Injectable()
export class KpiAggregatorService {
  private readonly logger = new Logger(KpiAggregatorService.name);
  private readonly redis: Redis;

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(Campaign, 'calling')
    private readonly campaignRepo: Repository<Campaign>,
  ) {
    this.redis = new Redis(
      config.get<string>('REDIS_URL') ?? 'redis://localhost:6379',
    );
  }

  private key(campaignId: string, field: string): string {
    return `kpi:${campaignId}:${field}`;
  }

  async incrementActive(campaignId: string): Promise<void> {
    await this.redis.incr(this.key(campaignId, 'active'));
  }

  async decrementActive(campaignId: string): Promise<void> {
    await this.redis.decr(this.key(campaignId, 'active'));
  }

  async incrementDials(campaignId: string): Promise<void> {
    await this.redis.incr(this.key(campaignId, 'dials'));
  }

  async incrementConnects(campaignId: string): Promise<void> {
    await this.redis.incr(this.key(campaignId, 'connects'));
  }

  async incrementOptOuts(campaignId: string): Promise<void> {
    await this.redis.incr(this.key(campaignId, 'opt_outs'));
  }

  async getKpi(campaignId: string): Promise<CampaignKpi> {
    const [active, dials, connects, optOuts, cph] = await Promise.all([
      this.redis.get(this.key(campaignId, 'active')),
      this.redis.get(this.key(campaignId, 'dials')),
      this.redis.get(this.key(campaignId, 'connects')),
      this.redis.get(this.key(campaignId, 'opt_outs')),
      this.redis.get(this.key(campaignId, 'cph')),
    ]);

    const activeCalls = Math.max(0, parseInt(active ?? '0', 10));
    const totalDials = parseInt(dials ?? '0', 10);
    const totalConnects = parseInt(connects ?? '0', 10);
    const connectRate = totalDials > 0 ? totalConnects / totalDials : 0;
    const callsPerHour = parseInt(cph ?? '0', 10);
    const totalOptOuts = parseInt(optOuts ?? '0', 10);

    const campaign = await this.campaignRepo.findOne({ where: { id: campaignId } });
    const threshold = campaign?.connectAlertThreshold ?? null;
    const alertFired =
      threshold !== null && totalDials >= 10 && connectRate < Number(threshold);

    if (alertFired) {
      this.logger.warn(
        `Campaign ${campaignId}: connectRate ${(connectRate * 100).toFixed(1)}% below threshold ${(Number(threshold) * 100).toFixed(1)}%`,
      );
    }

    return {
      campaignId,
      activeCalls,
      callsPerHour,
      connectRate,
      totalDials,
      totalConnects,
      optOuts: totalOptOuts,
      alertFired,
    };
  }

  async resetKpi(campaignId: string): Promise<void> {
    const keys = ['active', 'dials', 'connects', 'opt_outs', 'cph'].map((f) =>
      this.key(campaignId, f),
    );
    if (keys.length > 0) await this.redis.del(...keys);
  }

  async updateCph(campaignId: string, cph: number): Promise<void> {
    await this.redis.set(this.key(campaignId, 'cph'), String(Math.round(cph)));
  }
}
