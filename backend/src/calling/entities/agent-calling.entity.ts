import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

export enum AgentCallingRole {
  AGENT = 'agent',
  SUPERVISOR = 'supervisor',
  ADMIN = 'admin',
}

export enum AgentCallingState {
  OFFLINE = 'offline',
  READY = 'ready',
  ON_CALL = 'on-call',
  WRAP_UP = 'wrap-up',
  BREAK = 'break',
}

@Entity('agents_calling')
export class AgentCalling {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email: string;

  @Column({ type: 'varchar', length: 255 })
  passwordHash: string;

  @Column({ type: 'varchar', length: 100 })
  firstName: string;

  @Column({ type: 'varchar', length: 100 })
  lastName: string;

  @Column({ type: 'varchar', default: AgentCallingRole.AGENT })
  role: AgentCallingRole;

  @Column({ type: 'varchar', default: AgentCallingState.OFFLINE })
  state: AgentCallingState;

  @Column({ type: 'uuid', nullable: true })
  activeCallId: string | null;

  @Column({ type: 'uuid' })
  organisationId: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
