import {
  Body,
  Controller,
  Get,
  Headers,
  Logger,
  NotFoundException,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { Queue } from 'bullmq';
import { WebhookEventDto } from './dto/webhook-event.dto';
import { WebhooksService } from './webhooks.service';
import { PaginatedResult, PaginationQuery } from '../common/pagination';

// Configurable opt-out keyword regex (T084 — Constitution FR-12)
const OPT_OUT_REGEX =
  /\b(remove me|take me off|do not call|don't call|stop calling|opt out|unsubscribe|remove from your list|take me off your list)\b/i;

@Controller('webhooks')
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);
  private static readonly DEFAULT_FORWARD_TIMEOUT_MS = 2000;

  constructor(private readonly webhooksService: WebhooksService) {}

  @Post()
  async handleWebhook(
    @Body() event: WebhookEventDto,
    @Headers('x-avr-webhook-secret') secret: string,
    @Headers('x-avr-agent-id') agentId: string | undefined,
  ) {
    this.webhooksService.verifySecret(secret);
    await this.forwardWebhook(event, agentId);
    await this.webhooksService.handleEvent(event, agentId);
    return { status: 'ok' };
  }

  @Get('calls')
  async listCalls(
    @Query()
    query: PaginationQuery & {
      agentId?: string;
      range?: string;
      uuid?: string;
      startedFrom?: string;
      startedTo?: string;
      sortField?: 'startedAt' | 'endedAt';
      sortDirection?: 'asc' | 'desc';
    },
  ): Promise<
    PaginatedResult<{
      id: string;
      uuid: string;
      agentId?: string | null;
      startedAt?: Date | null;
      endedAt?: Date | null;
    }>
  > {
    const {
      agentId,
      range,
      uuid,
      startedFrom,
      startedTo,
      sortField,
      sortDirection,
    } = query;
    const since = this.resolveRange(range);
    const result = await this.webhooksService.listCalls(
      {
        agentId,
        since,
        uuid,
        startedFrom,
        startedTo,
        sortField,
        sortDirection,
      },
      query,
    );
    return {
      ...result,
      data: result.data.map((call) => ({
        id: call.id,
        uuid: call.uuid,
        agentId: call.agentId,
        startedAt: call.startedAt,
        endedAt: call.endedAt,
      })),
    };
  }

  @Get('summary')
  async summary(
    @Query('agentId') agentId?: string,
    @Query('range') range?: string,
  ) {
    const since = this.resolveRange(range);
    return this.webhooksService.getSummary(agentId, since);
  }

  @Get('calls/:id')
  async getCall(@Param('id') id: string) {
    const call = await this.webhooksService.getCallWithEvents(id);
    if (!call) {
      throw new NotFoundException('Call not found');
    }
    return {
      id: call.id,
      uuid: call.uuid,
      agentId: call.agentId,
      startedAt: call.startedAt,
      endedAt: call.endedAt,
      events: call.events
        ?.map((event) => ({
          id: event.id,
          type: event.type,
          timestamp: event.timestamp,
          payload: event.payload,
        }))
        ?.sort(
          (a, b) =>
            new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
        ),
    };
  }

  private resolveRange(range?: string): Date | undefined {
    const months = Number.parseInt(range ?? '', 10);
    const allowed = [1, 3, 6, 12];
    if (!allowed.includes(months)) {
      return undefined;
    }
    const date = new Date();
    date.setMonth(date.getMonth() - months);
    return date;
  }

  private async forwardWebhook(
    event: WebhookEventDto,
    agentId?: string,
  ): Promise<void> {
    const forwardUrl = process.env.WEBHOOK_FORWARD_URL;
    if (!forwardUrl) {
      return;
    }
    const secret = process.env.WEBHOOK_SECRET;
    if (!secret) {
      this.logger.warn('WEBHOOK_SECRET not set; skipping webhook forwarding');
      return;
    }
    const timeoutMs = this.resolveForwardTimeoutMs();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(forwardUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-avr-webhook-secret': secret,
          ...(agentId ? { 'x-avr-agent-id': agentId } : {}),
        },
        body: JSON.stringify(event),
        signal: controller.signal,
      });
      if (!response.ok) {
        this.logger.warn(
          `Webhook forward failed status=${response.status} uuid=${event.uuid} agentId=${agentId ?? 'n/a'} forwardUrl=${forwardUrl}`,
        );
      }
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        this.logger.warn(
          `Webhook forward timed out after ${timeoutMs}ms uuid=${event.uuid} agentId=${agentId ?? 'n/a'} forwardUrl=${forwardUrl}; continuing local processing`,
        );
        return;
      }
      this.logger.error(
        `Failed to forward webhook uuid=${event.uuid} agentId=${agentId ?? 'n/a'} forwardUrl=${forwardUrl}`,
        error as Error,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  @Post('vapi')
  async handleVapiWebhook(
    @Body() body: Record<string, unknown>,
    @Headers('x-vapi-secret') vapiSecret: string | undefined,
  ): Promise<{ received: boolean }> {
    const expected = process.env.WEBHOOK_SECRET;
    if (!expected) {
      this.logger.warn('WEBHOOK_SECRET not set; VAPI webhook rejected');
      throw new UnauthorizedException('Webhook secret not configured');
    }
    if (!vapiSecret) {
      throw new UnauthorizedException('Missing x-vapi-secret header');
    }
    try {
      const expectedBuf = Buffer.from(expected, 'utf-8');
      const receivedBuf = Buffer.from(vapiSecret, 'utf-8');
      const match =
        expectedBuf.length === receivedBuf.length &&
        crypto.timingSafeEqual(expectedBuf, receivedBuf);
      if (!match) throw new UnauthorizedException('Invalid x-vapi-secret');
    } catch {
      throw new UnauthorizedException('Invalid x-vapi-secret');
    }

    const eventType = String(body['type'] ?? '');
    this.logger.log(`VAPI webhook received: type=${eventType}`);

    // T084: detect verbal opt-out from transcript messages
    if (eventType === 'transcript') {
      const transcript = (body['transcript'] as Record<string, unknown> | undefined);
      const text = String(transcript?.['transcript'] ?? transcript?.['text'] ?? '');
      const role = String(transcript?.['role'] ?? '');

      if (role === 'user' && text && OPT_OUT_REGEX.test(text)) {
        const call = body['call'] as Record<string, unknown> | undefined;
        const metadata = call?.['metadata'] as Record<string, unknown> | undefined;
        const leadId = String(metadata?.['leadId'] ?? '');
        const campaignId = String(metadata?.['campaignId'] ?? '');
        const callRecordId = String(call?.['id'] ?? '');
        const phone = String(metadata?.['phone'] ?? '');

        this.logger.log(
          `Verbal opt-out detected in transcript: leadId=${leadId} text="${text.substring(0, 80)}"`,
        );

        try {
          const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
          const url = new URL(redisUrl);
          const queue = new Queue('opt-out', {
            connection: {
              host: url.hostname,
              port: parseInt(url.port || '6379', 10),
            },
          });
          await queue.add(
            'verbal-opt-out',
            { phone, leadId, callRecordId, campaignId, source: 'verbal' },
            { priority: 1 },
          );
          await queue.close();
        } catch (err) {
          this.logger.error(`Failed to enqueue verbal opt-out: ${String(err)}`);
        }
      }
    }

    return { received: true };
  }

  private resolveForwardTimeoutMs(): number {
    const configured = Number.parseInt(
      process.env.WEBHOOK_FORWARD_TIMEOUT_MS ?? '',
      10,
    );
    if (!Number.isFinite(configured) || configured <= 0) {
      return WebhooksController.DEFAULT_FORWARD_TIMEOUT_MS;
    }
    return configured;
  }
}
