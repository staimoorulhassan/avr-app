'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Phone, PhoneCall, RefreshCw, Users, Activity, CheckCircle, XCircle, User } from 'lucide-react';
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

const AGENT_BADGE: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = { INCALL: 'default', READY: 'secondary', PAUSED: 'outline', DEAD: 'destructive' };
type Section = 'campaigns' | 'agents' | 'users';

export default function VicidialPage() {
  const [status, setStatus] = useState<VicidialStatus | null>(null);
  const [campaigns, setCampaigns] = useState<VicidialCampaign[]>([]);
  const [agents, setAgents] = useState<VicidialAgent[]>([]);
  const [users, setUsers] = useState<VicidialUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState<Section>('campaigns');
  const [dialOpen, setDialOpen] = useState(false);
  const [dialPhone, setDialPhone] = useState('');
  const [dialCampaign, setDialCampaign] = useState('');
  const [dialLoading, setDialLoading] = useState(false);
  const [dialResult, setDialResult] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, c, a, u] = await Promise.allSettled([
        apiFetch<VicidialStatus>('/api/v1/vicidial/status'),
        apiFetch<VicidialCampaign[]>('/api/v1/vicidial/campaigns'),
        apiFetch<VicidialAgent[]>('/api/v1/vicidial/agents'),
        apiFetch<VicidialUser[]>('/api/v1/vicidial/users'),
      ]);
      if (s.status === 'fulfilled') setStatus(s.value);
      if (c.status === 'fulfilled') setCampaigns(Array.isArray(c.value) ? c.value : []);
      if (a.status === 'fulfilled') setAgents(Array.isArray(a.value) ? a.value : []);
      if (u.status === 'fulfilled') setUsers(Array.isArray(u.value) ? u.value : []);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    void loadAll();
    const id = setInterval(() => void loadAll(), 15000);
    return () => clearInterval(id);
  }, [loadAll]);

  const openDial = (cid?: string) => { setDialPhone(''); setDialCampaign(cid ?? campaigns[0]?.id ?? 'ACS1'); setDialResult(null); setDialOpen(true); };

  const submitDial = async () => {
    if (!dialPhone.trim()) return;
    setDialLoading(true); setDialResult(null);
    try {
      const res = await apiFetch<{ success: boolean; message: string }>('/api/v1/vicidial/dial', { method: 'POST', body: JSON.stringify({ phone: dialPhone.trim(), campaignId: dialCampaign }) });
      setDialResult(res.success ? `✓ ${res.message}` : `✗ ${res.message}`);
    } catch (err) { setDialResult(`✗ ${String(err)}`); }
    finally { setDialLoading(false); }
  };

  const nb = (s: Section) => `px-4 py-2 text-sm font-medium rounded-md transition-colors ${section === s ? 'bg-primary text-primary-foreground' : 'hover:bg-muted text-muted-foreground'}`;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight">ViciDial</h1><p className="text-sm text-muted-foreground">Campaigns, live agents, and users from ViciDial.</p></div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => openDial()}><PhoneCall className="mr-2 h-4 w-4" /> Manual Dial</Button>
          <Button variant="ghost" size="icon" onClick={loadAll} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { Icon: status?.mysqlConnected ? CheckCircle : XCircle, cls: status?.mysqlConnected ? 'text-green-500' : 'text-red-500', label: 'MySQL', val: status ? (status.mysqlConnected ? 'Connected' : 'Offline') : '—' },
          { Icon: Activity, cls: 'text-blue-500', label: 'Active Calls', val: status ? String(status.activeCalls) : '—' },
          { Icon: Users, cls: 'text-purple-500', label: 'Live Agents', val: status ? String(status.agents) : '—' },
          { Icon: Phone, cls: 'text-orange-500', label: 'Campaigns', val: status ? String(status.campaignCount) : '—' },
        ].map(({ Icon, cls, label, val }) => (
          <Card key={label} className="border-border/60"><CardContent className="flex items-center gap-3 pt-4"><Icon className={`h-5 w-5 ${cls}`} /><div><p className="text-xs text-muted-foreground">{label}</p>{loading && !status ? <Skeleton className="mt-1 h-5 w-12" /> : <p className="text-sm font-semibold">{val}</p>}</div></CardContent></Card>
        ))}
      </div>

      <div className="flex gap-1 rounded-lg border border-border/60 bg-muted/40 p-1 w-fit">
        <button className={nb('campaigns')} onClick={() => setSection('campaigns')}><Phone className="mr-1.5 inline h-3 w-3" />Campaigns ({campaigns.length})</button>
        <button className={nb('agents')} onClick={() => setSection('agents')}><Activity className="mr-1.5 inline h-3 w-3" />Live Agents ({agents.length})</button>
        <button className={nb('users')} onClick={() => setSection('users')}><User className="mr-1.5 inline h-3 w-3" />Users ({users.length})</button>
      </div>

      {section === 'campaigns' && (
        <Card className="border-border/60"><CardHeader><CardTitle>ViciDial Campaigns</CardTitle></CardHeader><CardContent>
          {loading && !campaigns.length ? <Skels /> : !campaigns.length ? <Empty m="No campaigns found. ViciDial may be offline." /> : (
            <div className="overflow-x-auto"><Table><TableHeader><TableRow>
              <TableHead>ID</TableHead><TableHead>Name</TableHead><TableHead>Status</TableHead><TableHead>Method</TableHead><TableHead>Caller ID</TableHead><TableHead className="text-right">Agents/Calls</TableHead><TableHead />
            </TableRow></TableHeader><TableBody>
              {campaigns.map(c => <TableRow key={c.id}>
                <TableCell className="font-mono text-sm font-semibold">{c.id}</TableCell>
                <TableCell className="font-medium">{c.name}</TableCell>
                <TableCell><Badge variant={c.active ? 'default' : 'secondary'}>{c.active ? 'Active' : 'Inactive'}</Badge></TableCell>
                <TableCell className="text-sm">{c.dialMethod}</TableCell>
                <TableCell className="font-mono text-sm">{c.callerId || '—'}</TableCell>
                <TableCell className="text-right text-sm">{c.agents} / {c.callsToday}</TableCell>
                <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => openDial(c.id)}><PhoneCall className="mr-1 h-3 w-3" />Dial</Button></TableCell>
              </TableRow>)}
            </TableBody></Table></div>
          )}
        </CardContent></Card>
      )}

      {section === 'agents' && (
        <Card className="border-border/60"><CardHeader><CardTitle>Live Agents</CardTitle></CardHeader><CardContent>
          {loading && !agents.length ? <Skels /> : !agents.length ? <Empty m="No live agents. ViciDial may be offline." /> : (
            <div className="overflow-x-auto"><Table><TableHeader><TableRow>
              <TableHead>Agent ID</TableHead><TableHead>Name</TableHead><TableHead>Campaign</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Calls Today</TableHead><TableHead>Login Time</TableHead>
            </TableRow></TableHeader><TableBody>
              {agents.map(a => <TableRow key={a.user}>
                <TableCell className="font-mono text-sm">{a.user}</TableCell>
                <TableCell className="font-medium">{a.fullName}</TableCell>
                <TableCell className="font-mono text-sm">{a.campaignId}</TableCell>
                <TableCell><Badge variant={AGENT_BADGE[a.status] ?? 'secondary'}>{a.status}</Badge></TableCell>
                <TableCell className="text-right">{a.callsToday}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{a.loginTime ? new Date(a.loginTime).toLocaleTimeString() : '—'}</TableCell>
              </TableRow>)}
            </TableBody></Table></div>
          )}
        </CardContent></Card>
      )}

      {section === 'users' && (
        <Card className="border-border/60"><CardHeader><CardTitle>ViciDial Users</CardTitle></CardHeader><CardContent>
          {loading && !users.length ? <Skels /> : !users.length ? <Empty m="No ViciDial users found." /> : (
            <div className="overflow-x-auto"><Table><TableHeader><TableRow>
              <TableHead>User</TableHead><TableHead>Name</TableHead><TableHead>Level</TableHead><TableHead>Status</TableHead><TableHead>Campaign</TableHead><TableHead>Email</TableHead><TableHead>Phone</TableHead>
            </TableRow></TableHeader><TableBody>
              {users.map(u => <TableRow key={u.user}>
                <TableCell className="font-mono text-sm">{u.user}</TableCell>
                <TableCell className="font-medium">{u.fullName}</TableCell>
                <TableCell><Badge variant="outline">L{u.userLevel}</Badge></TableCell>
                <TableCell><Badge variant={u.active ? 'default' : 'secondary'}>{u.active ? 'Active' : 'Inactive'}</Badge></TableCell>
                <TableCell className="font-mono text-sm">{u.campaignId || '—'}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{u.email || '—'}</TableCell>
                <TableCell className="font-mono text-sm">{u.phone || '—'}</TableCell>
              </TableRow>)}
            </TableBody></Table></div>
          )}
        </CardContent></Card>
      )}

      <Dialog open={dialOpen} onOpenChange={setDialOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Manual Dial via ViciDial</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1"><label className="text-sm font-medium">Phone Number</label>
              <Input placeholder="+12125551234" value={dialPhone} onChange={e => setDialPhone(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void submitDial(); }} />
            </div>
            <div className="space-y-1"><label className="text-sm font-medium">Campaign</label>
              <select className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={dialCampaign} onChange={e => setDialCampaign(e.target.value)}>
                {campaigns.map(c => <option key={c.id} value={c.id}>{c.name} ({c.id})</option>)}
                {!campaigns.length && <option value="ACS1">ACS Campaign (ACS1)</option>}
              </select>
            </div>
            {dialResult && <p className={`text-sm ${dialResult.startsWith('✓') ? 'text-green-600' : 'text-destructive'}`}>{dialResult}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialOpen(false)}>Cancel</Button>
            <Button disabled={dialLoading || !dialPhone.trim()} onClick={submitDial}>{dialLoading ? 'Dialing…' : <><PhoneCall className="mr-2 h-4 w-4" />Dial</>}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}

function Skels() { return <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>; }
function Empty({ m }: { m: string }) { return <p className="py-8 text-center text-sm text-muted-foreground">{m}</p>; }
