import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  Res,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  UseGuards,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Response } from 'express';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { CallRecord, CallDirection } from '../entities/call-record.entity';
import { CallEvent } from '../entities/call-event.entity';
import { S3Service } from '../storage/s3.service';
import { VapiOutboundService } from '../ai-agent/vapi-outbound.service';
import { DncGateService } from '../compliance/dnc-gate.service';
import { ConferenceService } from '../telephony/conference.service';
import { TransferService } from '../telephony/transfer.service';
import { CallbackService } from '../callbacks/callbacks.service';
import { CallbackSchedulerWorker } from '../workers/callback-scheduler.worker';

export interface TakeoverDto {
  agentSipUri: string;
}

export interface DispositionDto {
  dispositionCode: string;
  notes?: string;
  callbackAt?: string;
  requiresCallback?: boolean;
}

export interface ManualDialDto {
  phone: string;
  assistantId: string;
  phoneNumberId?: string;
}

export interface TransferDto {
  phoneNumber: string;
}

export interface TestCallDto {
  phoneNumber: string;
  campaignId: string;
}

export interface PaginatedCalls {
  data: CallRecord[];
  pagination: {
    total: number;
    page: number;
    perPage: number;
    totalPages: number;
  };
}

@UseGuards(JwtAuthGuard)
@Controller('api/v1/calls')
export class CallsController {
  private readonly logger = new Logger(CallsController.name);

  constructor(
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
    @InjectRepository(CallEvent, 'calling')
    private readonly callEventRepo: Repository<CallEvent>,
    private readonly s3: S3Service,
    private readonly vapiOutbound: VapiOutboundService,
    private readonly dncGate: DncGateService,
    private readonly conference: ConferenceService,
    private readonly transfer: TransferService,
    private readonly callbackService: CallbackService,
    private readonly callbackScheduler: CallbackSchedulerWorker,
  ) {}

  @Get('active')
  async getActiveCalls(): Promise<CallRecord[]> {
    return this.callRecordRepo
      .createQueryBuilder('cr')
      .where('cr.endedAt IS NULL')
      .orderBy('cr.dialedAt', 'ASC')
      .getMany();
  }

