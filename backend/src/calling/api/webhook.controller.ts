import { timingSafeEqual } from 'node:crypto';
import {
  Controller,
  Post,
  Headers,
  Body,
  Logger,
  UnauthorizedException,
  BadGatewayException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { Repository } from 'typeorm';
import { CallRecord } from '../entities/call-record.entity';
import { Lead } from '../entities/lead.entity';
import { CallEventService } from '../realtime/call-event.service';
import { CallEventType } from '../entities/call-event.entity';
import { SocketServerService } from '../realtime/socket-server.service';
import { VapiConnectorService } from '../ai-agent/vapi-connector.service';
import { TransferService } from '../telephony/transfer.service';
import { OptOutProcessorService } from '../compliance/opt-out-processor.service';

// Verbal signals that indicate a lead is requesting opt-out (Constitution III / T085)
const OPT_OUT_PATTERNS = [
  /\b(remove|take off|opt.?out|stop calling|do not call|unsubscribe)\b/i,
  /\bdon'?t\s+(call|contact)\s+(me|us)\b/i,
  /\bnot\s+interested\b/i,
];

interface VapiCall {
  id: string;
  status?: string;
  endedReason?: string;
  artifact?: {
    recordingUrl?: string;
    transcript?: string;
    duration?: number;
  };
  analysis?: {
    summary?: string;
    successEvaluation?: string;
  };
}

interface VapiWebhookMessage {
  type: string;
  call?: VapiCall;
  transcript?: string;
  transcriptType?: 'partial' | 'final';
  role?: 'assistant' | 'user';
  toolCallList?: Array<{
    id: string;
    function: { name: string; arguments: string };
  }>;
  status?: string;
}

interface VapiWebhookPayload {
  message: VapiWebhookMessage;
}

// Shape VAPI's tool-calls webhook expects back: one result per toolCallId,
// fed directly into the assistant's conversation.
interface ToolCallsResponse {
  results: Array<{ toolCallId: string; result: unknown }>;
}

const IVR_SEEN_TTL_SECONDS = 1800; // 30 min — sufficient for any active call

@Controller('calling/webhooks')
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);
  private readonly redis: Redis;

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
    @InjectRepository(Lead, 'calling')
    private readonly leadRepo: Repository<Lead>,
    private readonly callEventService: CallEventService,
    private readonly socketServer: SocketServerService,
    private readonly vapiConnector: VapiConnectorService,
    private readonly transferService: TransferService,
    private readonly optOutProcessor: OptOutProcessorService,
  ) {
    this.redis = new Redis(
      config.get<string>('REDIS_URL') ?? 'redis://localhost:6379',
      { lazyConnect: true, maxRetriesPerRequest: 1 },
    );
  }

  @Post('vapi')
  async handleVapiWebhook(
    @Headers('x-vapi-secret') secret: string,
    @Body() payload: VapiWebhookPayload,
  ): Promise<{ received: boolean } | ToolCallsResponse> {
    this.validateSecret(secret);

    const message = payload?.message;
    if (!message?.type) {
      return { received: true };
    }

    const vapiCallId = message.call?.id;
    if (!vapiCallId) {
      this.logger.warn(`Webhook ${message.type} missing call.id — skipping`);
      return { received: true };
    }

    const record = await this.callRecordRepo.findOne({
      where: { aiSessionId: vapiCallId },
    });

    if (!record) {
      this.logger.warn(
        `No CallRecord found for VAPI call id=${vapiCallId} (type=${message.type})`,
      );
      return { received: true };
    }

    // tool-calls: let genuine tool failures (e.g. a failed ViciDial transfer)
    // propagate as a non-2xx response — VAPI's "request-failed" server message
    // only fires on HTTP failure, never on 2xx body content.
    if (message.type === 'tool-calls') {
      return this.handleToolCalls(record, message);
    }

    try {
      switch (message.type) {
        case 'end-of-call-report':
          await this.handleEndOfCall(record, message.call!);
          break;
        case 'transcript':
          await this.handleTranscript(record, message);
          break;
        case 'status-update':
          await this.handleStatusUpdate(record, message);
          break;
        default:
          this.logger.debug(`Unhandled VAPI event type: ${message.type}`);
      }
    } catch (err) {
      this.logger.error(
        `Webhook handler error for ${message.type} call=${record.id}: ${String(err)}`,
      );
    }

    return { received: true };
  }

  private validateSecret(secret: string): void {
    const expected = this.config.get<string>('VAPI_WEBHOOK_SECRET');
    if (!expected) return; // secret not configured — skip validation (dev mode)
    const expectedBuf = Buffer.from(expected, 'utf8');
    const secretBuf = Buffer.from(secret ?? '', 'utf8');
    const valid =
      expectedBuf.byteLength === secretBuf.byteLength &&
      timingSafeEqual(expectedBuf, secretBuf);
    if (!valid) {
      this.logger.warn('Webhook rejected: invalid x-vapi-secret');
      throw new UnauthorizedException('Invalid webhook secret');
    }
  }

  private async handleEndOfCall(
    record: CallRecord,
    call: VapiCall,
  ): Promise<void> {
    // Idempotency: re-fetch to guard against duplicate end-of-call-report deliveries
    const fresh = await this.callRecordRepo.findOne({ where: { id: record.id } });
    if (!fresh || fresh.endedAt !== null) {
      this.logger.warn(`Duplicate end-of-call-report ignored for call ${record.id}`);
      return;
    }

    const endedAt = new Date();
    const durationSeconds = call.artifact?.duration ?? null;
    const recordingRef = call.artifact?.recordingUrl ?? null;

    await this.callRecordRepo.update(record.id, {
      endedAt,
      ...(durationSeconds !== null ? { durationSeconds } : {}),
      ...(recordingRef ? { recordingRef } : {}),
    });

    await this.callEventService.emit({
      callId: record.id,
      campaignId: record.campaignId,
      eventType: CallEventType.ENDED,
      metadata: {
        endedReason: call.endedReason,
        durationSeconds,
        summary: call.analysis?.summary,
      },
    });

    // Check full transcript for verbal opt-out (T085)
    const fullTranscript = call.artifact?.transcript ?? '';
    if (fullTranscript && this.detectVerbalOptOut(fullTranscript)) {
      await this.processVerbalOptOut(record, fullTranscript);
    }

    // Emit Socket.io live board update — shape matches contracts/websocket.md call.ended
    this.socketServer.emitToCallsNamespace('call.ended', {
      type: 'call.ended',
      call_id: record.id,
      disposition: call.endedReason ?? null,
      duration_seconds: durationSeconds,
      ended_at: endedAt.toISOString(),
    });

    await this.redis.del(`ivr:seen:${record.id}`).catch(() => null);
    this.logger.log(`Call ended: id=${record.id} reason=${call.endedReason}`);
  }

  private async handleTranscript(
    record: CallRecord,
    message: VapiWebhookMessage,
  ): Promise<void> {
    if (message.transcriptType !== 'final') return;

    const text = message.transcript ?? '';
    const role = message.role ?? 'user';
    // SETNX returns 1 if key was new (first transcript), 0 if already set
    const ivrKey = `ivr:seen:${record.id}`;
    const isFirst = (await this.redis.setnx(ivrKey, '1').catch(() => 0)) === 1;
    if (isFirst) {
      await this.redis.expire(ivrKey, IVR_SEEN_TTL_SECONDS).catch(() => null);
      // IVR detection on first turn (Constitution III)
      const ivrHungUp = await this.vapiConnector.handleTranscript(
        record.id,
        record.campaignId,
        record.aiSessionId ?? '',
        text,
        true,
      );
      if (ivrHungUp) return;
    }

    // Check user turns for verbal opt-out mid-call (T085)
    if (role === 'user' && this.detectVerbalOptOut(text)) {
      await this.processVerbalOptOut(record, text);
    }

    // Emit live transcript to webapp
    this.socketServer.emitToCampaignRoom(record.campaignId, 'call.transcript', {
      callId: record.id,
      role,
      text,
      timestamp: new Date().toISOString(),
    });
  }

  private async handleToolCalls(
    record: CallRecord,
    message: VapiWebhookMessage,
  ): Promise<ToolCallsResponse> {
    const tools = message.toolCallList ?? [];

    const results = await Promise.all(
      tools.map(async (tc) => {
        const name = tc.function.name;
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(tc.function.arguments) as Record<string, unknown>;
        } catch {
          // args stays empty
        }

        if (name === 'transferCall') {
          // The assistant's transferCall tool intentionally omits phoneNumber
          // (verifier is server-fixed, never model-supplied) — args={} is the
          // normal case, not an error. Fall back to the configured verifier
          // number instead of rejecting the call.
          const phone =
            (args.phoneNumber as string) ||
            (args.phone_number as string) ||
            this.config.get<string>('TRANSFER_VERIFIER_NUMBER') ||
            '';
          if (!phone) {
            this.logger.warn(`transferCall tool: no phoneNumber in args and no TRANSFER_VERIFIER_NUMBER configured for call ${record.id}`);
            throw new BadRequestException('No verifier number available for transferCall');
          }
          // record.id (resolved above from VAPI call.id → CallRecord) — not a
          // tool-supplied arg — is the source of truth for which call this is.
          const result = await this.transferService.initiateTransfer(record.id, phone);
          this.logger.log(
            `transferCall tool: call=${record.id} phone=${phone} success=${result.success}`,
          );
          if (!result.success) {
            // Non-2xx is the only signal VAPI's "request-failed" server message
            // reacts to — a 200 body saying "failed" is treated as success.
            throw new BadGatewayException(result.message ?? 'ViciDial transfer failed');
          }
          return {
            toolCallId: tc.id,
            result: { success: true, message: 'TRANSFER_INITIATED' },
          };
        }

        this.logger.warn(`Unknown VAPI tool call: ${name} for call ${record.id}`);
        return { toolCallId: tc.id, result: { success: true, message: 'IGNORED' } };
      }),
    );

    return { results };
  }

  private async handleStatusUpdate(
    record: CallRecord,
    message: VapiWebhookMessage,
  ): Promise<void> {
    const status = message.status ?? 'unknown';
    this.logger.log(`Status update for call ${record.id}: ${status}`);

    if (status === 'ended' && !record.endedAt) {
      await this.callRecordRepo.update(record.id, { endedAt: new Date() });
    }

    // Shape matches contracts/websocket.md call.status definition
    this.socketServer.emitToCampaignRoom(record.campaignId, 'call.status', {
      type: 'call.status',
      call_id: record.id,
      status,
      updated_at: new Date().toISOString(),
    });
  }

  private detectVerbalOptOut(text: string): boolean {
    return OPT_OUT_PATTERNS.some((p) => p.test(text));
  }

  private async processVerbalOptOut(
    record: CallRecord,
    transcript: string,
  ): Promise<void> {
    const lead = record.leadId
      ? await this.leadRepo.findOne({ where: { id: record.leadId } })
      : null;

    if (!lead?.phone) {
      this.logger.warn(
        `Verbal opt-out detected for call ${record.id} but lead has no phone — skipping DNC`,
      );
      return;
    }

    await this.optOutProcessor.process({
      phone: lead.phone,
      leadId: record.leadId,
      callRecordId: record.id,
      campaignId: record.campaignId,
      source: 'verbal',
    });

    this.logger.log(
      `Verbal opt-out processed for call ${record.id} lead=${record.leadId} snippet="${transcript.substring(0, 80)}"`,
    );
  }
}
