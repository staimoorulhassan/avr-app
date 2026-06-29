import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  StsProviderService,
  StsProviderStatus,
  StsProviderCatalogEntry,
  SwitchResult,
} from './sts-provider.service';

interface SwitchDto {
  provider: string;
}

@UseGuards(JwtAuthGuard)
@Controller('api/v1/ai-provider')
export class StsProviderController {
  constructor(private readonly sts: StsProviderService) {}

  @Get('catalog')
  getCatalog(): StsProviderCatalogEntry[] {
    return this.sts.getCatalog();
  }

  @Get('status')
  async getStatus(): Promise<StsProviderStatus> {
    return this.sts.getStatus();
  }

  @Post('switch')
  @HttpCode(HttpStatus.OK)
  async switch(@Body() dto: SwitchDto): Promise<SwitchResult> {
    return this.sts.switchProvider(dto?.provider ?? '');
  }
}
