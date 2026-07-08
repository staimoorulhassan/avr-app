import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { ActivityLog, ActivityEventType } from './activity-log.entity';
import { LoginSession, SessionEndReason } from './login-session.entity';

/**
 * Non-obvious base slug for the hidden audit path. Obscurity is layered on top
 * of the enforced admin-only guard (never the sole gate). Single source of truth
 * so backend route + frontend page stay in sync.
 */
export const AUDIT_SLUG = '_sys-x7k2-audit';

/** JWT lifetime (auth.module signs with expiresIn '1h') — used to infer session end. */
const TOKEN_TTL_SECONDS = 3600;

export interface RecordEntry {
  actorId?: string | null;
  actorUsername?: string | null;
  actorRole?: string | null;
  eventType: ActivityEventType;
  description: string;
  ipAddress?: string | null;
  device?: string | null;
  resourceType?: string | null;
  resourceRef?: string | null;
  sessionId?: string | null;
}

export interface ActivityFilters {
  actor?: string;
  eventType?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(ActivityLog)
    private readonly logs: Repository<ActivityLog>,
    @InjectRepository(LoginSession)
    private readonly sessions: Repository<LoginSession>,
  ) {}

  /** Append-only create. Best-effort — never throws into the caller's flow. */
  async record(entry: RecordEntry): Promise<void> {
    try {
      await this.logs.save(
        this.logs.create({
          actorId: entry.actorId ?? null,
          actorUsername: entry.actorUsername ?? null,
          actorRole: entry.actorRole ?? null,
          eventType: entry.eventType,
          description: entry.description,
          ipAddress: entry.ipAddress ?? 'unknown',
          device: entry.device ?? 'unknown',
          resourceType: entry.resourceType ?? null,
          resourceRef: entry.resourceRef ?? null,
          sessionId: entry.sessionId ?? null,
        }),
      );
    } catch (e) {
      console.warn('[audit] record failed: ' + String(e));
    }
  }

  /** Open a login session at successful login; returns its id for correlation. */
  async openSession(input: {
    actorId: string;
    actorUsername: string;
    ipAddress?: string | null;
    device?: string | null;
  }): Promise<string | null> {
    try {
      const s = await this.sessions.save(
        this.sessions.create({
          actorId: input.actorId,
          actorUsername: input.actorUsername,
          endedAt: null,
          endReason: null,
          durationSeconds: null,
          ipAddress: input.ipAddress ?? 'unknown',
          device: input.device ?? 'unknown',
        }),
      );
      return s.id;
    } catch (e) {
      console.warn('[audit] openSession failed: ' + String(e));
      return null;
    }
  }

  /** Close the most recent still-open session for a user (explicit logout). */
  async closeSessionForActor(actorId: string, reason: SessionEndReason): Promise<void> {
    try {
      const open = await this.sessions.findOne({
        where: { actorId, endedAt: null },
        order: { startedAt: 'DESC' },
      });
      if (!open) return;
      const endedAt = new Date();
      open.endedAt = endedAt;
      open.endReason = reason;
      open.durationSeconds = Math.max(0, Math.round((endedAt.getTime() - new Date(open.startedAt).getTime()) / 1000));
      await this.sessions.save(open);
    } catch (e) {
      console.warn('[audit] closeSession failed: ' + String(e));
    }
  }

  async listActivity(f: ActivityFilters): Promise<{ entries: ActivityLog[]; total: number }> {
    const page = Math.max(1, Number(f.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(f.limit) || 50));
    const where: Record<string, unknown> = {};
    if (f.eventType) where.eventType = f.eventType;
    if (f.actor) where.actorUsername = f.actor;
    if (f.from && f.to) where.createdAt = Between(new Date(f.from), new Date(f.to));
    else if (f.from) where.createdAt = MoreThanOrEqual(new Date(f.from));
    else if (f.to) where.createdAt = LessThanOrEqual(new Date(f.to));

    const [entries, total] = await this.logs.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { entries, total };
  }

  async listSessions(f: ActivityFilters): Promise<{ sessions: Array<LoginSession & { status: string; effectiveDurationSeconds: number }>; total: number }> {
    const page = Math.max(1, Number(f.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(f.limit) || 50));
    const where: Record<string, unknown> = {};
    if (f.actor) where.actorUsername = f.actor;
    if (f.from && f.to) where.startedAt = Between(new Date(f.from), new Date(f.to));

    const [rows, total] = await this.sessions.findAndCount({
      where,
      order: { startedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    const now = Date.now();
    const sessions = rows.map((s) => {
      const start = new Date(s.startedAt).getTime();
      if (s.endedAt) {
        return { ...s, status: s.endReason === SessionEndReason.LOGOUT ? 'logged-out' : 'expired', effectiveDurationSeconds: s.durationSeconds ?? 0 };
      }
      // Not explicitly closed: expired if token TTL has passed, else still active.
      const expiryMs = start + TOKEN_TTL_SECONDS * 1000;
      if (now >= expiryMs) {
        return { ...s, status: 'expired', effectiveDurationSeconds: TOKEN_TTL_SECONDS };
      }
      return { ...s, status: 'active', effectiveDurationSeconds: Math.round((now - start) / 1000) };
    });
    return { sessions, total };
  }
}
