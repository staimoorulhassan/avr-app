import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

const DNC_KEY_PREFIX = 'dnc:';

export interface DncScrubResult {
  suppressed: string[];
  clean: string[];
}

@Injectable()
export class DncGateService implements OnModuleInit {
  private readonly logger = new Logger(DncGateService.name);
  private redis: Redis;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    this.redis = new Redis(
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379',
      { lazyConnect: true, maxRetriesPerRequest: 3 },
    );
  }

  async isDnc(e164Phone: string): Promise<boolean> {
    const result = await this.redis.hget(DNC_KEY_PREFIX + e164Phone, 'exists');
    return result !== null;
  }

  async suppress(e164Phone: string): Promise<void> {
    await this.redis.hset(DNC_KEY_PREFIX + e164Phone, 'exists', '1');
  }

  async bulkLoad(phones: string[]): Promise<void> {
    if (phones.length === 0) return;
    const pipeline = this.redis.pipeline();
    for (const phone of phones) {
      pipeline.hset(DNC_KEY_PREFIX + phone, 'exists', '1');
    }
    await pipeline.exec();
  }

  async batchScrub(phones: string[]): Promise<DncScrubResult> {
    const pipeline = this.redis.pipeline();
    for (const phone of phones) {
      pipeline.hget(DNC_KEY_PREFIX + phone, 'exists');
    }
    const results = await pipeline.exec();
    const suppressed: string[] = [];
    const clean: string[] = [];
    (results ?? []).forEach((result, i) => {
      const [, value] = result as [Error | null, string | null];
      if (value !== null) {
        suppressed.push(phones[i]);
      } else {
        clean.push(phones[i]);
      }
    });
    return { suppressed, clean };
  }

  getRedis(): Redis {
    return this.redis;
  }
}
