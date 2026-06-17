import { Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { Campaign, CampaignStatus } from '../entities/campaign.entity';

export type LaunchError =
  | 'ALREADY_ACTIVE'
  | 'OUTSIDE_PERMITTED_HOURS'
  | 'NO_LEADS_ASSIGNED'
  | 'INVALID_CAMPAIGN_STATUS';

export interface LaunchValidationResult {
  valid: boolean;
  errors: LaunchError[];
  currentTimeInZone?: string;
  permittedWindow?: string;
}

@Injectable()
export class LaunchValidatorService {
  validate(campaign: Campaign, leadCount: number): LaunchValidationResult {
    const errors: LaunchError[] = [];

    if (campaign.status === CampaignStatus.ACTIVE) {
      errors.push('ALREADY_ACTIVE');
    }

    if (
      campaign.status !== CampaignStatus.DRAFT &&
      campaign.status !== CampaignStatus.PAUSED
    ) {
      errors.push('INVALID_CAMPAIGN_STATUS');
    }

    if (leadCount === 0) {
      errors.push('NO_LEADS_ASSIGNED');
    }

    // DST-safe calling hours check using luxon
    const now = DateTime.now().setZone(campaign.timezone);
    const [startH, startM] = campaign.permittedHoursStart
      .split(':')
      .map(Number);
    const [endH, endM] = campaign.permittedHoursEnd.split(':').map(Number);

    const windowStart = now.set({
      hour: startH,
      minute: startM,
      second: 0,
      millisecond: 0,
    });
    const windowEnd = now.set({
      hour: endH,
      minute: endM,
      second: 0,
      millisecond: 0,
    });

    if (now < windowStart || now > windowEnd) {
      errors.push('OUTSIDE_PERMITTED_HOURS');
    }

    return {
      valid: errors.length === 0,
      errors,
      currentTimeInZone: now.toFormat('HH:mm:ss ZZZZ'),
      permittedWindow: `${campaign.permittedHoursStart}–${campaign.permittedHoursEnd} ${campaign.timezone}`,
    };
  }

  isInsidePermittedHours(campaign: Campaign): boolean {
    const now = DateTime.now().setZone(campaign.timezone);
    const [startH, startM] = campaign.permittedHoursStart
      .split(':')
      .map(Number);
    const [endH, endM] = campaign.permittedHoursEnd.split(':').map(Number);
    const windowStart = now.set({
      hour: startH,
      minute: startM,
      second: 0,
      millisecond: 0,
    });
    const windowEnd = now.set({
      hour: endH,
      minute: endM,
      second: 0,
      millisecond: 0,
    });
    return now >= windowStart && now <= windowEnd;
  }
}
