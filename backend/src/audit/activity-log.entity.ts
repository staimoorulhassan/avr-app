import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum ActivityEventType {
  LOGIN_SUCCESS = 'LOGIN_SUCCESS',
  LOGIN_FAILED = 'LOGIN_FAILED',
  LOGOUT = 'LOGOUT',
  RECORDING_LISTENED = 'RECORDING_LISTENED',
  AUDIT_VIEWED = 'AUDIT_VIEWED',
  ACTION = 'ACTION',
}

/**
 * Append-only activity/audit log entry. No update or delete operation is exposed
 * for this entity anywhere in the app (FR-008). Lives in the SQLite admin
 * datasource alongside User (auto-created via synchronize:true).
 */
@Entity('activity_log')
export class ActivityLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @CreateDateColumn()
  createdAt: Date;

  @Column({ type: 'text', nullable: true })
  actorId: string | null;

  @Column({ type: 'text', nullable: true })
  actorUsername: string | null;

  @Column({ type: 'text', nullable: true })
  actorRole: string | null;

  @Index()
  @Column({ type: 'text' })
  eventType: ActivityEventType;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text', nullable: true })
  ipAddress: string | null;

  @Column({ type: 'text', nullable: true })
  device: string | null;

  @Column({ type: 'text', nullable: true })
  resourceType: string | null;

  @Column({ type: 'text', nullable: true })
  resourceRef: string | null;

  @Column({ type: 'text', nullable: true })
  sessionId: string | null;
}
