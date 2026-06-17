import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import { ConfigService } from '@nestjs/config';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { DncGateService } from '../compliance/dnc-gate.service';
import { PhoneValidatorService } from '../leads/phone-validator.service';
import { QUEUE_NAMES } from '../workers/queue-config';
import { DncImportJobData } from '../workers/dnc-import.worker';

export interface DncBulkImportDto {
  phones: string[];
  organisationId: string;
}

export interface DncCheckDto {
  phone: string;
}

@UseGuards(JwtAuthGuard)
@Controller('api/v1/compliance')
export class ComplianceController {
  private readonly dncImportQueue: Queue<DncImportJobData>;

  constructor(
    private readonly config: ConfigService,
    private readonly dncGate: DncGateService,
    private readonly phoneValidator: PhoneValidatorService,
  ) {
    const redisUrl =
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const url = new URL(redisUrl);
    this.dncImportQueue = new Queue(QUEUE_NAMES.DNC_IMPORT, {
      connection: {
        host: url.hostname,
        port: parseInt(url.port || '6379', 10),
      },
    });
  }

  @Post('dnc/import')
  @HttpCode(HttpStatus.ACCEPTED)
  async bulkImportDnc(
    @Body() dto: DncBulkImportDto,
  ): Promise<{ jobId: string; count: number }> {
    if (!dto.phones?.length) {
      throw new BadRequestException('phones array is required');
    }
    const validated = dto.phones
      .map((p) => this.phoneValidator.validate(p))
      .filter((p): p is string => p !== null);

    if (validated.length === 0) {
      throw new BadRequestException('No valid E.164 phone numbers in import');
    }

    const job = await this.dncImportQueue.add('dnc-import', {
      phones: validated,
      organisationId: dto.organisationId,
    });

    return { jobId: job.id ?? '', count: validated.length };
  }

  @Get('dnc/check')
  async checkDnc(
    @Query('phone') phone: string,
  ): Promise<{ phone: string; isDnc: boolean }> {
    const e164 = this.phoneValidator.validate(phone);
    if (!e164) {
      throw new BadRequestException('Invalid phone number');
    }
    const isDnc = await this.dncGate.isDnc(e164);
    return { phone: e164, isDnc };
  }

  @Post('dnc/scrub')
  async scrubPhones(
    @Body('phones') phones: string[],
  ): Promise<{ results: Array<{ phone: string; isDnc: boolean }> }> {
    if (!phones?.length) {
      throw new BadRequestException('phones array is required');
    }
    const e164Phones = phones
      .map((p) => this.phoneValidator.validate(p))
      .filter((p): p is string => p !== null);

    const results = await this.dncGate.batchScrub(e164Phones);
    return {
      results: e164Phones.map((phone, i) => ({
        phone,
        isDnc: results[i],
      })),
    };
  }
}
