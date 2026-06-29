import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  BadRequestException,
  ConflictException,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Campaign, CampaignStatus } from '../entities/campaign.entity';
import { Lead, LeadStatus } from '../entities/lead.entity';
import {
  CampaignsService,
  CreateCampaignDto,
  UpdateCampaignDto,
} from '../campaigns/campaigns.service';
import { LaunchValidatorService } from '../campaigns/launch-validator.service';

@UseGuards(JwtAuthGuard)
@Controller('api/v1/campaigns')
export class CampaignsController {
  constructor(
    private readonly campaignsService: CampaignsService,
    private readonly launchValidator: LaunchValidatorService,
    @InjectRepository(Lead, 'calling')
    private readonly leadRepo: Repository<Lead>,
    @InjectRepository(Campaign, 'calling')
    private readonly campaignRepo: Repository<Campaign>,
  ) {}

  @Post()
  async create(@Body() dto: CreateCampaignDto): Promise<Campaign> {
    return this.campaignsService.createCampaign(dto);
  }

  @Get()
  async list(@Query('organisationId') orgId?: string): Promise<Campaign[]> {
    return this.campaignsService.getCampaigns(orgId ?? '');
  }

  @Get(':id')
  async getOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('organisationId') orgId?: string,
  ): Promise<Campaign> {
    return this.campaignsService.getCampaignById(id, orgId ?? '');
  }

  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCampaignDto & { organisationId: string },
  ): Promise<Campaign> {
    const { organisationId, ...updates } = dto;
    return this.campaignsService.updateCampaign(id, organisationId, updates);
  }

  @Post(':id/launch')
  @HttpCode(HttpStatus.OK)
  async launch(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('organisationId') orgId: string,
  ): Promise<{ success: boolean; campaign: Campaign }> {
    const campaign = await this.campaignsService.getCampaignById(id, orgId);
    const leadCount = await this.leadRepo.count({
      where: { status: LeadStatus.NEW, organisationId: orgId },
    });
    const validation = this.launchValidator.validate(campaign, leadCount);
    if (!validation.valid) {
      throw new BadRequestException({
        errors: validation.errors,
        currentTimeInZone: validation.currentTimeInZone,
        permittedWindow: validation.permittedWindow,
      });
    }
    await this.campaignsService.updateStatus(id, CampaignStatus.ACTIVE);
    const updated = await this.campaignsService.getCampaignById(id, orgId);
    return { success: true, campaign: updated };
  }

  @Post(':id/pause')
  @HttpCode(HttpStatus.OK)
  async pause(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ success: boolean }> {
    await this.campaignsService.updateStatus(id, CampaignStatus.PAUSED);
    return { success: true };
  }

  @Post(':id/resume')
  @HttpCode(HttpStatus.OK)
  async resume(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('organisationId') orgId: string,
  ): Promise<{ success: boolean; campaign: Campaign }> {
    const campaign = await this.campaignsService.getCampaignById(id, orgId);
    if (!this.launchValidator.isInsidePermittedHours(campaign)) {
      throw new BadRequestException(
        'Cannot resume outside permitted calling hours',
      );
    }
    await this.campaignsService.updateStatus(id, CampaignStatus.ACTIVE);
    const updated = await this.campaignsService.getCampaignById(id, orgId);
    return { success: true, campaign: updated };
  }

  @Post(':id/stop')
  @HttpCode(HttpStatus.OK)
  async stop(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ success: boolean }> {
    await this.campaignsService.updateStatus(id, CampaignStatus.COMPLETED);
    return { success: true };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('organisationId') orgId = '',
  ): Promise<void> {
    const campaign = await this.campaignsService.getCampaignById(id, orgId);
    if (campaign.status === CampaignStatus.ACTIVE) {
      throw new ConflictException(
        'Cannot delete an active campaign. Pause or stop it first.',
      );
    }
    await this.campaignRepo.delete(id);
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('status') status: CampaignStatus,
  ): Promise<Campaign> {
    if (!Object.values(CampaignStatus).includes(status)) {
      throw new BadRequestException(`Invalid status: ${status}`);
    }
    await this.campaignsService.updateStatus(id, status);
    return this.campaignRepo.findOneOrFail({ where: { id } });
  }

  @Post(':id/lead-lists')
  async assignLeadList(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('leadListId') leadListId: string,
  ): Promise<{ success: boolean }> {
    await this.campaignRepo.update(id, {}); // placeholder — see T039 for full routing
    void leadListId;
    return { success: true };
  }
}
