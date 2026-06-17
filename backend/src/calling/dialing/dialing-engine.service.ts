import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import {
  Campaign,
  CampaignStatus,
  DialingMode,
} from '../entities/campaign.entity';
import { Lead, LeadStatus } from '../entities/lead.entity';
import { CallRecord, CallDirection } from '../entities/call-record.entity';
import { CallEventType } from '../entities/call-event.entity';
import { DncGateService } from '../compliance/dnc-gate.service';
import { AuditLoggerService } from '../compliance/audit-logger.service';
import {
  ComplianceCheckType,
  ComplianceResult,
} from '../entities/compliance-log.entity';
import { LaunchValidatorService } from '../campaigns/launch-validator.service';
import { CallEventService } from '../realtime/call-event.service';
import { AriClientService } from '../telephony/ari-client.service';
import { DialRatioService } from './dial-ratio.service';
import { VapiOutboundService } from '../ai-agent/vapi-outbound.service';

const CAMPAIGN_CONTROL_CHANNEL = 'campaign:control';

@Injectable()
export class DialingEngineService {
  private readonly logger = new Logger(DialingEngineService.name);
  private readonly activeEngines = new Map<string, boolean>();
  private redis: Redis;

  constructor(
    private readonly config: ConfigService,
    private readonly dncGate: DncGateService,
    private readonly auditLogger: AuditLoggerService,
    private readonly launchValidator: LaunchValidatorService,
    private readonly callEventService: CallEventService,
    private readonly ariClient: AriClientService,
    private readonly vapiOutbound: VapiOutboundService,
    private readonly dialRatio: DialRatioService,
    @InjectRepository(Campaign, 'calling')
    private readonly campaignRepo: Repository<Campaign>,
    @InjectRepository(Lead, 'calling')
    private readonly leadRepo: Repository<Lead>,
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
  ) {
    const redisUrl =
      config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    this.redis = new Redis(redisUrl);
    this.redis.subscribe(CAMPAIGN_CONTROL_CHANNEL).catch(() => {});
    this.redis.on('message', (_channel, message) => {
      void this.handleControlMessage(message);
    });
  }

  async startCampaign(campaignId: string): Promise<void> {
    if (this.activeEngines.get(campaignId)) return;
    this.activeEngines.set(campaignId, true);
    this.dialRatio.startTracking(campaignId);
    void this.dialLoop(campaignId);
  }

  async stopCampaign(campaignId: string): Promise<void> {
    this.activeEngines.set(campaignId, false);
    this.dialRatio.stopTracking(campaignId);
  }

  private async handleControlMessage(message: string): Promise<void> {
    try {
      const { action, campaignId } = JSON.parse(message) as {
        action: string;
        campaignId: string;
      };
      if (action === 'PAUSE' || action === 'STOP') {
        await this.stopCampaign(campaignId);
        this.logger.log(
          `Campaign ${campaignId} engine stopped via pub/sub: ${action}`,
        );
      }
    } catch {}
  }

  async sendControlMessage(
    campaignId: string,
    action: 'PAUSE' | 'STOP' | 'RESUME',
  ): Promise<void> {
    const publisher = new Redis(
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379',
    );
    await publisher.publish(
      CAMPAIGN_CONTROL_CHANNEL,
      JSON.stringify({ action, campaignId }),
    );
    await publisher.quit();
  }

