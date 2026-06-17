import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import {
  Campaign,
  CampaignStatus,
  VapiConfig,
  DialingMode,
  AmdAction,
} from '../entities/campaign.entity';
import { KpiEmitterService } from '../realtime/kpi-emitter.service';

const CAMPAIGN_CONTROL_CHANNEL = 'campaign:control';

export interface CreateCampaignDto {
  name: string;
  dialingMode: DialingMode;
  callerId: string;
  permittedHoursStart: string;
  permittedHoursEnd: string;
  timezone: string;
  maxAttemptsPerLead?: number;
  dialRatio?: number;
  abandonRateCap?: number;
  vapiConfig: VapiConfig;
  amdAction?: AmdAction;
  organisationId: string;
  createdBy?: string;
}

export type UpdateCampaignDto = Partial<
  Omit<CreateCampaignDto, 'organisationId' | 'createdBy'>
>;

@Injectable()
export class CampaignsService {
  private readonly logger = new Logger(CampaignsService.name);
  private readonly redis: Redis;

  constructor(
    @InjectRepository(Campaign, 'calling')
    private readonly campaignRepo: Repository<Campaign>,
    private readonly config: ConfigService,
    @Inject(forwardRef(() => KpiEmitterService))
    private readonly kpiEmitter: KpiEmitterService,
  ) {
    this.redis = new Redis(
      config.get<string>('REDIS_URL') ?? 'redis://localhost:6379',
    );
  }

  async createCampaign(dto: CreateCampaignDto): Promise<Campaign> {
    const campaign = this.campaignRepo.create({
      ...dto,
      status: CampaignStatus.DRAFT,
    });
    return this.campaignRepo.save(campaign);
  }

  async getCampaigns(organisationId?: string): Promise<Campaign[]> {
    const where = organisationId ? { organisationId } : {};
    return this.campaignRepo.find({ where, order: { createdAt: 'DESC' } });
  }

  async getCampaignById(id: string, organisationId: string): Promise<Campaign> {
    const campaign = await this.campaignRepo.findOne({
      where: { id, organisationId },
    });
    if (!campaign) throw new NotFoundException(`Campaign ${id} not found`);
    return campaign;
  }

  async updateCampaign(
    id: string,
    organisationId: string,
    dto: UpdateCampaignDto,
  ): Promise<Campaign> {
    const campaign = await this.getCampaignById(id, organisationId);
    if (campaign.status !== CampaignStatus.DRAFT) {
      throw new BadRequestException('Only draft campaigns can be edited');
    }
    Object.assign(campaign, dto);
    return this.campaignRepo.save(campaign);
  }

  async updateStatus(id: string, status: CampaignStatus): Promise<void> {
    const updates: Partial<Campaign> = { status };
    if (status === CampaignStatus.ACTIVE) updates.startedAt = new Date();
    if (status === CampaignStatus.PAUSED) updates.pausedAt = new Date();
    if (status === CampaignStatus.COMPLETED) updates.completedAt = new Date();
    await this.campaignRepo.update(id, updates);

    if (status === CampaignStatus.ACTIVE) {
      this.kpiEmitter.startEmitting(id);
    } else if (
      status === CampaignStatus.PAUSED ||
      status === CampaignStatus.COMPLETED
    ) {
      try {
        await this.redis.publish(
          CAMPAIGN_CONTROL_CHANNEL,
          JSON.stringify({
            action: status === CampaignStatus.PAUSED ? 'PAUSE' : 'STOP',
            campaignId: id,
          }),
        );
      } catch (err) {
        this.logger.error(`Failed to publish control message for ${id}: ${String(err)}`);
      }
      this.kpiEmitter.stopEmitting(id);
      this.logger.log(`Campaign ${id} → ${status}: control message sent`);
    }
  }

  async assignLeadList(campaignId: string, _leadListId: string): Promise<void> {
    // Campaign-to-LeadList assignment tracked via Lead.leadListId and campaign routing
    // Full join table implementation in T025 campaigns controller
    void campaignId;
    void _leadListId;
  }
}
