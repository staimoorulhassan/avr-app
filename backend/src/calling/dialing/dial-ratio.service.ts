import { Injectable, Logger } from '@nestjs/common';

const MIN_RATIO = 1.0;
const MAX_RATIO = 3.0;
const ABANDON_THRESHOLD = 0.025; // 2.5% abandon-rate cap (FCC safe harbour buffer)
const IDLE_TIME_THRESHOLD_MS = 5000;
const ADJUSTMENT_STEP = 0.1;

interface CampaignMetrics {
  answeredCalls: number;
  abandonedCalls: number;
  totalIdleTimeMs: number;
  idleSamples: number;
  lastEvaluated: number;
  currentRatio: number;
}

@Injectable()
export class DialRatioService {
  private readonly logger = new Logger(DialRatioService.name);
  private readonly metrics = new Map<string, CampaignMetrics>();
  private intervalMap = new Map<string, NodeJS.Timeout>();

  startTracking(campaignId: string): void {
    if (this.intervalMap.has(campaignId)) return;
    this.metrics.set(campaignId, {
      answeredCalls: 0,
      abandonedCalls: 0,
      totalIdleTimeMs: 0,
      idleSamples: 0,
      lastEvaluated: Date.now(),
      currentRatio: 1.5,
    });
    // Evaluate every 30s (research.md algorithm spec)
    const interval = setInterval(() => this.evaluate(campaignId), 30_000);
    this.intervalMap.set(campaignId, interval);
  }

  stopTracking(campaignId: string): void {
    const interval = this.intervalMap.get(campaignId);
    if (interval) {
      clearInterval(interval);
      this.intervalMap.delete(campaignId);
    }
    this.metrics.delete(campaignId);
  }

  recordAnswer(campaignId: string): void {
    const m = this.metrics.get(campaignId);
    if (m) m.answeredCalls++;
  }

  recordAbandon(campaignId: string): void {
    const m = this.metrics.get(campaignId);
    if (m) m.abandonedCalls++;
  }

  recordIdleTime(campaignId: string, idleMs: number): void {
    const m = this.metrics.get(campaignId);
    if (m) {
      m.totalIdleTimeMs += idleMs;
      m.idleSamples++;
    }
  }

  getRatio(campaignId: string): number {
    return this.metrics.get(campaignId)?.currentRatio ?? 1.5;
  }

  concurrentDials(campaignId: string, availableSlots: number): number {
    const ratio = this.getRatio(campaignId);
    return Math.max(1, Math.floor(availableSlots * ratio));
  }

  private evaluate(campaignId: string): void {
    const m = this.metrics.get(campaignId);
    if (!m) return;

    const abandonRate =
      m.answeredCalls > 0 ? m.abandonedCalls / m.answeredCalls : 0;
    const avgIdleMs = m.idleSamples > 0 ? m.totalIdleTimeMs / m.idleSamples : 0;

    let newRatio = m.currentRatio;
    if (abandonRate > ABANDON_THRESHOLD) {
      newRatio = Math.max(MIN_RATIO, newRatio - ADJUSTMENT_STEP);
    } else if (avgIdleMs > IDLE_TIME_THRESHOLD_MS) {
      newRatio = Math.min(MAX_RATIO, newRatio + ADJUSTMENT_STEP);
    }

    m.currentRatio = parseFloat(newRatio.toFixed(1));
    m.answeredCalls = 0;
    m.abandonedCalls = 0;
    m.totalIdleTimeMs = 0;
    m.idleSamples = 0;
    m.lastEvaluated = Date.now();

    this.logger.debug(
      `Campaign ${campaignId}: ratio=${m.currentRatio} abandonRate=${(abandonRate * 100).toFixed(2)}% avgIdle=${avgIdleMs.toFixed(0)}ms`,
    );
  }
}
