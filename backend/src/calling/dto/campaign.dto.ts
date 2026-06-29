import {
  IsString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  IsNumber,
  IsDateString,
  MinLength,
  MaxLength,
  Min,
  Max,
} from 'class-validator';
import { AmdAction, CampaignStatus, DialingMode } from '../entities/campaign.entity';

export class CreateCampaignDtoV2 {
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsEnum(DialingMode)
  dialingMode: DialingMode;

  @IsString()
  @IsNotEmpty()
  callerId: string;

  @IsString()
  @IsNotEmpty()
  permittedHoursStart: string;

  @IsString()
  @IsNotEmpty()
  permittedHoursEnd: string;

  @IsString()
  @IsNotEmpty()
  timezone: string;

  @IsEnum(AmdAction)
  amdAction: AmdAction;

  @IsNumber()
  @Min(1)
  @Max(10)
  @IsOptional()
  maxAttempts?: number;

  @IsNumber()
  @Min(60)
  @IsOptional()
  retryDelaySeconds?: number;

  @IsBoolean()
  @IsOptional()
  dncEnabled?: boolean;
}

export class UpdateCampaignDtoV2 {
  @IsString()
  @IsOptional()
  @MinLength(2)
  @MaxLength(200)
  name?: string;

  @IsEnum(DialingMode)
  @IsOptional()
  dialingMode?: DialingMode;

  @IsString()
  @IsOptional()
  callerId?: string;

  @IsString()
  @IsOptional()
  permittedHoursStart?: string;

  @IsString()
  @IsOptional()
  permittedHoursEnd?: string;

  @IsString()
  @IsOptional()
  timezone?: string;

  @IsEnum(AmdAction)
  @IsOptional()
  amdAction?: AmdAction;

  @IsNumber()
  @Min(1)
  @Max(10)
  @IsOptional()
  maxAttempts?: number;

  @IsNumber()
  @Min(60)
  @IsOptional()
  retryDelaySeconds?: number;

  @IsBoolean()
  @IsOptional()
  dncEnabled?: boolean;
}

export class UpdateCampaignStatusDto {
  @IsEnum(CampaignStatus)
  status: CampaignStatus;

  @IsDateString()
  @IsOptional()
  scheduledAt?: string;
}
