'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { motion } from 'framer-motion';
import { ArrowLeft, Ban } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';

type LeadStatus = 'new' | 'in-queue' | 'called' | 'callback' | 'exhausted' | 'suppressed';

interface Lead {
  id: string;
  phone: string;
  firstName: string;
  lastName: string;
  email: string;
  status: LeadStatus;
  callAttemptCount: number;
  lastCalledAt: string | null;
  optOutFlag: boolean;
  createdAt: string;
}

interface CallRecord {
  id: string;
  dialedAt: string;
  endedAt: string | null;
  dispositionCode: string | null;
  direction: string;
}

interface LeadDetailResponse extends Lead {
  callHistory: CallRecord[];
}

const STATUS_VARIANT: Record<LeadStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  new: 'outline',
  'in-queue': 'default',
  called: 'secondary',
  callback: 'secondary',
  exhausted: 'outline',
  suppressed: 'destructive',
};

function formatDuration(start: string, end: string | null): string {
  if (!end) return 'In progress';
  const ms = new Date(end).getTime() - new Date(start).getTime();
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}m ${(s % 60).toString().padStart(2, '0')}s`;
}

export default function LeadDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [lead, setLead] = useState<LeadDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [suppressing, setSuppressing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<LeadDetailResponse>(`/api/v1/leads/${params.id}`);
      setLead(data);
      setError(null);
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => { void load(); }, [load]);

  const handleSuppress = async () => {
    setSuppressing(true);
    try {
      await apiFetch(`/api/v1/leads/${params.id}/suppress`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setSuppressing(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!lead) {
    return (
      <div className="space-y-4">
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button variant="outline" onClick={() => router.push('/leads')}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Leads
        </Button>
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => router.push('/leads')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {lead.firstName || lead.lastName
                ? `${lead.firstName} ${lead.lastName}`.trim()
                : lead.phone}
            </h1>
            <p className="text-sm text-muted-foreground font-mono">{lead.phone}</p>
          </div>
        </div>
        <Button
          variant="destructive"
          size="sm"
          disabled={suppressing || lead.status === 'suppressed'}
          onClick={handleSuppress}
        >
          <Ban className="mr-2 h-4 w-4" /> Suppress Lead
        </Button>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="border-border/60">
          <CardHeader><CardTitle>Lead Details</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-muted-foreground">Status</dt>
                <dd className="mt-1">
                  <Badge variant={STATUS_VARIANT[lead.status]}>{lead.status}</Badge>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Call Attempts</dt>
                <dd className="mt-1 font-medium">{lead.callAttemptCount}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Email</dt>
                <dd className="mt-1 font-medium break-all">{lead.email || '—'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Last Called</dt>
                <dd className="mt-1 font-medium">
                  {lead.lastCalledAt
                    ? new Date(lead.lastCalledAt).toLocaleString()
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Opt-out Flag</dt>
                <dd className="mt-1">
                  <Badge variant={lead.optOutFlag ? 'destructive' : 'outline'}>
                    {lead.optOutFlag ? 'Yes' : 'No'}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Created</dt>
                <dd className="mt-1 font-medium">{new Date(lead.createdAt).toLocaleDateString()}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card className="border-border/60">
          <CardHeader><CardTitle>Call History ({lead.callHistory.length})</CardTitle></CardHeader>
          <CardContent>
            {lead.callHistory.length === 0 ? (
              <p className="text-sm text-muted-foreground">No calls yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Dialed At</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Disposition</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lead.callHistory.map((call) => (
                    <TableRow key={call.id}>
                      <TableCell className="text-sm">
                        {new Date(call.dialedAt).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-sm">
                        {formatDuration(call.dialedAt, call.endedAt)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">
                          {call.dispositionCode ?? 'Pending'}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </motion.div>
  );
}
