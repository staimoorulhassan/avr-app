'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Users, PhoneCall, Phone, List, RefreshCw, ChevronDown, ChevronRight,
  PhoneOff, Headphones, Scissors, Activity, BarChart3, AlertTriangle,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { useRealtime, VicidialLiveAgent, VicidialActiveCall } from '@/hooks/use-realtime';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';

// ─── Supervisor extension (remembered for live-listen) ─────────────────────────

const SUPERVISOR_EXT_KEY = 'acs_supervisor_ext';
function getSupervisorExt(): string {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(SUPERVISOR_EXT_KEY) ?? '';
}
function setSupervisorExt(ext: string): void {
  if (typeof window !== 'undefined') window.localStorage.setItem(SUPERVISOR_EXT_KEY, ext);
}

// ─── Human-detected status light ───────────────────────────────────────────────

function HumanLight({ human, live }: { human: boolean; live: boolean }) {
  // Green = a real human is confirmed on the call; red = still screening (machine/
  // IVR/ringing not yet cleared). Grey when there is no active call.
  if (!live) return <span className="inline-block h-2.5 w-2.5 rounded-full bg-muted-foreground/30" title="No active call" />;
  return human ? (
    <span className="inline-flex items-center gap-1" title="Human connected">
      <span className="relative flex h-2.5 w-2.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-60" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-500" />
      </span>
    </span>
  ) : (
    <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-500" title="Screening — no human yet" />
  );
}

// ─── Live-listen toggle (ChanSpy on/off) ───────────────────────────────────────