  /** T067 — CSV export. MUST be defined before /:id routes to avoid route conflicts */
  @Get('export')
  async exportCalls(
    @Res() res: Response,
    @Query('campaignId') campaignId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('disposition') disposition?: string,
    @Query('status') status?: string,
  ): Promise<void> {
    const qb = this.callRecordRepo
      .createQueryBuilder('cr')
      .orderBy('cr.dialedAt', 'DESC');

    if (campaignId) qb.andWhere('cr.campaignId = :campaignId', { campaignId });
    if (from) qb.andWhere('cr.dialedAt >= :from', { from: new Date(from) });
    if (to) qb.andWhere('cr.dialedAt <= :to', { to: new Date(to) });
    if (disposition) qb.andWhere('cr.dispositionCode = :disposition', { disposition });
    if (status) qb.andWhere("cr.direction = :status", { status });

    const records = await qb.getMany();

    const dateStr = new Date().toISOString().split('T')[0];
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="calls-export-${dateStr}.csv"`,
    );

    // Write CSV header
    res.write(
      'call_id,phone_number,campaign_id,started_at,ended_at,duration_seconds,disposition\n',
    );

    // Write rows
    for (const r of records) {
      const row = [
        r.id,
        '',              // phone is on Lead, not denormalised here — placeholder
        r.campaignId,
        r.dialedAt?.toISOString() ?? '',
        r.endedAt?.toISOString() ?? '',
        r.durationSeconds?.toString() ?? '',
        r.dispositionCode ?? '',
      ]
        .map((v) => `"${v.replace(/"/g, '""')}"`)
        .join(',');
      res.write(row + '\n');
    }

    res.end();
  }

  /** T060 — Test call */
  @Post('test')
  @HttpCode(HttpStatus.ACCEPTED)
  async testCall(
    @Body() dto: TestCallDto,
  ): Promise<{ callId: string; vapiCallId: string }> {
    if (!dto.phoneNumber?.trim()) {
      throw new BadRequestException('phoneNumber is required');
    }
    if (!dto.campaignId?.trim()) {
      throw new BadRequestException('campaignId is required');
    }

    const record = await this.callRecordRepo.save(
      this.callRecordRepo.create({
        leadId: '00000000-0000-0000-0000-000000000000', // test sentinel
        campaignId: dto.campaignId.trim(),
        dialedAt: new Date(),
        direction: CallDirection.OUTBOUND,
        dispositionCode: 'test',
      }),
    );

    // Best-effort dial — vapiOutbound requires assistantId which is on campaign.
    // For a test call we use VAPI_ASSISTANT_ID from env if no campaign is resolved.
    let vapiCallId = 'test-not-dialed';
    try {
      vapiCallId = await this.vapiOutbound.dial({
        phone: dto.phoneNumber.trim(),
        assistantId: process.env.VAPI_ASSISTANT_ID ?? '',
      });
      await this.callRecordRepo.update(record.id, { aiSessionId: vapiCallId });
    } catch (err) {
      this.logger.warn(`Test call VAPI dial failed (non-fatal): ${String(err)}`);
    }

    return { callId: record.id, vapiCallId };
  }

  /** T011 updated — paginated GET with filters */
  @Get()
  async getCalls(
    @Query('page') pageStr?: string,
    @Query('perPage') perPageStr?: string,
    @Query('campaignId') campaignId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('disposition') disposition?: string,
    @Query('status') status?: string,
  ): Promise<PaginatedCalls> {
    const page = Math.max(1, parseInt(pageStr ?? '1', 10) || 1);
    const perPage = Math.min(200, Math.max(1, parseInt(perPageStr ?? '25', 10) || 25));

    const qb = this.callRecordRepo
      .createQueryBuilder('cr')
      .orderBy('cr.dialedAt', 'DESC');

    if (campaignId) qb.andWhere('cr.campaignId = :campaignId', { campaignId });
    if (from) qb.andWhere('cr.dialedAt >= :from', { from: new Date(from) });
    if (to) qb.andWhere('cr.dialedAt <= :to', { to: new Date(to) });
    if (disposition) qb.andWhere('cr.dispositionCode = :disposition', { disposition });
    if (status) qb.andWhere('cr.direction = :status', { status });

    const total = await qb.getCount();
    const data = await qb
      .skip((page - 1) * perPage)
      .take(perPage)
      .getMany();

    return {
      data,
      pagination: {
        total,
        page,
        perPage,
        totalPages: Math.ceil(total / perPage),
      },
    };
  }

  @Get(':id/transcript')
  async getTranscript(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<unknown[]> {
    // No Transcript entity currently exists in the calling module.
    // Return an empty array as a stable placeholder until T-transcript is implemented.
    const record = await this.callRecordRepo.findOne({ where: { id } });
    if (!record) throw new NotFoundException(`Call ${id} not found`);
    return [];
  }

  @Get(':id/events')
  async getCallEvents(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CallEvent[]> {
    const record = await this.callRecordRepo.findOne({ where: { id } });
    if (!record) throw new NotFoundException(`Call ${id} not found`);

    return this.callEventRepo.find({
      where: { callId: id },
      order: { timestamp: 'ASC' },
    });
  }

  @Get(':id')
  async getCall(@Param('id', ParseUUIDPipe) id: string): Promise<CallRecord> {
    const record = await this.callRecordRepo.findOne({ where: { id } });
    if (!record) throw new NotFoundException(`Call ${id} not found`);
    return record;
  }

  @Post(':id/disposition')
  @HttpCode(HttpStatus.OK)
  async setDisposition(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DispositionDto,
  ): Promise<{ success: boolean }> {
    const record = await this.callRecordRepo.findOne({ where: { id } });
    if (!record) throw new NotFoundException(`Call ${id} not found`);
    if (!record.endedAt) {
      throw new NotFoundException(
        'Call must be in wrap-up state to set disposition',
      );
    }
    await this.callRecordRepo.update(id, {
      dispositionCode: dto.dispositionCode,
      notes: dto.notes ?? null,
    });

    // T065: schedule callback for ANS_CALLBACK disposition
    if (dto.requiresCallback && dto.callbackAt && dto.dispositionCode === 'ANS_CALLBACK') {
      try {
        const scheduledFor = new Date(dto.callbackAt);
        const callback = await this.callbackService.scheduleCallback(
          record.leadId,
          record.campaignId,
          scheduledFor,
          id,
        );
        await this.callbackScheduler.enqueue({
          callbackId: callback.id,
          leadId: record.leadId,
          campaignId: record.campaignId,
          scheduledFor: scheduledFor.toISOString(),
        });
      } catch (err) {
        this.logger.error(`Failed to schedule callback for call ${id}: ${String(err)}`);
      }
    }

    return { success: true };
  }

  @Get(':id/recording')
  async getRecordingUrl(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ url: string; expiresIn: number }> {
    const record = await this.callRecordRepo.findOne({ where: { id } });
    if (!record?.recordingRef) {
      throw new NotFoundException('Recording not available');
    }
    const url = await this.s3.getPresignedUrl(record.recordingRef, 900);
    return { url, expiresIn: 900 };
  }

  @Post(':id/transfer')
  @HttpCode(HttpStatus.OK)
  async initiateTransfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransferDto,
  ): Promise<{ success: boolean; message?: string }> {
    if (!dto.phoneNumber?.trim()) {
      throw new BadRequestException('phoneNumber is required');
    }
    return this.transfer.initiateTransfer(id, dto.phoneNumber.trim());
  }

  @Post(':id/takeover')
  @HttpCode(HttpStatus.OK)
  async takeover(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TakeoverDto,
  ) {
    if (!dto.agentSipUri?.trim()) {
      throw new BadRequestException('agentSipUri is required');
    }
    const record = await this.callRecordRepo.findOne({ where: { id } });
    if (!record) throw new NotFoundException(`Call ${id} not found`);
    return this.conference.barge(id, record.agentId ?? 'unknown', dto.agentSipUri.trim());
  }

  @Post('preview-dial')
  @HttpCode(HttpStatus.ACCEPTED)
  async previewDial(
    @Body('leadId') leadId: string,
    @Body('campaignId') campaignId: string,
    @Body('agentId') agentId: string,
  ): Promise<{ callRecordId: string; status: 'queued' }> {
    const record = await this.callRecordRepo.save(
      this.callRecordRepo.create({
        leadId,
        campaignId,
        agentId,
        dialedAt: new Date(),
        direction: CallDirection.OUTBOUND,
      }),
    );
    return { callRecordId: record.id, status: 'queued' };
  }

  @Post('manual-dial')
  @HttpCode(HttpStatus.ACCEPTED)
  async manualDial(
    @Body() dto: ManualDialDto,
  ): Promise<{ vapiCallId: string; status: 'initiated' }> {
    if (!dto.phone?.trim()) throw new BadRequestException('phone is required');
    if (!dto.assistantId?.trim())
      throw new BadRequestException('assistantId is required');

    let isDnc = false;
    try {
      isDnc = await this.dncGate.isDnc(dto.phone.trim());
    } catch {
      this.logger.warn('DNC check skipped — Redis not reachable');
    }
    if (isDnc) throw new BadRequestException('Phone number is on the DNC list');

    const vapiCallId = await this.vapiOutbound.dial({
      phone: dto.phone.trim(),
      assistantId: dto.assistantId.trim(),
      phoneNumberId: dto.phoneNumberId,
    });

    return { vapiCallId, status: 'initiated' };
  }
}
