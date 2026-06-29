'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Phone, PhoneCall, RefreshCw, Users, Activity, CheckCircle, XCircle,
  User, Bot, PhoneIncoming, PhoneMissed, PhoneOff, Plus, Trash2,
  ToggleLeft, ToggleRight, Power,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';

interface VicidialCampaign { id: string; name: string; active: boolean; dialMethod: string; callerId: string; hopper: number; callsToday: number; agents: number; }
interface VicidialAgent { user: string; fullName: string; campaignId: string; status: string; callsToday: number; loginTime: string | null; }
interface VicidialUser { user: string; fullName: string; userLevel: string; active: boolean; campaignId: string; email: string; phone: string; }
interface VicidialStatus { connected: boolean; mysqlConnected: boolean; serverUrl: string; agents: number; activeCalls: number; campaignCount: number; }
interface LiveCall { phone: string; status: string; campaign: string; uniqueid: string; }
interface LiveCallsData { callsRinging: number; callsActive: number; calls: LiveCall[]; }
interface CallStats { voicemail: number; human: number; ivr: number; noAnswer: number; busy: number; total: number; raw: Record<string, number>; }

type Tab = 'live' | 'campaigns' | 'calls' | 'detections' | 'agents' | 'users';

const AGENT_BADGE: Record<string, string> = {
  INCALL: 'bg-green-500/15 text-green-700 border-green-300 dark:text-green-400',
  READY: 'bg-blue-500/15 text-blue-700 border-blue-300 dark:text-blue-400',
  PAUSED: 'bg-yellow-500/15 text-yellow-700 border-yellow-300 dark:text-yellow-400',
  DEAD: 'bg-red-500/15 text-red-700 border-red-300 dark:text-red-400',
};
const CALL_BADGE: Record<string, string> = {
  RINGING: 'bg-yellow-500/15 text-yellow-700 border-yellow-300',
  LIVE: 'bg-green-500/15 text-green-700 border-green-300',
};

