import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { CallRecord } from '../entities/call-record.entity';
import { CallEventService } from '../realtime/call-event.service';
import { CallEventType } from '../entities/call-event.entity';
import { AriClientService } from '../telephony/ari-client.service';
import { AmiClientService } from '../telephony/ami-client.service';
import { VapiConfig } from '../entities/campaign.entity';

// IVR patterns — minimum list from plan.md v2 AD-3 (Constitution III)
const IVR_PATTERNS = [
  /press \d+/i,
  /para español/i,
  /if you know your party/i,
  /please hold/i,
  /your call is important/i,
  /all (our )?agents are/i,
  /dial \d+ (for|to)/i,
  /enter your/i,
  /leave a message/i,
];

const AI_FIRST_BYTE_TIMEOUT_MS = 1500; // Constitution NFR-02

@Injectable()
export class VapiConnectorService {
  private readonly logger = new Logger(VapiConnectorService.name);

  constructor(
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
    private readonly callEventService: CallEventService,
    private readonly ariClient: AriClientService,
    private readonly amiClient: AmiClientService,
    private readonly config: ConfigService,
  ) {}

  async createCall(dto: {
    phoneNumber: string;
    assistantId?: string;
    campaignId: string;
    callRecordId: string;
  }): Promise<string> {
    const apiKey = this.config.get<string>('VAPI_API_KEY');
    if (!apiKey) throw new Error('VAPI_API_KEY is not configured');

    const assistantId =
      dto.assistantId ?? this.config.get<string>('VAPI_ASSISTANT_ID');
    const resp = await fetch('https://api.vapi.ai/call/phone', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        assistantId,
        customer: { number: dto.phoneNumber },
        metadata: {
          campaign_id: dto.campaignId,
          call_record_id: dto.callRecordId,
        },
      }),
    });

    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`VAPI createCall failed ${resp.status}: ${text}`);
    }

    const data = (await resp.json()) as { id: string };
    this.logger.log(`VAPI outbound call created: ${data.id}`);
    return data.id;
  }

  async endCall(vapiCallId: string): Promise<void> {
    const apiKey = this.config.get<string>('VAPI_API_KEY');
    if (!apiKey) throw new Error('VAPI_API_KEY is not configured');

    const resp = await fetch(`https://api.vapi.ai/call/${vapiCallId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${apiKey}` },
    });

    if (!resp.ok && resp.status !== 404) {
      const text = await resp.text();
      throw new Error(`VAPI endCall failed ${resp.status}: ${text}`);
    }

    this.logger.log(`VAPI call ${vapiCallId} ended`);
  }

  async startSession(
    callRecordId: string,
    channelId: string,
    vapiConfig: VapiConfig,
    campaignId: string,
  ): Promise<number> {
    const sessionStartMs = Date.now();

    try {
      const bridgeId = await this.ariClient.bridgeToVapi(
        channelId,
        vapiConfig.sipTrunkUri,
      );

      await this.callEventService.emit({
        callId: callRecordId,
        campaignId,
        eventType: CallEventType.AI_SESSION_STARTED,
        metadata: { bridgeId, sipTrunkUri: vapiConfig.sipTrunkUri },
      });

      await this.callRecordRepo.update(callRecordId, {
        aiSessionId: bridgeId,
      });

      this.logger.log(
        `VAPI session started for call ${callRecordId} via bridge ${bridgeId}`,
      );
    } catch (err) {
      await this.callEventService.emit({
        callId: callRecordId,
        campaignId,
        eventType: CallEventType.FAILED,
        metadata: { error: String(err) },
      });
      throw err;
    }

    return sessionStartMs;
  }

  async onFirstAudioByte(
    callRecordId: string,
    campaignId: string,
    sessionStartMs: number,
  ): Promise<number> {
    const firstByteMs = Date.now() - sessionStartMs;
    try {
      await this.callRecordRepo.update(callRecordId, { aiFirstByteMs: firstByteMs });
      this.logger.log(
        { call_id: callRecordId, aiFirstByteMs: firstByteMs },
        `AI first-byte latency measured`,
      );
      if (firstByteMs > AI_FIRST_BYTE_TIMEOUT_MS) {
        this.logger.warn(
          { call_id: callRecordId, aiFirstByteMs: firstByteMs },
          `AI latency ${firstByteMs}ms exceeds NFR-02 threshold`,
        );
        await this.callEventService.emit({
          callId: callRecordId,
          campaignId,
          eventType: CallEventType.AI_TIMEOUT,
          metadata: { aiFirstByteMs: firstByteMs, thresholdMs: AI_FIRST_BYTE_TIMEOUT_MS },
        });
      }
    } catch (err) {
      this.logger.error(
        { call_id: callRecordId },
        `Failed to record AI latency: ${String(err)}`,
      );
    }
    return firstByteMs;
  }

  async handleTranscript(
    callRecordId: string,
    campaignId: string,
    channelId: string,
    transcript: string,
    isFirstTranscript: boolean,
  ): Promise<boolean> {
    if (!isFirstTranscript) return false;

    // IVR keyword classifier (Constitution Principle III)
    const isIvr = IVR_PATTERNS.some((pattern) => pattern.test(transcript));
    if (isIvr) {
      this.logger.log(
        `IVR detected for call ${callRecordId}: "${transcript.substring(0, 50)}"`,
      );
      await this.amiClient.hangup(channelId);
      await this.callEventService.emit({
        callId: callRecordId,
        campaignId,
        eventType: CallEventType.IVR_HANGUP,
        metadata: { transcript: transcript.substring(0, 200) },
      });
      await this.callRecordRepo.update(callRecordId, {
        dispositionCode: 'SYS_ERROR',
      });
      return true; // indicates IVR hangup occurred
    }
    return false;
  }

  recordFirstByteLatency(sessionStartMs: number): number {
    return Date.now() - sessionStartMs;
  }

  async updateAiLatency(
    callRecordId: string,
    firstByteMs: number,
  ): Promise<void> {
    await this.callRecordRepo.update(callRecordId, {
      aiFirstByteMs: firstByteMs,
    });
    if (firstByteMs > AI_FIRST_BYTE_TIMEOUT_MS) {
      this.logger.warn(
        `AI latency ${firstByteMs}ms exceeds NFR-02 threshold of ${AI_FIRST_BYTE_TIMEOUT_MS}ms for call ${callRecordId}`,
      );
    }
  }

  async endSession(callRecordId: string, campaignId: string): Promise<void> {
    await this.callEventService.emit({
      callId: callRecordId,
      campaignId,
      eventType: CallEventType.AI_SESSION_ENDED,
    });
  }
}
