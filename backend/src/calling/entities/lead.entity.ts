import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export enum LeadStatus {
  NEW = 'new',
  IN_QUEUE = 'in-queue',
  CALLED = 'called',
  CALLBACK = 'callback',
  EXHAUSTED = 'exhausted',
  SUPPRESSED = 'suppressed',
}

@Entity('leads')
@Index(['phone', 'organisationId'], { unique: true })
export class Lead {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 20 })
  phone: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  firstName: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  lastName: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email: string | null;

  @Column({ type: 'varchar', default: LeadStatus.NEW })
  status: LeadStatus;

  @Column({ type: 'int', default: 0 })
  callAttemptCount: number;

  @Column({ type: 'varchar', length: 50, nullable: true })
  lastDisposition: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastCalledAt: Date | null;

  @Column({ type: 'boolean', default: false })
  optOutFlag: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  optOutAt: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  customFields: Record<string, unknown> | null;

  @Column({ type: 'uuid' })
  organisationId: string;

  @Column({ type: 'uuid' })
  leadListId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
