import {
  Controller,
  Get,
  Post,
  Param,
  Body,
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
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { CallRecord, CallDirection } from '../entities/call-record.entity';
import { S3Service } from '../storage/s3.service';
import { VapiOutboundService } from '../ai-agent/vapi-outbound.service';
import { DncGateService } from '../compliance/dnc-gate.service';
import { ConferenceService } from '../telephony/conference.service';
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

@UseGuards(JwtAuthGuard)
@Controller('api/v1/calls')
export class CallsController {
  private readonly logger = new Logger(CallsController.name);

  constructor(
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
    private readonly s3: S3Service,
    private readonly vapiOutbound: VapiOutboundService,
    private readonly dncGate: DncGateService,
    private readonly conference: ConferenceService,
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

  @Get()
  async getCalls(): Promise<CallRecord[]> {
    return this.callRecordRepo.find({
      order: { dialedAt: 'DESC' },
      take: 100,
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
    // Preview dial creates a call record and queues the dial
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
