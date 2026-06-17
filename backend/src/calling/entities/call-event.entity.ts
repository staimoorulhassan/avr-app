import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

export enum CallEventType {
  INITIATED = 'initiated',
  ANSWERED = 'answered',
  VOICEMAIL_HANGUP = 'voicemail_hangup',
  IVR_HANGUP = 'ivr_hangup',
  AI_SESSION_STARTED = 'ai_session_started',
  AI_SESSION_ENDED = 'ai_session_ended',
  AI_TIMEOUT = 'ai_timeout',
  TRANSFER_INITIATED = 'transfer_initiated',
  TRANSFER_FAILED = 'transfer_failed',
  TAKEOVER_CONFIRMED = 'takeover_confirmed',
  OPT_OUT_DETECTED = 'opt_out_detected',
  LEAD_EXHAUSTED = 'lead_exhausted',
  ENDED = 'ended',
  FAILED = 'failed',
}

@Entity('call_events')
@Index(['callId'])
@Index(['campaignId', 'timestamp'])
@Index(['eventType', 'timestamp'])
export class CallEvent {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ type: 'uuid' })
  callId: string;

  @Column({ type: 'uuid' })
  campaignId: string;

  @Column({ type: 'varchar', length: 50 })
  eventType: CallEventType;

  @Column({ type: 'timestamptz', default: () => 'NOW()' })
  timestamp: Date;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;
}
