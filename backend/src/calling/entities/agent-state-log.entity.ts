import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

import { AgentCallingState } from './agent-calling.entity';

@Entity('agent_state_logs')
@Index(['agentId', 'transitionAt'])
export class AgentStateLog {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ type: 'uuid' })
  agentId: string;

  @Column({ type: 'varchar' })
  fromState: AgentCallingState;

  @Column({ type: 'varchar' })
  toState: AgentCallingState;

  @CreateDateColumn({ type: 'timestamptz' })
  transitionAt: Date;

  @Column({ type: 'uuid', nullable: true })
  callRecordId: string | null;
}
