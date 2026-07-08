import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export enum SessionEndReason {
  LOGOUT = 'LOGOUT',
  EXPIRED = 'EXPIRED',
}

/**
 * One login session: created at successful login, closed on explicit logout.
 * With stateless JWT there is no server-side session store, so an un-closed
 * session is treated as ended at token expiry for duration reporting (R3).
 */
@Entity('login_session')
export class LoginSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text' })
  actorId: string;

  @Column({ type: 'text' })
  actorUsername: string;

  @CreateDateColumn()
  startedAt: Date;

  @Column({ type: 'datetime', nullable: true })
  endedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  endReason: SessionEndReason | null;

  @Column({ type: 'integer', nullable: true })
  durationSeconds: number | null;

  @Column({ type: 'text', nullable: true })
  ipAddress: string | null;

  @Column({ type: 'text', nullable: true })
  device: string | null;
}
