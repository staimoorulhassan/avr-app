import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

export enum CampaignStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
  PAUSED = 'paused',
  COMPLETED = 'completed',
}

export enum DialingMode {
  PREDICTIVE = 'predictive',
  PREVIEW = 'preview',
  PROGRESSIVE = 'progressive',
}

export enum AmdAction {
  LEAVE_MESSAGE = 'leave-message',
  HANGUP = 'hangup',
  CALLBACK = 'callback',
}

export interface VapiConfig {
  apiKeyEnvVar: string;
  assistantId: string;
  sipTrunkUri: string;
  timeoutSeconds: number;
  fallbackOnTimeout: boolean;
}

@Entity('campaigns')
export class Campaign {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'varchar', default: CampaignStatus.DRAFT })
  status: CampaignStatus;

  @Column({ type: 'varchar' })
  dialingMode: DialingMode;

  @Column({ type: 'varchar', length: 20 })
  callerId: string;

  @Column({ type: 'time' })
  permittedHoursStart: string;

  @Column({ type: 'time' })
  permittedHoursEnd: string;

  @Column({ type: 'varchar', length: 50 })
  timezone: string;

  @Column({ type: 'int', default: 3 })
  maxAttemptsPerLead: number;

  @Column({ type: 'decimal', precision: 3, scale: 1, default: 1.5 })
  dialRatio: number;

  @Column({ type: 'decimal', precision: 4, scale: 3, default: 0.025 })
  abandonRateCap: number;

  @Column({ type: 'decimal', precision: 4, scale: 3, nullable: true })
  connectAlertThreshold: number | null;

  @Column({ type: 'jsonb' })
  vapiConfig: VapiConfig;

  @Column({ type: 'varchar', default: AmdAction.HANGUP })
  amdAction: AmdAction;

  @Column({ type: 'uuid' })
  organisationId: string;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  pausedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