export default function VicidialPage() {
  const [status, setStatus] = useState<VicidialStatus | null>(null);
  const [campaigns, setCampaigns] = useState<VicidialCampaign[]>([]);
  const [agents, setAgents] = useState<VicidialAgent[]>([]);
  const [users, setUsers] = useState<VicidialUser[]>([]);
  const [liveCalls, setLiveCalls] = useState<LiveCallsData>({ callsRinging: 0, callsActive: 0, calls: [] });
  const [callStats, setCallStats] = useState<CallStats>({ voicemail: 0, human: 0, ivr: 0, noAnswer: 0, busy: 0, total: 0, raw: {} });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('live');
  const [toggling, setToggling] = useState<Record<string, boolean>>({});

  // Manual dial state
  const [dialOpen, setDialOpen] = useState(false);
  const [dialPhone, setDialPhone] = useState('');
  const [dialCampaign, setDialCampaign] = useState('');
  const [dialLoading, setDialLoading] = useState(false);
  const [dialResult, setDialResult] = useState<string | null>(null);

  // Add user state
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [newUser, setNewUser] = useState({ user: '', pass: '', fullName: '', userLevel: '1', campaignId: '', email: '' });
  const [addUserLoading, setAddUserLoading] = useState(false);
  const [addUserResult, setAddUserResult] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [s, c, a, u, lc, cs] = await Promise.allSettled([
      apiFetch<VicidialStatus>('/api/v1/vicidial/status'),
      apiFetch<VicidialCampaign[]>('/api/v1/vicidial/campaigns'),
      apiFetch<VicidialAgent[]>('/api/v1/vicidial/agents'),
      apiFetch<VicidialUser[]>('/api/v1/vicidial/users'),
      apiFetch<LiveCallsData>('/api/v1/vicidial/live-calls'),
      apiFetch<CallStats>('/api/v1/vicidial/stats'),
    ]);
    if (s.status === 'fulfilled') setStatus(s.value);
    if (c.status === 'fulfilled') setCampaigns(Array.isArray(c.value) ? c.value : []);
    if (a.status === 'fulfilled') setAgents(Array.isArray(a.value) ? a.value : []);
    if (u.status === 'fulfilled') setUsers(Array.isArray(u.value) ? u.value : []);
    if (lc.status === 'fulfilled') setLiveCalls(lc.value ?? { callsRinging: 0, callsActive: 0, calls: [] });
    if (cs.status === 'fulfilled') setCallStats(cs.value ?? { voicemail: 0, human: 0, ivr: 0, noAnswer: 0, busy: 0, total: 0, raw: {} });
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
    const id = setInterval(() => void loadAll(), 5000);
    return () => clearInterval(id);
  }, [loadAll]);

  const toggleCampaign = async (id: string, current: boolean) => {
    setToggling((p) => ({ ...p, [id]: true }));
    try {
      await apiFetch(`/api/v1/vicidial/campaigns/${id}/toggle`, { method: 'POST', body: JSON.stringify({ active: !current }) });
      setCampaigns((p) => p.map((c) => c.id === id ? { ...c, active: !current } : c));
    } catch { /* ignore */ }
    setToggling((p) => ({ ...p, [id]: false }));
  };

  const toggleUser = async (user: string, current: boolean) => {
    const key = `u-${user}`;
    setToggling((p) => ({ ...p, [key]: true }));
    try {
      await apiFetch(`/api/v1/vicidial/users/${user}/toggle`, { method: 'POST', body: JSON.stringify({ active: !current }) });
      setUsers((p) => p.map((u) => u.user === user ? { ...u, active: !current } : u));
    } catch { /* ignore */ }
    setToggling((p) => ({ ...p, [key]: false }));
  };

  const removeUser = async (user: string) => {
    if (!confirm(`Remove ViciDial user "${user}"?`)) return;
    try {
      await apiFetch(`/api/v1/vicidial/users/${user}`, { method: 'DELETE' });
      setUsers((p) => p.filter((u) => u.user !== user));
    } catch { /* ignore */ }
  };

  const submitDial = async () => {
    if (!dialPhone.trim()) return;
    setDialLoading(true); setDialResult(null);
    try {
      const r = await apiFetch<{ success: boolean; message: string }>('/api/v1/vicidial/dial', { method: 'POST', body: JSON.stringify({ phone: dialPhone.trim(), campaignId: dialCampaign }) });
      setDialResult(r.success ? `✓ ${r.message}` : `✗ ${r.message}`);
    } catch (e) { setDialResult(`✗ ${String(e)}`); }
    finally { setDialLoading(false); }
  };

  const submitAddUser = async () => {
    if (!newUser.user || !newUser.pass || !newUser.fullName) return;
    setAddUserLoading(true); setAddUserResult(null);
    try {
      const r = await apiFetch<{ success: boolean; message?: string }>('/api/v1/vicidial/users', { method: 'POST', body: JSON.stringify(newUser) });
      if (r.success) { setAddUserResult('✓ User created'); setTimeout(() => { setAddUserOpen(false); void loadAll(); }, 1000); }
      else setAddUserResult(`✗ ${r.message ?? 'Failed'}`);
    } catch (e) { setAddUserResult(`✗ ${String(e)}`); }
    finally { setAddUserLoading(false); }
  };

  const openDial = (cid?: string) => { setDialPhone(''); setDialCampaign(cid ?? campaigns[0]?.id ?? ''); setDialResult(null); setDialOpen(true); };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'live', label: '⚡ Live' },
    { id: 'campaigns', label: `Campaigns (${campaigns.length})` },
    { id: 'calls', label: `Live Calls (${liveCalls.callsRinging + liveCalls.callsActive})` },
    { id: 'detections', label: 'Detections' },
    { id: 'agents', label: `Agents (${agents.length})` },
    { id: 'users', label: `Users (${users.length})` },
  ];

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">ViciDial Monitor</h1>
          <p className="text-sm text-muted-foreground">Real-time calling monitor — auto-refreshes every 5 s</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border font-medium ${status?.mysqlConnected ? 'border-green-400 text-green-700 bg-green-50 dark:bg-green-950/40' : 'border-red-400 text-red-700 bg-red-50 dark:bg-red-950/40'}`}>
            {status?.mysqlConnected ? <CheckCircle className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
            MySQL {status ? (status.mysqlConnected ? 'Connected' : 'Offline') : '…'}
          </span>
          <Button variant="outline" size="sm" onClick={() => openDial()}>
            <PhoneCall className="mr-2 h-4 w-4" />Manual Dial
          </Button>
          <Button variant="ghost" size="icon" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex flex-wrap gap-1 rounded-lg border border-border/60 bg-muted/40 p-1 w-fit">
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${tab === id ? 'bg-primary text-primary-foreground shadow-sm' : 'hover:bg-muted text-muted-foreground'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ── LIVE TAB ── */}
      {tab === 'live' && (
        <div className="space-y-5">
          {/* Real-time counters */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Campaigns ON', value: campaigns.filter((c) => c.active).length, Icon: Power, color: 'text-green-500' },
              { label: 'Agents Active', value: agents.filter((a) => ['INCALL', 'READY'].includes(a.status)).length, Icon: Users, color: 'text-blue-500' },
              { label: 'Calls Active', value: liveCalls.callsActive, Icon: Activity, color: 'text-purple-500' },
              { label: 'Calls Ringing', value: liveCalls.callsRinging, Icon: PhoneIncoming, color: 'text-yellow-500' },
            ].map(({ label, value, Icon, color }) => (
              <Card key={label} className="border-border/60">
                <CardContent className="pt-5 pb-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs text-muted-foreground">{label}</p>
                      {loading && !status ? <Skeleton className="mt-1 h-8 w-12" /> : <p className="text-3xl font-bold mt-0.5">{value}</p>}
                    </div>
                    <Icon className={`h-8 w-8 ${color} opacity-60 mt-0.5`} />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Today's results */}
          <div>
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">Today's Results</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Human Answered', value: callStats.human, Icon: User, color: 'text-green-500' },
                { label: 'AMD / Voicemail', value: callStats.voicemail, Icon: Bot, color: 'text-red-500' },
                { label: 'IVR Detected', value: callStats.ivr, Icon: PhoneOff, color: 'text-orange-500' },
                { label: 'No Answer', value: callStats.noAnswer, Icon: PhoneMissed, color: 'text-muted-foreground' },
              ].map(({ label, value, Icon, color }) => (
                <Card key={label} className="border-border/60">
                  <CardContent className="pt-5 pb-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-xs text-muted-foreground">{label}</p>
                        {loading ? <Skeleton className="mt-1 h-8 w-12" /> : <p className="text-3xl font-bold mt-0.5">{value}</p>}
                      </div>
                      <Icon className={`h-8 w-8 ${color} opacity-60 mt-0.5`} />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
            {callStats.total > 0 && <p className="text-xs text-muted-foreground mt-1.5">Total dials today: {callStats.total}</p>}
          </div>

          {/* Campaign status pills */}
          {campaigns.length > 0 && (
            <Card className="border-border/60">
              <CardHeader className="pb-2"><CardTitle className="text-sm">Campaign Status</CardTitle></CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {campaigns.map((c) => (
                    <div
                      key={c.id}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium cursor-pointer transition-colors ${c.active ? 'border-green-400 bg-green-50 text-green-700 dark:bg-green-950/40 hover:bg-green-100' : 'border-border bg-muted text-muted-foreground hover:bg-accent'}`}
                      onClick={() => void toggleCampaign(c.id, c.active)}
                      title={c.active ? 'Click to turn OFF' : 'Click to turn ON'}
                    >
                      <span className={`h-2 w-2 rounded-full ${c.active ? 'bg-green-500 animate-pulse' : 'bg-gray-400'}`} />
                      {c.name} · {c.agents} agents
                      {toggling[c.id] && <RefreshCw className="h-3 w-3 animate-spin" />}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* ── CAMPAIGNS TAB ── */}
      {tab === 'campaigns' && (
        <Card className="border-border/60">
          <CardHeader><CardTitle>Campaigns</CardTitle></CardHeader>
          <CardContent>
            {loading && !campaigns.length ? <Skels /> : !campaigns.length ? <Empty m="No campaigns found. ViciDial may be offline." /> : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>ID</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>ON / OFF</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Caller ID</TableHead>
                    <TableHead>Agents</TableHead>
                    <TableHead className="text-right">Calls Today</TableHead>
                    <TableHead />
                  </TableRow></TableHeader>
                  <TableBody>
                    {campaigns.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="font-mono text-sm font-semibold">{c.id}</TableCell>
                        <TableCell className="font-medium">{c.name}</TableCell>
                        <TableCell>
                          <button
                            onClick={() => void toggleCampaign(c.id, c.active)}
                            disabled={toggling[c.id]}
                            title={c.active ? 'Click to turn OFF' : 'Click to turn ON'}
                            className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border transition-all ${c.active ? 'border-green-400 bg-green-50 text-green-700 dark:bg-green-950/40 hover:opacity-80' : 'border-border bg-muted text-muted-foreground hover:bg-accent'}`}
                          >
                            {toggling[c.id]
                              ? <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                              : c.active ? <ToggleRight className="h-4 w-4" /> : <ToggleLeft className="h-4 w-4" />}
                            {c.active ? 'ON' : 'OFF'}
                          </button>
                        </TableCell>
                        <TableCell className="text-sm">{c.dialMethod}</TableCell>
                        <TableCell className="font-mono text-sm">{c.callerId || '—'}</TableCell>
                        <TableCell className="text-sm">{c.agents}</TableCell>
                        <TableCell className="text-right text-sm">{c.callsToday}</TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant="outline" onClick={() => openDial(c.id)}>
                            <PhoneCall className="mr-1 h-3 w-3" />Dial
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── LIVE CALLS TAB ── */}
      {tab === 'calls' && (
        <Card className="border-border/60">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Live Calls</CardTitle>
              <div className="flex gap-2">
                <Badge variant="outline" className="bg-yellow-50 text-yellow-700 border-yellow-400 dark:bg-yellow-950/40">
                  <PhoneIncoming className="mr-1 h-3 w-3" />{liveCalls.callsRinging} Ringing
                </Badge>
                <Badge variant="outline" className="bg-green-50 text-green-700 border-green-400 dark:bg-green-950/40">
                  <Phone className="mr-1 h-3 w-3" />{liveCalls.callsActive} Active
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {loading && !liveCalls.calls.length ? <Skels /> : liveCalls.calls.length === 0 ? (
              <Empty m="No live calls at the moment." />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Phone Number</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Call ID</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {liveCalls.calls.map((c, i) => (
                      <TableRow key={c.uniqueid || i}>
                        <TableCell className="font-mono font-semibold">{c.phone}</TableCell>
                        <TableCell>
                          <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border ${CALL_BADGE[c.status] ?? 'bg-muted text-muted-foreground border-border'}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${c.status === 'RINGING' ? 'bg-yellow-500 animate-pulse' : 'bg-green-500'}`} />
                            {c.status}
                          </span>
                        </TableCell>
                        <TableCell className="font-mono text-sm">{c.campaign || '—'}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{c.uniqueid || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── DETECTIONS TAB ── */}
      {tab === 'detections' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              { label: 'Human Answered', value: callStats.human, desc: 'Real person picked up', cls: 'border-green-400 bg-green-50 dark:bg-green-950/30', txt: 'text-green-700 dark:text-green-400' },
              { label: 'AMD / Voicemail', value: callStats.voicemail, desc: 'Detected by AMD — hung up automatically', cls: 'border-red-400 bg-red-50 dark:bg-red-950/30', txt: 'text-red-700 dark:text-red-400' },
              { label: 'IVR Detected', value: callStats.ivr, desc: 'IVR keyword matched — hung up automatically', cls: 'border-orange-400 bg-orange-50 dark:bg-orange-950/30', txt: 'text-orange-700 dark:text-orange-400' },
              { label: 'No Answer', value: callStats.noAnswer, desc: 'Ring timeout or line unavailable', cls: 'border-border bg-muted', txt: 'text-muted-foreground' },
              { label: 'Busy', value: callStats.busy, desc: 'Line busy signal', cls: 'border-yellow-400 bg-yellow-50 dark:bg-yellow-950/30', txt: 'text-yellow-700 dark:text-yellow-400' },
              { label: 'Total Today', value: callStats.total, desc: 'All dials since midnight', cls: 'border-blue-400 bg-blue-50 dark:bg-blue-950/30', txt: 'text-blue-700 dark:text-blue-400' },
            ].map(({ label, value, desc, cls, txt }) => (
              <Card key={label} className={`border-2 ${cls}`}>
                <CardContent className="pt-5 pb-4">
                  <p className={`text-4xl font-bold ${txt}`}>{loading ? '—' : value}</p>
                  <p className="text-sm font-semibold mt-1">{label}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          {Object.keys(callStats.raw).length > 0 && (
            <Card className="border-border/60">
              <CardHeader><CardTitle className="text-sm">All ViciDial Disposition Codes Today</CardTitle></CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(callStats.raw).sort(([, a], [, b]) => b - a).map(([code, count]) => (
                    <span key={code} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted text-xs border border-border/60">
                      <span className="font-mono font-semibold">{code}</span>
                      <span className="text-muted-foreground">→ {count}</span>
                    </span>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* ── AGENTS TAB ── */}
      {tab === 'agents' && (
        <Card className="border-border/60">
          <CardHeader><CardTitle>Live Agents</CardTitle></CardHeader>
          <CardContent>
            {loading && !agents.length ? <Skels /> : !agents.length ? <Empty m="No live agents. ViciDial may be offline." /> : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Calls Today</TableHead>
                    <TableHead>Login Time</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {agents.map((a) => (
                      <TableRow key={a.user}>
                        <TableCell className="font-mono text-sm">{a.user}</TableCell>
                        <TableCell className="font-medium">{a.fullName}</TableCell>
                        <TableCell className="font-mono text-sm">{a.campaignId || '—'}</TableCell>
                        <TableCell>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${AGENT_BADGE[a.status] ?? 'bg-muted text-muted-foreground border-border'}`}>
                            {a.status}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">{a.callsToday}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {a.loginTime ? new Date(a.loginTime).toLocaleTimeString() : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── USERS TAB ── */}
      {tab === 'users' && (
        <Card className="border-border/60">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>ViciDial Users</CardTitle>
              <Button size="sm" onClick={() => { setNewUser({ user: '', pass: '', fullName: '', userLevel: '1', campaignId: '', email: '' }); setAddUserResult(null); setAddUserOpen(true); }}>
                <Plus className="mr-1.5 h-4 w-4" />Add User
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {loading && !users.length ? <Skels /> : !users.length ? <Empty m="No ViciDial users found." /> : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Level</TableHead>
                    <TableHead>ON / OFF</TableHead>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead />
                  </TableRow></TableHeader>
                  <TableBody>
                    {users.map((u) => (
                      <TableRow key={u.user}>
                        <TableCell className="font-mono text-sm font-semibold">{u.user}</TableCell>
                        <TableCell className="font-medium">{u.fullName}</TableCell>
                        <TableCell><Badge variant="outline">L{u.userLevel}</Badge></TableCell>
                        <TableCell>
                          <button
                            onClick={() => void toggleUser(u.user, u.active)}
                            disabled={toggling[`u-${u.user}`]}
                            className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border transition-all ${u.active ? 'border-green-400 bg-green-50 text-green-700 dark:bg-green-950/40 hover:opacity-80' : 'border-border bg-muted text-muted-foreground hover:bg-accent'}`}
                          >
                            {toggling[`u-${u.user}`]
                              ? <RefreshCw className="h-3 w-3 animate-spin" />
                              : u.active ? <ToggleRight className="h-4 w-4" /> : <ToggleLeft className="h-4 w-4" />}
                            {u.active ? 'Active' : 'Inactive'}
                          </button>
                        </TableCell>
                        <TableCell className="font-mono text-sm">{u.campaignId || '—'}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{u.email || '—'}</TableCell>
                        <TableCell className="font-mono text-sm">{u.phone || '—'}</TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => void removeUser(u.user)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Manual Dial Dialog ── */}
      <Dialog open={dialOpen} onOpenChange={setDialOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Manual Dial via ViciDial</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <label className="text-sm font-medium">Phone Number</label>
              <Input placeholder="+12125551234" value={dialPhone} onChange={(e) => setDialPhone(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void submitDial(); }} />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Campaign</label>
              <select className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={dialCampaign} onChange={(e) => setDialCampaign(e.target.value)}>
                {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.id})</option>)}
                {!campaigns.length && <option value="">No campaigns</option>}
              </select>
            </div>
            {dialResult && <p className={`text-sm ${dialResult.startsWith('✓') ? 'text-green-600' : 'text-destructive'}`}>{dialResult}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialOpen(false)}>Cancel</Button>
            <Button disabled={dialLoading || !dialPhone.trim()} onClick={() => void submitDial()}>
              {dialLoading ? 'Dialing…' : <><PhoneCall className="mr-2 h-4 w-4" />Dial</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Add User Dialog ── */}
      <Dialog open={addUserOpen} onOpenChange={setAddUserOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add ViciDial User</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            {([
              { label: 'Username *', key: 'user', placeholder: 'agent1' },
              { label: 'Password *', key: 'pass', placeholder: '••••••••', type: 'password' },
              { label: 'Full Name *', key: 'fullName', placeholder: 'John Smith' },
              { label: 'Email', key: 'email', placeholder: 'agent@example.com' },
              { label: 'Campaign ID', key: 'campaignId', placeholder: 'AI_CAMP' },
            ] as Array<{ label: string; key: keyof typeof newUser; placeholder: string; type?: string }>).map(({ label, key, placeholder, type }) => (
              <div key={String(key)} className="space-y-1">
                <label className="text-sm font-medium">{label}</label>
                <Input type={type ?? 'text'} placeholder={placeholder} value={newUser[key]} onChange={(e) => setNewUser((p) => ({ ...p, [key]: e.target.value }))} />
              </div>
            ))}
            <div className="space-y-1">
              <label className="text-sm font-medium">User Level</label>
              <select className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={newUser.userLevel} onChange={(e) => setNewUser((p) => ({ ...p, userLevel: e.target.value }))}>
                <option value="1">1 — Agent</option>
                <option value="7">7 — Manager</option>
                <option value="9">9 — Admin</option>
              </select>
            </div>
            {addUserResult && <p className={`text-sm ${addUserResult.startsWith('✓') ? 'text-green-600' : 'text-destructive'}`}>{addUserResult}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddUserOpen(false)}>Cancel</Button>
            <Button disabled={addUserLoading || !newUser.user || !newUser.pass || !newUser.fullName} onClick={() => void submitAddUser()}>
              {addUserLoading ? 'Creating…' : <><Plus className="mr-2 h-4 w-4" />Create User</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}

function Skels() {
  return <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>;
}
function Empty({ m }: { m: string }) {
  return <p className="py-10 text-center text-sm text-muted-foreground">{m}</p>;
}
