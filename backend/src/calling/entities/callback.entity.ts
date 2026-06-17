import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

export enum CallbackStatus {
  PENDING = 'pending',
  COMPLETED = 'completed',
  MISSED = 'missed',
}

@Entity('callbacks')
export class Callback {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  leadId: string;

  @Column({ type: 'uuid' })
  campaignId: string;

  @Column({ type: 'timestamptz' })
  scheduledFor: Date;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', nullable: true })
  sourceCallId: string | null;

  @Column({ type: 'varchar', default: CallbackStatus.PENDING })
  status: CallbackStatus;

  @Column({ type: 'uuid', nullable: true })
  completedCallId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
