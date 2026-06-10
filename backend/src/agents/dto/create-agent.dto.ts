import { IsEnum, IsOptional, IsString, IsUUID } from 'class-validator';
import { AgentMode, AmdSensitivity } from '../agent.entity';

export class CreateAgentDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsEnum(AgentMode)
  mode?: AgentMode;

  @IsOptional()
  @IsEnum(AmdSensitivity)
  amdSensitivity?: AmdSensitivity;

  @IsOptional()
  @IsUUID()
  providerAsrId?: string;

  @IsOptional()
  @IsUUID()
  providerLlmId?: string;

  @IsOptional()
  @IsUUID()
  providerTtsId?: string;

  @IsOptional()
  @IsUUID()
  providerStsId?: string;
}
