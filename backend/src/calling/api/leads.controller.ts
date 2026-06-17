import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  UploadedFile,
  UseInterceptors,
  UseGuards,
  Req,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Queue } from 'bullmq';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Lead, LeadStatus } from '../entities/lead.entity';
import { CallRecord } from '../entities/call-record.entity';
import { QUEUE_NAMES } from '../workers/queue-config';
import { LeadImportJobData } from '../workers/lead-import.worker';

@UseGuards(JwtAuthGuard)
@Controller('api/v1')
export class LeadsController {
  private readonly importQueue: Queue<LeadImportJobData>;

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(Lead, 'calling')
    private readonly leadRepo: Repository<Lead>,
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
  ) {
    const redisUrl =
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);
    this.importQueue = new Queue(QUEUE_NAMES.LEAD_IMPORT, {
      connection: {
        host: url.hostname,
        port: parseInt(url.port || '6379', 10),
      },
    });
  }

  @Post('lead-lists/import')
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.ACCEPTED)
  async importLeads(
    @UploadedFile() file: { buffer: Buffer; originalname: string },
    @Body('listName') listName: string,
    @Body('organisationId') organisationId: string,
    @Req() req: { user: { id: string } },
  ): Promise<{ jobId: string; status: 'queued' }> {
    const job = await this.importQueue.add(QUEUE_NAMES.LEAD_IMPORT, {
      csvBuffer: Array.from(file.buffer),
      listName: listName ?? file.originalname,
      organisationId: organisationId || '00000000-0000-0000-0000-000000000001',
      importedBy: req.user.id,
    });
    return { jobId: job.id ?? '', status: 'queued' };
  }

  @Get('lead-lists/import/:jobId')
  async getImportStatus(
    @Param('jobId') jobId: string,
  ): Promise<{ jobId: string; state: string }> {
    const job = await this.importQueue.getJob(jobId);
    if (!job) return { jobId, state: 'not_found' };
    const state = await job.getState();
    return { jobId, state };
  }

  @Get('leads')
  async getLeads(): Promise<Lead[]> {
    return this.leadRepo.find({
      take: 100,
      order: { createdAt: 'DESC' },
    });
  }

  @Get('leads/:id')
  async getLead(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Lead & { callHistory: CallRecord[] }> {
    const lead = await this.leadRepo.findOneOrFail({ where: { id } });
    const callHistory = await this.callRecordRepo.find({
      where: { leadId: id },
      order: { dialedAt: 'DESC' },
      take: 100,
    });
    return { ...lead, callHistory };
  }

  @Post('leads/:id/suppress')
  async suppressLead(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ success: boolean }> {
    await this.leadRepo.update(id, {
      status: LeadStatus.SUPPRESSED,
      optOutFlag: true,
      optOutAt: new Date(),
    });
    return { success: true };
  }
}
