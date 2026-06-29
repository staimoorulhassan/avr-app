'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronDown, ChevronRight, BarChart3, Phone, Clock, TrendingUp, PhoneOff } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { RealtimeMonitor } from '@/components/vicidial/realtime-monitor';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';

interface ViciCampaign { id: string; name: string; active: boolean; }

interface CallRecord {
  callerCode: string;
  leadId: number;
  phoneNumber: string;
  callDate: string;
  durationSec: number | null;
  status: string;
  firstName: string;
  lastName: string;
  campaignId: string;
  user: string;
}

interface CallStats {
  voicemail: number; human: number; ivr: number;
  noAnswer: number; busy: number; total: number; dialedToday: number;
  raw: Record<string, number>;
}

const STATUS_COLORS: Record<string, string> = {
  AMD:    'bg-red-900/40 text-red-300 border-red-800',
  WR:     'bg-orange-900/40 text-orange-300 border-orange-800',
  NA:     'bg-yellow-900/40 text-yellow-300 border-yellow-800',
  NI:     'bg-slate-700/40 text-slate-300 border-slate-600',
  SALE:   'bg-green-900/40 text-green-300 border-green-800',
  DNC:    'bg-purple-900/40 text-purple-300 border-purple-800',
  DROP:   'bg-red-900/40 text-red-300 border-red-800',
  XFER:   'bg-blue-900/40 text-blue-300 border-blue-800',
  IVR:    'bg-cyan-900/40 text-cyan-300 border-cyan-800',
  CALLBK: 'bg-indigo-900/40 text-indigo-300 border-indigo-800',
  NEW:    'bg-slate-700/40 text-slate-300 border-slate-600',
  B:      'bg-slate-700/40 text-slate-300 border-slate-600',
};

