import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export enum ComplianceCheckType {
  DNC_LOOKUP = 'dnc-lookup',
  HOURS_CHECK = 'hours-check',
  MAX_ATTEMPTS = 'max-attempts',
  OPT_OUT = 'opt-out',
}

export enum ComplianceResult {
  PASS = 'pass',
  FAIL = 'fail',
}

@Entity('compliance_logs')
@Index(['leadId', 'checkedAt'])
@Index(['campaignId', 'checkedAt'])
export class ComplianceLog {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ type: 'uuid' })
  leadId: string;

  @Column({ type: 'uuid' })
  campaignId: string;

  @Column({ type: 'uuid', nullable: true })
  callRecordId: string | null;

  @Column({ type: 'varchar' })
  checkType: ComplianceCheckType;

  @Column({ type: 'varchar' })
  result: ComplianceResult;

  @Column({ type: 'varchar', length: 500, nullable: true })
  reason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  checkedAt: Date;
}
