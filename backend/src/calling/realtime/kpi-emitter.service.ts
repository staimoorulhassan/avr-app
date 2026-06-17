import { Injectable, Logger } from '@nestjs/common';
import { KpiAggregatorService } from '../campaigns/kpi-aggregator.service';
import { SocketServerService } from './socket-server.service';

const KPI_INTERVAL_MS = 2000; // NFR: 2-second refresh

@Injectable()
export class KpiEmitterService {
  private readonly logger = new Logger(KpiEmitterService.name);
  private readonly timers = new Map<string, ReturnType<typeof setInterval>>();

  constructor(
    private readonly kpiAggregator: KpiAggregatorService,
    private readonly socketServer: SocketServerService,
  ) {}

  startEmitting(campaignId: string): void {
    if (this.timers.has(campaignId)) return;

    const timer = setInterval(() => {
      this.kpiAggregator
        .getKpi(campaignId)
        .then((kpi) => {
          this.socketServer.emitToCampaignRoom(campaignId, 'campaign.kpi', kpi);
        })
        .catch((err: unknown) => {
          this.logger.error(`KPI emit failed for ${campaignId}: ${String(err)}`);
        });
    }, KPI_INTERVAL_MS);

    this.timers.set(campaignId, timer);
    this.logger.log(`KPI emitter started for campaign ${campaignId}`);
  }

  stopEmitting(campaignId: string): void {
    const timer = this.timers.get(campaignId);
    if (timer) {
      clearInterval(timer);
      this.timers.delete(campaignId);
      this.logger.log(`KPI emitter stopped for campaign ${campaignId}`);
    }
  }

  stopAll(): void {
    for (const [campaignId] of this.timers) {
      this.stopEmitting(campaignId);
    }
  }
}
