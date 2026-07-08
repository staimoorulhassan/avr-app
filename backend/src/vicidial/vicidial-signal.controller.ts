import {
  Controller,
  Post,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VicidialService } from './vicidial.service';

interface CallSignalDto {
  leadId?: string | number;
  phone?: string;
  sessionId?: string;
  event: string; // 'human' | 'amd' | 'ivr' | 'end'
  status?: string;
}

/**
 * Internal, UNGUARDED endpoint used by the avr-sts-vapi bridge to push live
 * call-classification signals (human confirmed, AMD, IVR, ended). The bridge has
 * no JWT, so this controller validates an optional shared token instead. It only
 * mutates an in-memory map (no DB writes, no secrets), and the backend is reachable
 * only on the internal `avr` Docker network.
 */
@Controller('api/v1/internal')
export class VicidialSignalController {
  constructor(
    private readonly vicidial: VicidialService,
    private readonly config: ConfigService,
  ) {}

  @Post('call-signal')
  @HttpCode(HttpStatus.OK)
  callSignal(
    @Body() dto: CallSignalDto,
    @Headers('x-internal-token') token?: string,
  ): { ok: boolean } {
    const expected = this.config.get<string>('INTERNAL_API_TOKEN');
    if (expected && token !== expected) {
      throw new UnauthorizedException('bad internal token');
    }
    if (!dto || !dto.event) return { ok: false };
    return this.vicidial.recordCallSignal(dto);
  }
}
