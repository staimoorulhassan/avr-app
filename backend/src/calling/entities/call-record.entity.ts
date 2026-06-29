import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export enum AmdResult {
  HUMAN = 'human',
  MACHINE = 'machine',
}

export enum CallDirection {
  OUTBOUND = 'outbound',
}

@Entity('call_records')
@Index(['campaignId', 'dialedAt'])
@Index(['leadId', 'dialedAt'])
@Index(['dispositionCode'])
export class CallRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  leadId: string;

  @Column({ type: 'uuid' })
  campaignId: string;

  @Column({ type: 'uuid', nullable: true })
  agentId: string | null;

  @Column({ type: 'varchar', default: CallDirection.OUTBOUND })
  direction: CallDirection;

  @Column({ type: 'timestamptz' })
  dialedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  connectedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;

  @Column({ type: 'int', nullable: true })
  durationSeconds: number | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  sipResultCode: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  dispositionCode: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  aiSessionId: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  vapiCallId: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  recordingRef: string | null;

  @Column({ type: 'varchar', nullable: true })
  amdResult: AmdResult | null;

  @Column({ type: 'uuid', nullable: true })
  takenOverBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  takenOverAt: Date | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'int', nullable: true })
  aiFirstByteMs: number | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
