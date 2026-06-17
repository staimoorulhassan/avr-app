'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Upload, Search, Ban } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
}

interface LeadsResponse {
  data: Lead[];
  total: number;
  page: number;
  limit: number;
}

const STATUS_VARIANT: Record<LeadStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  new: 'outline',
  'in-queue': 'default',
  called: 'secondary',
  callback: 'secondary',
  exhausted: 'outline',
  suppressed: 'destructive',
};

export default function LeadsPage() {
  const router = useRouter();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [suppressMap, setSuppressMap] = useState<Record<string, boolean>>({});

  const LIMIT = 25;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(LIMIT),
      });
      if (search.trim()) params.set('search', search.trim());
      const data = await apiFetch<LeadsResponse>(`/api/v1/leads?${params}`);
      const items = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
      setLeads(items);
      setTotal(typeof data?.total === 'number' ? data.total : items.length);
      setError(null);
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => { void load(); }, [load]);

  const handleSuppress = async (id: string) => {
    setSuppressMap((prev) => ({ ...prev, [id]: true }));
    try {
      await apiFetch(`/api/v1/leads/${id}/suppress`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setSuppressMap((prev) => ({ ...prev, [id]: false }));
    }
  };

  const totalPages = Math.ceil(total / LIMIT);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Leads</h1>
          <p className="text-sm text-muted-foreground">{total} lead{total !== 1 ? 's' : ''} total</p>
        </div>
        <Button onClick={() => router.push('/leads/import')}>
          <Upload className="mr-2 h-4 w-4" /> Import CSV
        </Button>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search by phone or name…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
      </div>

      <Card className="border-border/60">
        <CardHeader>
          <CardTitle>All Leads</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : leads.length === 0 ? (
            <p className="text-sm text-muted-foreground">No leads found. Import a CSV to get started.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Phone</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Attempts</TableHead>
                      <TableHead>Last Called</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {leads.map((lead) => (
                      <TableRow key={lead.id} className="cursor-pointer hover:bg-muted/40"
                        onClick={() => router.push(`/leads/${lead.id}`)}>
                        <TableCell className="font-mono text-sm">{lead.phone}</TableCell>
                        <TableCell className="text-sm">
                          {lead.firstName || lead.lastName
                            ? `${lead.firstName} ${lead.lastName}`.trim()
                            : <span className="text-muted-foreground">—</span>}
                        </TableCell>
                        <TableCell>
                          <Badge variant={STATUS_VARIANT[lead.status]}>{lead.status}</Badge>
                        </TableCell>
                        <TableCell className="text-sm">{lead.callAttemptCount}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {lead.lastCalledAt
                            ? new Date(lead.lastCalledAt).toLocaleDateString()
                            : '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={suppressMap[lead.id] || lead.status === 'suppressed'}
                            onClick={(e) => { e.stopPropagation(); void handleSuppress(lead.id); }}
                          >
                            <Ban className="mr-1 h-3 w-3" /> Suppress
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {totalPages > 1 && (
                <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
                  <span>Page {page} of {totalPages}</span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      Previous
                    </Button>
                    <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}