  private async dialLoop(campaignId: string): Promise<void> {
    const campaign = await this.campaignRepo.findOne({
      where: { id: campaignId },
    });
    if (!campaign) return;

    while (this.activeEngines.get(campaignId)) {
      if (!this.launchValidator.isInsidePermittedHours(campaign)) {
        this.logger.log(
          `Campaign ${campaignId}: outside permitted hours, pausing`,
        );
        await new Promise((resolve) => setTimeout(resolve, 60_000));
        continue;
      }

      const lead = await this.nextEligibleLead(
        campaignId,
        campaign.maxAttemptsPerLead,
        campaign.organisationId,
      );
      if (!lead) {
        this.logger.log(`Campaign ${campaignId}: no more eligible leads`);
        await this.completeCampaign(campaignId);
        break;
      }

      await this.dialLead(lead, campaign);

      // Pacing: predictive mode uses ratio, others pace at 1 call/iteration
      if (campaign.dialingMode !== DialingMode.PREVIEW) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }

  private async nextEligibleLead(
    campaignId: string,
    maxAttempts: number,
    organisationId: string,
  ): Promise<Lead | null> {
    return this.leadRepo
      .createQueryBuilder('l')
      .where('l.organisationId = :organisationId', { organisationId })
      .andWhere('l.status = :status', { status: LeadStatus.IN_QUEUE })
      .andWhere('l.callAttemptCount < :maxAttempts', { maxAttempts })
      .andWhere('l.optOutFlag = false')
      .orderBy('l.createdAt', 'ASC')
      .getOne();
  }

  private async dialLead(lead: Lead, campaign: Campaign): Promise<void> {
    // DNC gate check (synchronous before every dial — Constitution I)
    const isDnc = await this.dncGate.isDnc(lead.phone);
    if (isDnc) {
      await this.auditLogger.log({
        leadId: lead.id,
        campaignId: campaign.id,
        checkType: ComplianceCheckType.DNC_LOOKUP,
        result: ComplianceResult.FAIL,
        reason: 'Phone on DNC list',
      });
      await this.leadRepo.update(lead.id, { status: LeadStatus.SUPPRESSED });
      return;
    }

    const callRecord = await this.callRecordRepo.save({
      leadId: lead.id,
      campaignId: campaign.id,
      dialedAt: new Date(),
      direction: CallDirection.OUTBOUND,
    });

    await this.callEventService.emit({
      callId: callRecord.id,
      campaignId: campaign.id,
      eventType: CallEventType.INITIATED,
      metadata: { phone: lead.phone, dialingMode: campaign.dialingMode },
    });

    const newAttemptCount = lead.callAttemptCount + 1;
    await this.leadRepo.update(lead.id, {
      callAttemptCount: () => 'call_attempt_count + 1',
      lastCalledAt: new Date(),
      ...(newAttemptCount >= campaign.maxAttemptsPerLead
        ? { status: LeadStatus.EXHAUSTED }
        : {}),
    });

    if (newAttemptCount >= campaign.maxAttemptsPerLead) {
      try {
        await this.callEventService.emit({
          callId: callRecord.id,
          campaignId: campaign.id,
          eventType: CallEventType.LEAD_EXHAUSTED,
          metadata: {
            leadId: lead.id,
            phone: lead.phone,
            callAttemptCount: newAttemptCount,
            maxAttemptsPerLead: campaign.maxAttemptsPerLead,
          },
        });
      } catch (err) {
        this.logger.error(`Failed to emit lead_exhausted for lead ${lead.id}: ${String(err)}`);
      }
    }

    try {
      if (this.ariClient.isConnected()) {
        await this.ariClient.dialChannel(
          lead.phone,
          campaign.callerId,
          callRecord.id,
        );
      } else {
        // ARI unavailable — dial directly via VAPI REST API
        this.logger.log(
          `ARI not connected, using VAPI direct dial for lead ${lead.id}`,
        );
        const vapiCallId = await this.vapiOutbound.dialFromCampaign(
          lead.phone,
          campaign,
        );
        await this.callRecordRepo.update(callRecord.id, {
          aiSessionId: vapiCallId,
        });
      }
    } catch (err) {
      this.logger.error(`Dial failed for lead ${lead.id}: ${String(err)}`);
      await this.callEventService.emit({
        callId: callRecord.id,
        campaignId: campaign.id,
        eventType: CallEventType.FAILED,
        metadata: { error: String(err) },
      });
    }
  }

  private async completeCampaign(campaignId: string): Promise<void> {
    await this.campaignRepo.update(campaignId, {
      status: CampaignStatus.COMPLETED,
      completedAt: new Date(),
    });
    this.activeEngines.delete(campaignId);
    this.dialRatio.stopTracking(campaignId);
  }
}
