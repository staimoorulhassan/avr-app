import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CallRecord } from '../entities/call-record.entity';
import { CallEventService } from '../realtime/call-event.service';
import { CallEventType } from '../entities/call-event.entity';

export enum CallState {
  IDLE = 'idle',
  DIALING = 'dialing',
  RINGING = 'ringing',
  CONNECTED = 'connected',
  AI_HANDLING = 'ai-handling',
  HUMAN_HANDLING = 'human-handling',
  WRAP_UP = 'wrap-up',
  ENDED = 'ended',
}

const VALID_TRANSITIONS: Record<CallState, CallState[]> = {
  [CallState.IDLE]: [CallState.DIALING],
  [CallState.DIALING]: [CallState.RINGING, CallState.ENDED],
  [CallState.RINGING]: [CallState.CONNECTED, CallState.ENDED],
  [CallState.CONNECTED]: [CallState.AI_HANDLING, CallState.ENDED],
  [CallState.AI_HANDLING]: [CallState.HUMAN_HANDLING, CallState.ENDED],
  [CallState.HUMAN_HANDLING]: [CallState.WRAP_UP, CallState.ENDED],
  [CallState.WRAP_UP]: [CallState.ENDED],
  [CallState.ENDED]: [],
};

const STATE_EVENT_MAP: Partial<Record<CallState, CallEventType>> = {
  [CallState.DIALING]: CallEventType.INITIATED,
  [CallState.CONNECTED]: CallEventType.ANSWERED,
  [CallState.AI_HANDLING]: CallEventType.AI_SESSION_STARTED,
  [CallState.ENDED]: CallEventType.ENDED,
};

@Injectable()
export class CallStateService {
  private readonly logger = new Logger(CallStateService.name);

  constructor(
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
    private readonly callEventService: CallEventService,
  ) {}

  async transition(
    callRecordId: string,
    fromState: CallState,
    toState: CallState,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    const allowed = VALID_TRANSITIONS[fromState];
    if (!allowed.includes(toState)) {
      throw new Error(`Invalid state transition: ${fromState} → ${toState}`);
    }

    const record = await this.callRecordRepo.findOneOrFail({
      where: { id: callRecordId },
    });

    const updates: Partial<CallRecord> = {};
    if (toState === CallState.CONNECTED) updates.connectedAt = new Date();
    if (toState === CallState.ENDED) {
      updates.endedAt = new Date();
      if (record.connectedAt) {
        updates.durationSeconds = Math.floor(
          (Date.now() - record.connectedAt.getTime()) / 1000,
        );
      }
    }

    if (Object.keys(updates).length > 0) {
      await this.callRecordRepo.update(callRecordId, updates);
    }

    const eventType = STATE_EVENT_MAP[toState];
    if (eventType) {
      await this.callEventService.emit({
        callId: callRecordId,
        campaignId: record.campaignId,
        eventType,
        metadata,
      });
    }

    this.logger.debug(`Call ${callRecordId}: ${fromState} → ${toState}`);
  }

  async markVoicemail(callRecordId: string): Promise<void> {
    await this.callRecordRepo.update(callRecordId, {
      dispositionCode: 'VOICEMAIL',
      endedAt: new Date(),
    });
    const record = await this.callRecordRepo.findOne({ where: { id: callRecordId } });
    if (record) {
      await this.callEventService.emit({
        callId: callRecordId,
        campaignId: record.campaignId,
        eventType: CallEventType.VOICEMAIL_HANGUP,
        metadata: {},
      });
    }
  }

  async markIvr(callRecordId: string): Promise<void> {
    await this.callRecordRepo.update(callRecordId, {
      dispositionCode: 'IVR',
      endedAt: new Date(),
    });
    const record = await this.callRecordRepo.findOne({ where: { id: callRecordId } });
    if (record) {
      await this.callEventService.emit({
        callId: callRecordId,
        campaignId: record.campaignId,
        eventType: CallEventType.IVR_HANGUP,
        metadata: {},
      });
    }
  }

  async markTransferring(callRecordId: string): Promise<void> {
    const record = await this.callRecordRepo.findOne({ where: { id: callRecordId } });
    if (record) {
      await this.callEventService.emit({
        callId: callRecordId,
        campaignId: record.campaignId,
        eventType: CallEventType.TRANSFER_INITIATED,
        metadata: {},
      });
    }
  }

  async markEnded(
    callRecordId: string,
    disposition: string,
    durationSeconds: number,
  ): Promise<void> {
    await this.callRecordRepo.update(callRecordId, {
      dispositionCode: disposition,
      endedAt: new Date(),
      durationSeconds,
    });
    const record = await this.callRecordRepo.findOne({ where: { id: callRecordId } });
    if (record) {
      await this.callEventService.emit({
        callId: callRecordId,
        campaignId: record.campaignId,
        eventType: CallEventType.ENDED,
        metadata: { disposition, durationSeconds },
      });
    }
  }

  async markFailed(callRecordId: string, reason: string): Promise<void> {
    await this.callRecordRepo.update(callRecordId, {
      dispositionCode: 'FAILED',
      endedAt: new Date(),
    });
    const record = await this.callRecordRepo.findOne({ where: { id: callRecordId } });
    if (record) {
      await this.callEventService.emit({
        callId: callRecordId,
        campaignId: record.campaignId,
        eventType: CallEventType.FAILED,
        metadata: { reason },
      });
    }
  }

  getLiveCalls(): string[] {
    // Live call tracking is done via Socket.io / in-memory call board.
    // This returns IDs of calls that have not yet ended (no endedAt).
    // For full implementation, use the SocketServerService live call map.
    return [];
  }
}
