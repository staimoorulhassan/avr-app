import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CallEventType } from '../entities/call-event.entity';
import { SocketServerService } from './socket-server.service';

export interface CallEventPayload {
  callId: string;
  campaignId: string;
  eventType: CallEventType;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class CallEventService {
  private readonly logger = new Logger(CallEventService.name);

  constructor(
    @InjectDataSource('calling') private readonly dataSource: DataSource,
    private readonly socketServer: SocketServerService,
  ) {}

  async emit(payload: CallEventPayload): Promise<void> {
    const timestamp = new Date();

    // Persist to DB (Constitution Principle IV — structured observability)
    await this.dataSource
      .createQueryBuilder()
      .insert()
      .into('call_events')
      .values({
        call_id: payload.callId,
        campaign_id: payload.campaignId,
        event_type: payload.eventType,
        timestamp,
        metadata: payload.metadata ?? null,
      })
      .execute();

    // Dual-write: emit to Socket.io /calls namespace
    const event = {
      callId: payload.callId,
      campaignId: payload.campaignId,
      eventType: payload.eventType,
      timestamp: timestamp.toISOString(),
      metadata: payload.metadata ?? null,
    };
    this.socketServer.emitToCallsNamespace('call.event', event);
    this.socketServer.emitToCampaignRoom(
      payload.campaignId,
      'call.event',
      event,
    );

    this.logger.log(
      `CallEvent persisted+emitted: ${payload.eventType} for call=${payload.callId}`,
    );
  }
}
