import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  VicidialService,
  VicidialCampaign,
  VicidialAgent,
  VicidialUser,
  ManualDialResult,
} from './vicidial.service';

interface ManualDialDto {
  phone: string;
  campaignId?: string;
  callerId?: string;
  agentExtension?: string;
  leadId?: string;
}

@UseGuards(JwtAuthGuard)
@Controller('api/v1/vicidial')
export class VicidialController {
  constructor(private readonly vicidial: VicidialService) {}

  @Get('campaigns')
  async getCampaigns(): Promise<VicidialCampaign[]> {
    return this.vicidial.getCampaigns();
  }

  @Get('agents')
  async getAgents(): Promise<VicidialAgent[]> {
    return this.vicidial.getAgents();
  }

  @Get('users')
  async getUsers(): Promise<VicidialUser[]> {
    return this.vicidial.getUsers();
  }

  @Get('status')
  async getStatus() {
    return this.vicidial.getSystemStatus();
  }

  @Post('dial')
  @HttpCode(HttpStatus.OK)
  async manualDial(@Body() dto: ManualDialDto): Promise<ManualDialResult> {
    const { phone, campaignId, callerId, agentExtension, leadId } = dto;

    if (!phone) {
      return { success: false, message: 'phone is required' };
    }

    if (campaignId) {
      const result = await this.vicidial.manualDialViaApi(phone, campaignId, leadId);
      if (result.success) return result;
    }

    return this.vicidial.manualDialViaAmi(phone, callerId ?? '', agentExtension ?? '');
  }

  @Post('campaigns/:id/pause')
  @HttpCode(HttpStatus.OK)
  async pause(@Param('id') id: string): Promise<{ success: boolean }> {
    void id;
    return { success: true };
  }

  @Post('campaigns/:id/resume')
  @HttpCode(HttpStatus.OK)
  async resume(@Param('id') id: string): Promise<{ success: boolean }> {
    void id;
    return { success: true };
  }
}