function LiveListenToggle({ channel, label }: { channel: string; label: string }) {
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [ext, setExt] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const startListen = useCallback(async (extension: string) => {
    if (!extension.trim() || !channel) return;
    setBusy(true); setMsg(null);
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        `/api/v1/vicidial/calls/${encodeURIComponent(channel)}/listen`,
        { method: 'POST', body: JSON.stringify({ extension }) },
      );
      if (r.success) { setListening(true); setMsg(null); }
      else setMsg(r.message || 'Failed');
    } catch (err) { setMsg(resolveApiErrorMessage(err, {})); }
    finally { setBusy(false); }
  }, [channel]);

  const stopListen = useCallback(async () => {
    const extension = getSupervisorExt();
    setBusy(true); setMsg(null);
    try {
      await apiFetch(`/api/v1/vicidial/calls/stop-listen`, {
        method: 'POST', body: JSON.stringify({ extension }),
      });
    } catch { /* best effort */ }
    setListening(false); setBusy(false);
  }, []);

  const onToggle = (next: boolean) => {
    if (next) {
      const saved = getSupervisorExt();
      if (saved) void startListen(saved);
      else { setExt(''); setAskOpen(true); }
    } else {
      void stopListen();
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <Headphones className={`h-3 w-3 ${listening ? 'text-green-600' : 'text-muted-foreground'}`} />
      <Switch checked={listening} onCheckedChange={onToggle} disabled={busy} aria-label={`Live listen ${label}`} />
      {msg && <span className="text-[10px] text-destructive">{msg}</span>}

      <Dialog open={askOpen} onOpenChange={setAskOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Live Listen</DialogTitle>
            <DialogDescription>
              Enter your SIP extension. We&apos;ll ring it and connect you as a silent listener. It&apos;s remembered for next time.
            </DialogDescription>
          </DialogHeader>
          <Input placeholder="e.g. 8001" value={ext} onChange={(e) => setExt(e.target.value)} autoFocus />
          <DialogFooter>
            <Button variant="outline" onClick={() => setAskOpen(false)}>Cancel</Button>
            <Button
              disabled={!ext.trim() || busy}
              onClick={() => { setSupervisorExt(ext.trim()); setAskOpen(false); void startListen(ext.trim()); }}
            >
              <Headphones className="mr-1 h-3.5 w-3.5" />Listen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface DispositionStat { status: string; label: string; count: number; }
interface ViciCampaign { id: string; name: string; active: boolean; }

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmtDuration(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const AGENT_STATUS_COLOR: Record<string, string> = {
  INCALL: 'border-green-400 bg-green-50 text-green-700 dark:bg-green-950/40',
  READY:  'border-blue-400 bg-blue-50 text-blue-700 dark:bg-blue-950/40',
  PAUSED: 'border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950/40',
  QUEUE:  'border-purple-400 bg-purple-50 text-purple-700 dark:bg-purple-950/40',
  CLOSER: 'border-slate-400 bg-slate-50 text-slate-700 dark:bg-slate-900/40',
};

const CALL_STATUS_COLOR: Record<string, string> = {
  RINGING: 'border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950/40',
  LIVE:    'border-green-400 bg-green-50 text-green-700 dark:bg-green-950/40',
  SENT:    'border-blue-400 bg-blue-50 text-blue-700 dark:bg-blue-950/40',
  IVR:     'border-orange-400 bg-orange-50 text-orange-700 dark:bg-orange-950/40',
};

const DECOMPOSE_STATUSES = [
  { value: 'XFER', label: 'XFER – Human / Transferred' },
  { value: 'SALE', label: 'SALE – Sale' },
  { value: 'AMD',  label: 'AMD – Answering Machine' },
  { value: 'IVR',  label: 'IVR – IVR Detected' },
  { value: 'NA',   label: 'NA – No Answer / Did Not Answer' },
  { value: 'NI',   label: 'NI – Not Interested' },
  { value: 'CALLBK', label: 'CALLBK – Callback' },
  { value: 'B',    label: 'B – Busy' },
  { value: 'BCB',  label: 'BCB – Busy Callback' },
  { value: 'DROP', label: 'DROP – Hangup / Dropped' },
  { value: 'AB',   label: 'AB – Agent Not Available' },
  { value: 'CGST', label: 'CGST – Network Glitch / Congestion' },
  { value: 'DC',   label: 'DC – Disconnected Number' },
  { value: 'WR',   label: 'WR – Wrong Number' },
  { value: 'DNC',  label: 'DNC – Do Not Call' },
];

// ─── Active Call Row ──────────────────────────────────────────────────────────

function ActiveCallRow({ call }: { call: VicidialActiveCall }) {
  const [duration, setDuration] = useState(call.duration);
  const [decomposing, setDecomposing] = useState(false);
  const [decomposeOpen, setDecomposeOpen] = useState(false);
  const [decomposeStatus, setDecomposeStatus] = useState('AMD');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setDuration(call.duration);
    const t = setInterval(() => setDuration((d) => d + 1), 1000);
    return () => clearInterval(t);
  }, [call.duration]);

  const handleDecompose = async () => {
    if (!call.leadId) return;
    setDecomposing(true);
    try {
      // Drop the channel + set disposition in one call
      await apiFetch(`/api/v1/vicidial/leads/${call.leadId}/decompose`, {
        method: 'POST',
        body: JSON.stringify({ status: decomposeStatus, channel: call.channel }),
      });
      setMsg(`✓ ${decomposeStatus}`);
      setDecomposeOpen(false);
    } catch (err) { setMsg(`✗ ${String(err)}`); }
    finally { setDecomposing(false); }
  };

  return (
    <>
      <TableRow className="h-9">
        <TableCell className="py-1"><HumanLight human={call.humanDetected} live /></TableCell>
        <TableCell className="py-1">
          <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-medium ${CALL_STATUS_COLOR[call.status] ?? 'border-border bg-muted text-muted-foreground'}`}>
            {call.status}
          </span>
        </TableCell>
        <TableCell className="py-1 font-mono font-semibold text-xs">{call.phoneNumber}</TableCell>
        <TableCell className="py-1 font-mono text-xs text-muted-foreground">{fmtDuration(duration)}</TableCell>
        <TableCell className="py-1">
          {call.channel ? <LiveListenToggle channel={call.channel} label={call.phoneNumber} /> : <span className="text-muted-foreground text-xs">—</span>}
        </TableCell>
        <TableCell className="py-1">
          {msg ? (
            <span className={`text-xs ${msg.startsWith('✓') ? 'text-green-600' : 'text-destructive'}`}>{msg}</span>
          ) : call.leadId && call.channel ? (
            <Button size="sm" variant="ghost" className="h-6 text-[10px] px-1.5 text-orange-600" onClick={() => setDecomposeOpen(true)}>
              <Scissors className="mr-0.5 h-2.5 w-2.5" />Decompose
            </Button>
          ) : null}
        </TableCell>
      </TableRow>

      {/* Decompose Dialog */}
      <Dialog open={decomposeOpen} onOpenChange={setDecomposeOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader><DialogTitle>Decompose Call</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">
              This will <strong>hang up the call</strong> and set the disposition for lead #{call.leadId} ({call.phoneNumber}).
            </p>
            <select value={decomposeStatus} onChange={(e) => setDecomposeStatus(e.target.value)}
              className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring">
              {DECOMPOSE_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecomposeOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={() => void handleDecompose()} disabled={decomposing}>
              <Scissors className="mr-1 h-3.5 w-3.5" />{decomposing ? 'Hanging up…' : 'Hang Up & Set'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Agent Row ────────────────────────────────────────────────────────────────

function AgentRow({ agent }: { agent: VicidialLiveAgent }) {
  const [expanded, setExpanded] = useState(false);
  const [duration, setDuration] = useState(agent.callDuration);
  const [dropping, setDropping] = useState(false);
  const [bargeOpen, setBargeOpen] = useState(false);
  const [bargeExt, setBargeExt] = useState('');
  const [decomposeOpen, setDecomposeOpen] = useState(false);
  const [decomposeStatus, setDecomposeStatus] = useState('AMD');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setDuration(agent.callDuration);
    if (agent.status !== 'INCALL') return;
    const t = setInterval(() => setDuration((d) => d + 1), 1000);
    return () => clearInterval(t);
  }, [agent.callDuration, agent.status]);

  const handleDrop = async () => {
    if (!agent.channel) return;
    setDropping(true);
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        `/api/v1/vicidial/calls/${encodeURIComponent(agent.channel)}/drop`, { method: 'POST' },
      );
      setMsg(r.success ? '✓ Dropped' : `✗ ${r.message}`);
    } catch (err) { setMsg(`✗ ${String(err)}`); }
    finally { setDropping(false); }
  };

  const handleBarge = async () => {
    try {
      const r = await apiFetch<{ success: boolean; message: string }>(
        `/api/v1/vicidial/calls/${encodeURIComponent(agent.channel)}/barge`,
        { method: 'POST', body: JSON.stringify({ extension: bargeExt }) },
      );
      setMsg(r.success ? '✓ Barge started' : `✗ ${r.message}`);
      setBargeOpen(false);
    } catch (err) { setMsg(`✗ ${String(err)}`); }
  };

  const handleDecompose = async () => {
    if (!agent.leadId || !agent.channel) return;
    try {
      await apiFetch(`/api/v1/vicidial/leads/${agent.leadId}/decompose`, {
        method: 'POST',
        body: JSON.stringify({ status: decomposeStatus, channel: agent.channel }),
      });
      setMsg(`✓ Decomposed as ${decomposeStatus}`);
      setDecomposeOpen(false);
    } catch (err) { setMsg(`✗ ${String(err)}`); }
  };

  // AI agents stay READY in ViciDial even while talking — treat "has a channel/lead"
  // as on-call so controls and the human light appear.
  const onCall = !!agent.channel || agent.leadId > 0;

  return (
    <>
      <TableRow className={`cursor-pointer h-9 group ${expanded ? 'bg-primary/5' : 'hover:bg-muted/40'}`}
        onClick={() => setExpanded((p) => !p)}>
        <TableCell className="py-1 pl-3 pr-0">
          {expanded ? <ChevronDown className="h-3.5 w-3.5 text-primary" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 group-hover:text-foreground" />}
        </TableCell>
        <TableCell className="py-1 font-mono text-xs font-semibold">{agent.user}</TableCell>
        <TableCell className="py-1 font-mono text-xs text-muted-foreground">{agent.extension}</TableCell>
        <TableCell className="py-1">
          <div className="flex items-center gap-1.5">
            <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-medium ${AGENT_STATUS_COLOR[agent.status] ?? 'border-border bg-muted text-muted-foreground'}`}>
              {agent.status}
            </span>
            {onCall && <HumanLight human={agent.humanDetected} live />}
          </div>
        </TableCell>
        <TableCell className="py-1 font-mono text-xs">{agent.callerNumber || '—'}</TableCell>
        <TableCell className="py-1 font-mono text-xs text-muted-foreground">
          {onCall ? fmtDuration(duration) : '—'}
        </TableCell>
        <TableCell className="py-1 text-right font-mono text-xs">{agent.callsToday}</TableCell>
      </TableRow>

      {expanded && (
        <TableRow className="bg-primary/5 hover:bg-primary/5 border-0">
          <TableCell colSpan={7} className="py-2 pl-10 pr-4">
            <div className="flex flex-wrap items-center gap-3">
              {msg && <span className={`text-xs font-medium ${msg.startsWith('✓') ? 'text-green-600' : 'text-destructive'}`}>{msg}</span>}
              {onCall && (
                <>
                  {agent.channel && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-muted-foreground uppercase">Live listen</span>
                      <LiveListenToggle channel={agent.channel} label={agent.user} />
                    </div>
                  )}
                  <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={() => void handleDrop()} disabled={dropping || !agent.channel}>
                    <PhoneOff className="mr-1 h-3 w-3" />{dropping ? 'Dropping…' : 'Drop Call'}
                  </Button>
                  {agent.leadId > 0 && agent.channel && (
                    <Button size="sm" variant="ghost" className="h-7 text-xs text-orange-600" onClick={() => setDecomposeOpen(true)}>
                      <Scissors className="mr-1 h-3 w-3" />Decompose
                    </Button>
                  )}
                </>
              )}
              <div className="text-[10px] text-muted-foreground ml-2">
                ch: <span className="font-mono">{agent.channel || '—'}</span>
              </div>
            </div>
          </TableCell>
        </TableRow>
      )}

      {/* Barge Dialog */}
      <Dialog open={bargeOpen} onOpenChange={setBargeOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader><DialogTitle>Listen / Barge In</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">Enter your SIP extension to join the call as a listener.</p>
            <Input placeholder="e.g. 8001" value={bargeExt} onChange={(e) => setBargeExt(e.target.value)} autoFocus />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBargeOpen(false)}>Cancel</Button>
            <Button onClick={() => void handleBarge()} disabled={!bargeExt.trim()}>
              <Headphones className="mr-1 h-3.5 w-3.5" />Connect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Decompose Dialog */}
      <Dialog open={decomposeOpen} onOpenChange={setDecomposeOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader><DialogTitle>Decompose Call</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">Set disposition for agent <strong>{agent.user}</strong>'s current call.</p>
            <select value={decomposeStatus} onChange={(e) => setDecomposeStatus(e.target.value)}
              className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring">
              {DECOMPOSE_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecomposeOpen(false)}>Cancel</Button>
            <Button onClick={() => void handleDecompose()}>
              <Scissors className="mr-1 h-3.5 w-3.5" />Set Status
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Disposition Funnel ───────────────────────────────────────────────────────

function DispositionFunnel({ campaignId }: { campaignId?: string }) {
  const [from, setFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [stats, setStats] = useState<DispositionStat[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from, to });
      if (campaignId) params.set('campaignId', campaignId);
      const data = await apiFetch<DispositionStat[]>(`/api/v1/vicidial/stats/dispositions?${params}`);
      setStats(Array.isArray(data) ? data : []);
    } catch { setStats([]); }
    finally { setLoading(false); }
  }, [from, to, campaignId]);

  useEffect(() => { void load(); }, [load]);

  const total = stats.reduce((s, r) => s + r.count, 0);

  const COLORS: Record<string, string> = {
    AMD: 'bg-orange-400', WR: 'bg-red-400', NA: 'bg-slate-400',
    NI: 'bg-slate-500', SALE: 'bg-green-500', DROP: 'bg-slate-300',
    XFER: 'bg-green-400', DNC: 'bg-red-600', IVR: 'bg-amber-400',
    NEW: 'bg-blue-400', INCALL: 'bg-green-300', CALLBK: 'bg-purple-400',
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-muted-foreground">From</label>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)}
          className="h-7 rounded border border-input bg-background px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring" />
        <label className="text-xs text-muted-foreground">To</label>
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)}
          className="h-7 rounded border border-input bg-background px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring" />
        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void load()} disabled={loading}>
          {loading ? <RefreshCw className="h-3 w-3 animate-spin" /> : 'Load'}
        </Button>
        {total > 0 && <span className="text-xs text-muted-foreground ml-auto">{total.toLocaleString()} calls</span>}
      </div>
      {stats.length === 0 && !loading && (
        <p className="text-xs text-muted-foreground italic">No disposition data for selected range.</p>
      )}
      <div className="space-y-1.5">
        {stats.map((s) => (
          <div key={s.status} className="flex items-center gap-2">
            <span className="text-[10px] font-mono w-14 text-right text-muted-foreground">{s.status}</span>
            <div className="flex-1 bg-muted rounded-full h-3 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${COLORS[s.status] ?? 'bg-primary'}`}
                style={{ width: total > 0 ? `${Math.round((s.count / total) * 100)}%` : '0%' }}
              />
            </div>
            <span className="text-[11px] font-semibold w-10 text-right">{s.count.toLocaleString()}</span>
            <span className="text-[10px] text-muted-foreground w-8 text-right">
              {total > 0 ? `${Math.round((s.count / total) * 100)}%` : ''}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Main RealtimeMonitor ─────────────────────────────────────────────────────

interface RealtimeMonitorProps {
  campaignId?: string;
  campaigns: ViciCampaign[];
  onCampaignChange?: (id: string) => void;
}

export function RealtimeMonitor({ campaignId, campaigns, onCampaignChange }: RealtimeMonitorProps) {
  const { data, loading, refreshing, error, lastUpdated, refresh } = useRealtime(campaignId);
  const [amdMode, setAmdMode] = useState<'ACTIVE' | 'DISABLED' | 'CUSTOM'>('ACTIVE');
  const [dialRatio, setDialRatio] = useState(data.dialRatio || 1);
  const [savingRatio, setSavingRatio] = useState(false);
  const [savingAmd, setSavingAmd] = useState(false);
  const [controlMsg, setControlMsg] = useState<string | null>(null);

  // Sync dial ratio from live data
  useEffect(() => { if (data.dialRatio) setDialRatio(data.dialRatio); }, [data.dialRatio]);

  const handleRatioChange = async (ratio: number) => {
    if (!campaignId) return;
    setSavingRatio(true); setControlMsg(null);
    try {
      await apiFetch(`/api/v1/vicidial/campaigns/${campaignId}/ratio`, {
        method: 'POST', body: JSON.stringify({ ratio }),
      });
      setDialRatio(ratio);
      setControlMsg(`✓ Ratio set to ${ratio}`);
    } catch (err) { setControlMsg(`✗ ${resolveApiErrorMessage(err, {})}`); }
    finally { setSavingRatio(false); }
  };

  const handleAmdMode = async (mode: 'ACTIVE' | 'DISABLED' | 'CUSTOM') => {
    if (!campaignId) return;
    setSavingAmd(true); setControlMsg(null);
    try {
      await apiFetch(`/api/v1/vicidial/campaigns/${campaignId}/amd-mode`, {
        method: 'POST', body: JSON.stringify({ mode }),
      });
      setAmdMode(mode);
      setControlMsg(`✓ AMD mode: ${mode}`);
    } catch (err) { setControlMsg(`✗ ${resolveApiErrorMessage(err, {})}`); }
    finally { setSavingAmd(false); }
  };

  const statChips = [
    { label: 'Agents Alive', value: data.agentsAlive, icon: Users, color: 'text-green-600', bg: 'bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800' },
    { label: 'On Call',      value: data.activeCalls.length, icon: PhoneCall, color: 'text-blue-600', bg: 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800' },
    { label: 'Ringing',      value: data.callsRinging, icon: Phone, color: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800' },
    { label: 'Live',         value: data.callsLive,    icon: Activity, color: 'text-emerald-600', bg: 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800' },
    { label: 'Hopper',       value: data.hopperCount,  icon: List, color: 'text-slate-600', bg: 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700' },
    { label: 'Dialed Today', value: data.dialedToday,  icon: BarChart3, color: 'text-indigo-600', bg: 'bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800' },
  ];

  return (
    <div className="space-y-4">
      {/* Stats Bar */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {statChips.map(({ label, value, icon: Icon, color, bg }) => (
          <div key={label} className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${bg}`}>
            <Icon className={`h-4 w-4 flex-shrink-0 ${color}`} />
            <div className="min-w-0">
              <p className={`text-xl font-bold leading-none ${color}`}>{value}</p>
              <p className="text-[9px] text-muted-foreground mt-0.5 truncate">{label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Controls Row */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border/60 bg-muted/30 px-3 py-2">
        {/* Campaign selector */}
        {campaigns.length > 0 && (
          <div className="flex items-center gap-1.5">
            <label className="text-xs font-medium text-muted-foreground">Campaign</label>
            <select
              value={campaignId ?? ''}
              onChange={(e) => onCampaignChange?.(e.target.value)}
              className="h-7 rounded border border-input bg-background px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
            >
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.id})</option>)}
            </select>
          </div>
        )}

        {/* AMD Mode */}
        <div className="flex items-center gap-1.5">
          <label className="text-xs font-medium text-muted-foreground">AMD Mode</label>
          <select
            value={amdMode}
            onChange={(e) => void handleAmdMode(e.target.value as 'ACTIVE' | 'DISABLED' | 'CUSTOM')}
            disabled={savingAmd || !campaignId}
            className="h-7 rounded border border-input bg-background px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
          >
            <option value="ACTIVE">DECOMPOSITION ACTIVE</option>
            <option value="DISABLED">DECOM DISABLE</option>
            <option value="CUSTOM">CUSTOM DECOM</option>
          </select>
        </div>

        {/* Dial Ratio */}
        <div className="flex items-center gap-1.5">
          <label className="text-xs font-medium text-muted-foreground">Dial Ratio</label>
          <select
            value={dialRatio}
            onChange={(e) => void handleRatioChange(Number(e.target.value))}
            disabled={savingRatio || !campaignId}
            className="h-7 rounded border border-input bg-background px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
          >
            {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
              <option key={v} value={v}>{v}{v === 1 ? ' (1:1)' : ''}</option>
            ))}
          </select>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {controlMsg && (
            <span className={`text-xs font-medium ${controlMsg.startsWith('✓') ? 'text-green-600' : 'text-destructive'}`}>
              {controlMsg}
            </span>
          )}
          {error && (
            <span className="flex items-center gap-1 text-xs text-amber-600">
              <AlertTriangle className="h-3 w-3" />ViciDial unreachable
            </span>
          )}
          {lastUpdated && (
            <span className="text-[10px] text-muted-foreground">
              {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          )}
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => void refresh()} disabled={loading || refreshing}>
            <RefreshCw className={`h-3.5 w-3.5 ${(loading || refreshing) ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Active Calls */}
      {data.activeCalls.length > 0 && (
        <Card className="border-border/60">
          <CardHeader className="py-2 px-4">
            <CardTitle className="text-sm flex items-center gap-2">
              <Phone className="h-3.5 w-3.5 text-amber-500" />
              Active Calls ({data.activeCalls.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table className="text-xs [&_tr]:border-border/40">
              <TableHeader>
                <TableRow className="bg-muted/60 hover:bg-muted/60">
                  <TableHead className="py-1 text-[10px] font-bold uppercase" title="Green = human connected">Human</TableHead>
                  <TableHead className="py-1 text-[10px] font-bold uppercase">Status</TableHead>
                  <TableHead className="py-1 text-[10px] font-bold uppercase">Phone</TableHead>
                  <TableHead className="py-1 text-[10px] font-bold uppercase">Duration</TableHead>
                  <TableHead className="py-1 text-[10px] font-bold uppercase">Listen</TableHead>
                  <TableHead className="py-1 text-[10px] font-bold uppercase">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.activeCalls.map((call) => <ActiveCallRow key={call.callId} call={call} />)}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Live Agent Grid */}
      <Card className="border-border/60">
        <CardHeader className="py-2 px-4">
          <CardTitle className="text-sm flex items-center gap-2">
            <Users className="h-3.5 w-3.5 text-blue-500" />
            Live Agents ({data.agents.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-4 space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
          ) : data.agents.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No agents logged in.</p>
          ) : (
            <Table className="text-xs [&_tr]:border-border/40">
              <TableHeader>
                <TableRow className="bg-muted/60 hover:bg-muted/60">
                  <TableHead className="w-8 py-1" />
                  <TableHead className="py-1 text-[10px] font-bold uppercase">User</TableHead>
                  <TableHead className="py-1 text-[10px] font-bold uppercase">Extension</TableHead>
                  <TableHead className="py-1 text-[10px] font-bold uppercase">Status</TableHead>
                  <TableHead className="py-1 text-[10px] font-bold uppercase">Caller</TableHead>
                  <TableHead className="py-1 text-[10px] font-bold uppercase">Duration</TableHead>
                  <TableHead className="py-1 text-[10px] font-bold uppercase text-right">Calls Today</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.agents.map((agent) => <AgentRow key={agent.user + agent.extension} agent={agent} />)}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Disposition Funnel */}
      <Card className="border-border/60">
        <CardHeader className="py-2 px-4">
          <CardTitle className="text-sm flex items-center gap-2">
            <BarChart3 className="h-3.5 w-3.5 text-indigo-500" />
            Disposition Funnel
          </CardTitle>
        </CardHeader>
        <CardContent className="pb-4">
          <DispositionFunnel campaignId={campaignId} />
        </CardContent>
      </Card>
    </div>
  );
}
