'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Download, Play, RefreshCcw, Phone, User, CheckCircle, XCircle } from 'lucide-react';
import { apiFetch, getApiUrl, getStoredToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';

interface VicidialRecording {
  filename: string;
  filePath: string;
  sizeBytes: number;
  recordedAt: string;
  durationSec: number | null;
  phoneNumber: string;
  agentUser: string;
  leadId: number;
  campaignId: string;
  disposition: string;
  customerName: string;
  category: string;
}

const CATEGORY_TABS: { value: string; label: string }[] = [
  { value: 'all',      label: 'All' },
  { value: 'human',    label: 'Human' },
  { value: 'machine',  label: 'Machine (AMD)' },
  { value: 'ivr',      label: 'IVR' },
  { value: 'noanswer', label: 'No Answer / Busy' },
  { value: 'other',    label: 'Other' },
  { value: 'unknown',  label: 'Uncategorized' },
];

const DISPOSITION_LABELS: Record<string, { label: string; color: string }> = {
  AMD:    { label: 'Machine',      color: 'bg-red-900/40 text-red-300 border-red-800' },
  WR:     { label: 'Wrong #',      color: 'bg-orange-900/40 text-orange-300 border-orange-800' },
  NA:     { label: 'No Answer',    color: 'bg-yellow-900/40 text-yellow-300 border-yellow-800' },
  NI:     { label: 'Not Interest', color: 'bg-slate-700/40 text-slate-300 border-slate-600' },
  SALE:   { label: 'Sale',         color: 'bg-green-900/40 text-green-300 border-green-800' },
  DNC:    { label: 'DNC',          color: 'bg-purple-900/40 text-purple-300 border-purple-800' },
  DROP:   { label: 'Dropped',      color: 'bg-red-900/40 text-red-300 border-red-800' },
  XFER:   { label: 'Transferred',  color: 'bg-blue-900/40 text-blue-300 border-blue-800' },
  IVR:    { label: 'IVR',          color: 'bg-cyan-900/40 text-cyan-300 border-cyan-800' },
  CALLBK: { label: 'Callback',     color: 'bg-indigo-900/40 text-indigo-300 border-indigo-800' },
  NEW:    { label: 'New',          color: 'bg-slate-700/40 text-slate-300 border-slate-600' },
  INCALL: { label: 'In Call',      color: 'bg-green-900/40 text-green-300 border-green-800' },
};

function DispositionBadge({ status }: { status: string }) {
  if (!status) return <span className="text-xs text-muted-foreground">—</span>;
  const d = DISPOSITION_LABELS[status.toUpperCase()];
  if (!d) return <span className="text-xs font-mono text-muted-foreground">{status}</span>;
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${d.color}`}>
      {d.label}
    </span>
  );
}

function formatDuration(sec: number | null): string {
  if (!sec) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatSize(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString()}`;
}

export default function RecordingsPage() {
  const [recordings, setRecordings] = useState<VicidialRecording[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [campaignFilter, setCampaignFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [audioMap, setAudioMap] = useState<Record<string, string>>({});
  const [playingFile, setPlayingFile] = useState<string | null>(null);
  const [campaigns, setCampaigns] = useState<{ id: string; name: string }[]>([]);

  const loadRecordings = useCallback(async (p = page, cid = campaignFilter, cat = categoryFilter) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(p), limit: '50' });
      if (cid) params.set('campaignId', cid);
      if (cat && cat !== 'all') params.set('category', cat);
      const data = await apiFetch<{ recordings: VicidialRecording[]; total: number }>(
        `/api/v1/vicidial/recordings?${params}`,
      );
      setRecordings(data?.recordings ?? []);
      setTotal(data?.total ?? 0);
      setError(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [page, campaignFilter, categoryFilter]);

  useEffect(() => {
    void loadRecordings();
    apiFetch<{ id: string; name: string }[]>('/api/v1/vicidial/campaigns')
      .then((c) => { if (Array.isArray(c)) setCampaigns(c); })
      .catch(() => null);
  }, [loadRecordings]);

  const handlePlay = async (rec: VicidialRecording) => {
    if (audioMap[rec.filename]) { setPlayingFile(rec.filename); return; }
    setPlayingFile(rec.filename);
    const token = getStoredToken();
    const res = await fetch(`${getApiUrl()}/api/v1/vicidial/recordings/${encodeURIComponent(rec.filename)}/stream`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setAudioMap((prev) => ({ ...prev, [rec.filename]: url }));
    }
  };

  const handleDownload = async (rec: VicidialRecording) => {
    const token = getStoredToken();
    const res = await fetch(`${getApiUrl()}/api/v1/vicidial/recordings/${encodeURIComponent(rec.filename)}/stream`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = rec.filename;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const totalPages = Math.ceil(total / 50);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Recordings</h1>
          <p className="text-sm text-muted-foreground">
            Call recordings from Asterisk monitor — {total} total
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={campaignFilter || 'all'} onValueChange={(v) => { const c = v === 'all' ? '' : v; setCampaignFilter(c); setPage(1); void loadRecordings(1, c); }}>
            <SelectTrigger className="h-8 w-40 text-xs">
              <SelectValue placeholder="All Campaigns" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Campaigns</SelectItem>
              {campaigns.map((c) => <SelectItem key={c.id} value={c.id}>{c.name} ({c.id})</SelectItem>)}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={() => void loadRecordings(page, campaignFilter)} disabled={loading}>
            <RefreshCcw className="mr-2 h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {/* Category filter tabs */}
      <div className="flex flex-wrap gap-1.5">
        {CATEGORY_TABS.map((t) => (
          <button
            key={t.value}
            onClick={() => { setCategoryFilter(t.value); setPage(1); void loadRecordings(1, campaignFilter, t.value); }}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              categoryFilter === t.value
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:bg-muted'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <Card className="border-border/60">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Call Recordings
            {categoryFilter !== 'all' && (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                · {CATEGORY_TABS.find((t) => t.value === categoryFilter)?.label}
              </span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : recordings.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm text-muted-foreground">No recordings found.</p>
              <p className="mt-1 text-xs text-muted-foreground">Recordings appear here after calls complete and Asterisk writes WAV files.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>Date & Time</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead><Phone className="inline h-3 w-3 mr-1" />Phone</TableHead>
                    <TableHead><User className="inline h-3 w-3 mr-1" />Agent</TableHead>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Disposition</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Size</TableHead>
                    <TableHead>Listen</TableHead>
                    <TableHead className="text-right">Download</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recordings.map((rec) => (
                    <TableRow key={rec.filename} className="hover:bg-muted/20">
                      <TableCell className="text-muted-foreground whitespace-nowrap">{formatDate(rec.recordedAt)}</TableCell>
                      <TableCell className="font-medium">
                        {rec.customerName || <span className="text-muted-foreground">Unknown</span>}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {rec.phoneNumber || <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{rec.agentUser || '—'}</TableCell>
                      <TableCell className="text-muted-foreground">{rec.campaignId || '—'}</TableCell>
                      <TableCell><DispositionBadge status={rec.disposition} /></TableCell>
                      <TableCell className="text-muted-foreground">{formatDuration(rec.durationSec)}</TableCell>
                      <TableCell className="text-muted-foreground">{formatSize(rec.sizeBytes)}</TableCell>
                      <TableCell>
                        {audioMap[rec.filename] ? (
                          <audio controls src={audioMap[rec.filename]} className="h-7 w-44" />
                        ) : (
                          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => void handlePlay(rec)}>
                            <Play className="mr-1 h-3 w-3" /> Play
                          </Button>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => void handleDownload(rec)}>
                          <Download className="mr-1 h-3 w-3" /> Download
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-border/40 px-4 py-3">
              <span className="text-xs text-muted-foreground">
                Page {page} of {totalPages} — {total} recordings
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="h-7 text-xs" disabled={page <= 1} onClick={() => { const p = page - 1; setPage(p); void loadRecordings(p); }}>
                  Prev
                </Button>
                <Button variant="outline" size="sm" className="h-7 text-xs" disabled={page >= totalPages} onClick={() => { const p = page + 1; setPage(p); void loadRecordings(p); }}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}
