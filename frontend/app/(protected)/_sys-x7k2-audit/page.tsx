'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { apiFetch } from '@/lib/api';

// Must match AUDIT_SLUG in backend audit.service.ts.
const SLUG = '_sys-x7k2-audit';

interface ActivityEntry {
  id: string;
  createdAt: string;
  actorUsername: string | null;
  actorRole: string | null;
  eventType: string;
  description: string;
  ipAddress: string | null;
  device: string | null;
  resourceType: string | null;
  resourceRef: string | null;
}

interface SessionRow {
  id: string;
  actorUsername: string;
  startedAt: string;
  endedAt: string | null;
  status: string;
  effectiveDurationSeconds: number;
  ipAddress: string | null;
  device: string | null;
}

const EVENT_TYPES = ['', 'LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'RECORDING_LISTENED', 'AUDIT_VIEWED', 'ACTION'];

function fmtDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
  return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
}

export default function AuditPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [tab, setTab] = useState<'activity' | 'sessions'>('activity');
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [actor, setActor] = useState('');
  const [eventType, setEventType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Defense-in-depth: backend is the real gate, but non-admins should never see this page.
  useEffect(() => {
    if (!loading && (!user || user.role !== 'admin')) {
      router.replace('/overview');
    }
  }, [loading, user, router]);

  const loadActivity = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      const q = new URLSearchParams();
      if (actor) q.set('actor', actor);
      if (eventType) q.set('eventType', eventType);
      if (from) q.set('from', new Date(from).toISOString());
      if (to) q.set('to', new Date(to).toISOString());
      const res = await apiFetch<{ entries: ActivityEntry[]; total: number }>(
        `/api/v1/${SLUG}/activity?${q.toString()}`,
      );
      setEntries(res.entries);
      setTotal(res.total);
    } catch (e) {
      setErr('Failed to load activity: ' + String(e));
    } finally {
      setBusy(false);
    }
  }, [actor, eventType, from, to]);

  const loadSessions = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      const q = new URLSearchParams();
      if (actor) q.set('actor', actor);
      const res = await apiFetch<{ sessions: SessionRow[]; total: number }>(
        `/api/v1/${SLUG}/sessions?${q.toString()}`,
      );
      setSessions(res.sessions);
      setTotal(res.total);
    } catch (e) {
      setErr('Failed to load sessions: ' + String(e));
    } finally {
      setBusy(false);
    }
  }, [actor]);

  useEffect(() => {
    if (loading || !user || user.role !== 'admin') return;
    if (tab === 'activity') void loadActivity();
    else void loadSessions();
  }, [loading, user, tab, loadActivity, loadSessions]);

  if (loading || !user || user.role !== 'admin') {
    return <div className="p-4 text-sm text-muted-foreground">Loading…</div>;
  }

  return (
    <div className="space-y-4 p-4">
      <div>
        <h1 className="text-lg font-semibold">Activity &amp; Audit Log</h1>
        <p className="text-xs text-muted-foreground">
          Admin-only. Every login, logout, recording access, and state-changing action is recorded with actor, IP, and device.
        </p>
      </div>

      <div className="flex gap-2">
        <button
          className={`h-8 rounded px-3 text-xs ${tab === 'activity' ? 'bg-primary text-primary-foreground' : 'border border-input'}`}
          onClick={() => setTab('activity')}
        >
          Activity
        </button>
        <button
          className={`h-8 rounded px-3 text-xs ${tab === 'sessions' ? 'bg-primary text-primary-foreground' : 'border border-input'}`}
          onClick={() => setTab('sessions')}
        >
          Login Sessions
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className="mb-1 block text-[10px] uppercase text-muted-foreground">Actor (username)</label>
          <input value={actor} onChange={(e) => setActor(e.target.value)} className="h-8 rounded border border-input bg-background px-2 text-xs" placeholder="username" />
        </div>
        {tab === 'activity' && (
          <>
            <div>
              <label className="mb-1 block text-[10px] uppercase text-muted-foreground">Event type</label>
              <select value={eventType} onChange={(e) => setEventType(e.target.value)} className="h-8 rounded border border-input bg-background px-2 text-xs">
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>{t || 'All events'}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase text-muted-foreground">From</label>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 rounded border border-input bg-background px-2 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase text-muted-foreground">To</label>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 rounded border border-input bg-background px-2 text-xs" />
            </div>
          </>
        )}
        <button
          className="h-8 rounded bg-primary px-3 text-xs text-primary-foreground disabled:opacity-50"
          disabled={busy}
          onClick={() => (tab === 'activity' ? void loadActivity() : void loadSessions())}
        >
          {busy ? 'Loading…' : 'Apply'}
        </button>
        <span className="text-xs text-muted-foreground">{total} total</span>
      </div>

      {err && <p className="text-xs text-red-400">{err}</p>}

      {tab === 'activity' ? (
        <div className="overflow-x-auto rounded border border-border/60">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/50 text-[10px] uppercase text-muted-foreground">
              <tr>
                <th className="p-2">Time</th>
                <th className="p-2">Actor</th>
                <th className="p-2">Event</th>
                <th className="p-2">Description</th>
                <th className="p-2">IP</th>
                <th className="p-2">Device</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-border/40">
                  <td className="whitespace-nowrap p-2">{new Date(e.createdAt).toLocaleString()}</td>
                  <td className="p-2">{e.actorUsername ?? '—'}{e.actorRole ? ` (${e.actorRole})` : ''}</td>
                  <td className="p-2"><span className="rounded bg-muted px-1.5 py-0.5">{e.eventType}</span></td>
                  <td className="p-2">{e.description}{e.resourceRef ? ` · ${e.resourceRef}` : ''}</td>
                  <td className="p-2">{e.ipAddress ?? 'unknown'}</td>
                  <td className="p-2">{e.device ?? 'unknown'}</td>
                </tr>
              ))}
              {entries.length === 0 && (
                <tr><td colSpan={6} className="p-3 text-center text-muted-foreground">No entries.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded border border-border/60">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/50 text-[10px] uppercase text-muted-foreground">
              <tr>
                <th className="p-2">Actor</th>
                <th className="p-2">Started</th>
                <th className="p-2">Ended</th>
                <th className="p-2">Duration</th>
                <th className="p-2">Status</th>
                <th className="p-2">IP</th>
                <th className="p-2">Device</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className="border-t border-border/40">
                  <td className="p-2">{s.actorUsername}</td>
                  <td className="whitespace-nowrap p-2">{new Date(s.startedAt).toLocaleString()}</td>
                  <td className="whitespace-nowrap p-2">{s.endedAt ? new Date(s.endedAt).toLocaleString() : '—'}</td>
                  <td className="p-2">{fmtDuration(s.effectiveDurationSeconds)}</td>
                  <td className="p-2">
                    <span className={`rounded px-1.5 py-0.5 ${s.status === 'active' ? 'bg-green-500/20 text-green-400' : s.status === 'logged-out' ? 'bg-muted' : 'bg-yellow-500/20 text-yellow-400'}`}>{s.status}</span>
                  </td>
                  <td className="p-2">{s.ipAddress ?? 'unknown'}</td>
                  <td className="p-2">{s.device ?? 'unknown'}</td>
                </tr>
              ))}
              {sessions.length === 0 && (
                <tr><td colSpan={7} className="p-3 text-center text-muted-foreground">No sessions.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