function StatusBadge({ status }: { status: string }) {
  if (!status) return <span className="text-xs text-muted-foreground">—</span>;
  const cls = STATUS_COLORS[status.toUpperCase()] ?? 'bg-slate-700/40 text-slate-300 border-slate-600';
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${cls}`}>
      {status}
    </span>
  );
}

function formatDate(iso: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString();
}

function StatCard({ icon: Icon, label, value, sub }: { icon: React.ElementType; label: string; value: number | string; sub?: string }) {
  return (
    <Card className="border-border/60">
      <CardContent className="pt-4 pb-3">
        <div className="flex items-start gap-3">
          <div className="rounded-md bg-muted p-2"><Icon className="h-4 w-4 text-muted-foreground" /></div>
          <div>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-xl font-bold tabular-nums">{value}</p>
            {sub && <p className="text-[10px] text-muted-foreground">{sub}</p>}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function ReportsPage() {
  const [campaigns, setCampaigns] = useState<ViciCampaign[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState<string | undefined>();
  const [campaignsReady, setCampaignsReady] = useState(false);
  const [histOpen, setHistOpen] = useState(true);

  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [callsTotal, setCallsTotal] = useState(0);
  const [callsLoading, setCallsLoading] = useState(false);
  const [callsPage, setCallsPage] = useState(1);
  const CALLS_LIMIT = 50;

  const [stats, setStats] = useState<CallStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);

  useEffect(() => {
    apiFetch<ViciCampaign[]>('/api/v1/vicidial/campaigns')
      .then((c) => {
        if (Array.isArray(c) && c.length > 0) {
          setCampaigns(c);
          setSelectedCampaign(c[0].id);
        }
      })
      .catch(() => null)
      .finally(() => setCampaignsReady(true));
  }, []);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const data = await apiFetch<CallStats>('/api/v1/vicidial/stats');
      setStats(data);
    } catch { setStats(null); }
    finally { setStatsLoading(false); }
  }, []);

  const loadCalls = useCallback(async (page: number) => {
    setCallsLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(CALLS_LIMIT) });
      if (selectedCampaign) params.set('campaignId', selectedCampaign);
      const data = await apiFetch<{ calls: CallRecord[]; total: number }>(`/api/v1/vicidial/call-history?${params}`);
      setCalls(data?.calls ?? []);
      setCallsTotal(data?.total ?? 0);
    } catch { setCalls([]); }
    finally { setCallsLoading(false); }
  }, [selectedCampaign]);

  useEffect(() => {
    void loadStats();
    const interval = setInterval(() => void loadStats(), 15000);
    return () => clearInterval(interval);
  }, [loadStats]);

  useEffect(() => {
    setCallsPage(1);
    void loadCalls(1);
  }, [loadCalls]);

  const totalPages = Math.ceil(callsTotal / CALLS_LIMIT);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
        <p className="text-sm text-muted-foreground">Real-time call monitor and campaign performance.</p>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {statsLoading && !stats ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)
        ) : (
          <>
            <StatCard icon={Phone} label="Dialed Today" value={stats?.dialedToday ?? 0} sub="from vicidial_dial_log" />
            <StatCard icon={TrendingUp} label="Human Answered" value={stats?.human ?? 0} sub="SALE + XFER" />
            <StatCard icon={PhoneOff} label="Machines (AMD)" value={stats?.voicemail ?? 0} sub="AMD + VM" />
            <StatCard icon={Clock} label="No Answer" value={stats?.noAnswer ?? 0} sub="NA + NI + DROP" />
          </>
        )}
      </div>

      {/* Real-time monitor — mount only after we know the campaign ID */}
      {campaignsReady && (
        <RealtimeMonitor
          campaignId={selectedCampaign}
          campaigns={campaigns}
          onCampaignChange={setSelectedCampaign}
        />
      )}

      {/* Call History from vicidial_dial_log */}
      <Card className="border-border/60">
        <CardHeader
          className="py-3 px-4 cursor-pointer select-none"
          onClick={() => setHistOpen((p) => !p)}
        >
          <CardTitle className="text-sm flex items-center justify-between">
            <span className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-muted-foreground" />
              Call History
              <span className="text-xs text-muted-foreground font-normal">({callsTotal.toLocaleString()} total dials)</span>
            </span>
            {histOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
          </CardTitle>
        </CardHeader>

        {histOpen && (
          <CardContent className="p-0">
            <div className="flex items-center justify-between border-t border-border/40 px-4 py-2">
              <p className="text-xs text-muted-foreground">Showing {CALLS_LIMIT} per page from <code className="text-[10px]">vicidial_dial_log</code></p>
              <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => void loadCalls(callsPage)} disabled={callsLoading}>
                Refresh
              </Button>
            </div>
            {callsLoading ? (
              <div className="space-y-2 p-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
            ) : calls.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No call records found.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead>Date & Time</TableHead>
                      <TableHead>Phone Number</TableHead>
                      <TableHead>Customer</TableHead>
                      <TableHead>Disposition</TableHead>
                      <TableHead>Campaign</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {calls.map((c) => (
                      <TableRow key={c.callerCode} className="hover:bg-muted/20">
                        <TableCell className="text-muted-foreground whitespace-nowrap">{formatDate(c.callDate)}</TableCell>
                        <TableCell className="font-mono">{c.phoneNumber || '—'}</TableCell>
                        <TableCell>{[c.firstName, c.lastName].filter(Boolean).join(' ') || <span className="text-muted-foreground">Unknown</span>}</TableCell>
                        <TableCell><StatusBadge status={c.status} /></TableCell>
                        <TableCell className="text-muted-foreground">{c.campaignId || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border/40 px-4 py-3">
                <span className="text-xs text-muted-foreground">
                  Page {callsPage} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="h-7 text-xs" disabled={callsPage <= 1} onClick={() => { const p = callsPage - 1; setCallsPage(p); void loadCalls(p); }}>Prev</Button>
                  <Button variant="outline" size="sm" className="h-7 text-xs" disabled={callsPage >= totalPages} onClick={() => { const p = callsPage + 1; setCallsPage(p); void loadCalls(p); }}>Next</Button>
                </div>
              </div>
            )}
          </CardContent>
        )}
      </Card>
    </motion.div>
  );
}
