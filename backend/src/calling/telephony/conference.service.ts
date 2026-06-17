import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CallRecord } from '../entities/call-record.entity';
import { AriClientService } from './ari-client.service';
import { CallEventService } from '../realtime/call-event.service';
import { CallEventType } from '../entities/call-event.entity';

export interface TakeoverResult {
  conferenceId: string;
  agentChannelId: string;
  sipUri: string;
}

@Injectable()
export class ConferenceService {
  private readonly logger = new Logger(ConferenceService.name);

  constructor(
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
    private readonly ariClient: AriClientService,
    private readonly callEventService: CallEventService,
  ) {}

  async barge(callRecordId: string, agentId: string, agentSipUri: string): Promise<TakeoverResult> {
    const record = await this.callRecordRepo.findOne({ where: { id: callRecordId } });
    if (!record) throw new NotFoundException(`Call ${callRecordId} not found`);

    await this.callEventService.emit({
      callId: callRecordId,
      campaignId: record.campaignId,
      eventType: CallEventType.TRANSFER_INITIATED,
      metadata: { agentId, agentSipUri },
    });

    const leadChannelId = record.aiSessionId ?? callRecordId;
    const { conferenceId, agentChannelId } = await this.ariClient.createConference(
      leadChannelId,
      agentSipUri,
    );

    await this.callRecordRepo.update(callRecordId, {
      takenOverBy: agentId,
      takenOverAt: new Date(),
    });

    await this.callEventService.emit({
      callId: callRecordId,
      campaignId: record.campaignId,
      eventType: CallEventType.TAKEOVER_CONFIRMED,
      metadata: { agentId, conferenceId, agentSipUri },
    });

    this.logger.log(`Call ${callRecordId} taken over by agent ${agentId} via conference ${conferenceId}`);
    return { conferenceId, agentChannelId, sipUri: agentSipUri };
  }

  async removeAiLeg(conferenceId: string, aiChannelId: string): Promise<void> {
    try {
      await this.ariClient.removeFromBridge(conferenceId, aiChannelId);
    } catch (err) {
      this.logger.warn(`Could not remove AI leg from bridge ${conferenceId}: ${String(err)}`);
    }
  }
}
