import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CallRecord, AmdResult } from '../entities/call-record.entity';
import { CallEventService } from '../realtime/call-event.service';
import { CallEventType } from '../entities/call-event.entity';
import { AmiClientService, AmiEvent } from './ami-client.service';

type AmdRawResult = 'HUMAN' | 'MACHINE' | 'NOTSURE' | 'HANGUP';

@Injectable()
export class AmdHandlerService implements OnModuleInit {
  private readonly logger = new Logger(AmdHandlerService.name);

  constructor(
    private readonly amiClient: AmiClientService,
    private readonly callEventService: CallEventService,
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
  ) {}

  onModuleInit(): void {
    this.amiClient.on('agiaexecstart', (event: AmiEvent) => {
      void this.handleAgiEvent(event);
    });
  }

  private async handleAgiEvent(event: AmiEvent): Promise<void> {
    if (!event.variable?.includes('AMD_RESULT')) return;
    const channel = event.channel ?? '';
    const result = (event.value ?? 'NOTSURE').toUpperCase() as AmdRawResult;
    await this.handleAmdResult(channel, result);
  }

  async handleAmdResult(
    channel: string,
    result: AmdRawResult,
    callRecordId?: string,
  ): Promise<void> {
    this.logger.log(`AMD result for channel ${channel}: ${result}`);

    if (result === 'MACHINE' || result === 'NOTSURE') {
      // Constitution Principle III — hangup immediately; no VAPI audio sent
      await this.amiClient.hangup(channel);

      if (callRecordId) {
        await this.callEventService.emit({
          callId: callRecordId,
          campaignId: '',
          eventType: CallEventType.VOICEMAIL_HANGUP,
          metadata: { amdResult: result, channel },
        });
        await this.callRecordRepo.update(callRecordId, {
          dispositionCode: 'VOICEMAIL',
          amdResult: result === 'MACHINE' ? AmdResult.MACHINE : undefined,
          endedAt: new Date(),
        });
      }
    }
    // HUMAN result → caller proceeds to VAPI bridge (handled by dialing worker)
  }

  isHuman(result: AmdRawResult): boolean {
    return result === 'HUMAN';
  }
}
