'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { PlusCircle, Play, Pause, Square, Pencil, Phone, PhoneCall, RefreshCw } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';

type CampaignStatus = 'draft' | 'active' | 'paused' | 'completed' | 'archived';
type DialingMode = 'predictive' | 'progressive' | 'preview';

interface Campaign {
  id: string;
  name: string;
  status: CampaignStatus;
  dialingMode: DialingMode;
  timezone: string;
  callerId: string;
  maxAttemptsPerLead: number;
  createdAt: string;
}

interface VicidialCampaign {
  id: string;
  name: string;
  active: boolean;
  dialMethod: string;
  callerId: string;
  hopper: number;
  callsToday: number;
  agents: number;
}

const STATUS_VARIANT: Record<CampaignStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  draft: 'outline',
  active: 'default',
  paused: 'secondary',
  completed: 'secondary',
  archived: 'outline',
};

export default function CampaignsPage() {
  const router = useRouter();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [vicidialCampaigns, setVicidialCampaigns] = useState<VicidialCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [viciLoading, setViciLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMap, setActionMap] = useState<Record<string, boolean>>({});
  const [viciToggling, setViciToggling] = useState<Record<string, boolean>>({});
  const [dialOpen, setDialOpen] = useState(false);
  const [dialPhone, setDialPhone] = useState('');
  const [dialCampaign, setDialCampaign] = useState('');
  const [dialLoading, setDialLoading] = useState(false);
  const [dialResult, setDialResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<Campaign[] | { data: Campaign[] }>('/api/v1/campaigns');
      setCampaigns(Array.isArray(data) ? data : data?.data ?? []);
      setError(null);
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadVicidial = useCallback(async () => {
    setViciLoading(true);
    try {
      const data = await apiFetch<VicidialCampaign[]>('/api/v1/vicidial/campaigns');
      setVicidialCampaigns(Array.isArray(data) ? data : []);
    } catch {
      // ViciDial may be unreachable; don't block the page
    } finally {
      setViciLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadVicidial();
  }, [load, loadVicidial]);

  const updateStatus = async (id: string, action: 'launch' | 'pause' | 'resume' | 'stop') => {
    setActionMap((prev) => ({ ...prev, [id]: true }));
    try {
      await apiFetch(`/api/v1/campaigns/${id}/${action}`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setActionMap((prev) => ({ ...prev, [id]: false }));
    }
  };

  const toggleVicidialCampaign = async (id: string, currentlyActive: boolean) => {
    setViciToggling((p) => ({ ...p, [id]: true }));
    try {
      await apiFetch(`/api/v1/vicidial/campaigns/${id}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ active: !currentlyActive }),
      });
      setVicidialCampaigns((prev) =>
        prev.map((c) => c.id === id ? { ...c, active: !currentlyActive } : c),
      );
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setViciToggling((p) => ({ ...p, [id]: false }));
    }
  };

  const openDial = (campaignId?: string) => {
    setDialPhone('');
    setDialCampaign(campaignId ?? vicidialCampaigns[0]?.id ?? '');
    setDialResult(null);
    setDialOpen(true);
  };

  const submitDial = async () => {
    if (!dialPhone.trim()) return;
    setDialLoading(true);
    setDialResult(null);
    try {
      const res = await apiFetch<{ success: boolean; message: string }>('/api/v1/vicidial/dial', {
        method: 'POST',
        body: JSON.stringify({ phone: dialPhone.trim(), campaignId: dialCampaign }),
      });
      setDialResult(res.success ? `✓ ${res.message}` : `✗ ${res.message}`);
    } catch (err) {
      setDialResult(`✗ ${resolveApiErrorMessage(err, {})}`);
    } finally {
      setDialLoading(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Campaigns</h1>
          <p className="text-sm text-muted-foreground">Manage outbound calling campaigns.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => openDial()}>
            <PhoneCall className="mr-2 h-4 w-4" /> Manual Dial
          </Button>
          <Button onClick={() => router.push('/campaigns/new/edit')}>
            <PlusCircle className="mr-2 h-4 w-4" /> New Campaign
          </Button>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {/* ViciDial Campaigns */}
      <Card className="border-border/60">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Phone className="h-4 w-4 text-blue-500" /> ViciDial Campaigns
          </CardTitle>
          <Button size="sm" variant="ghost" onClick={loadVicidial}>
            <RefreshCw className="h-3 w-3" />
          </Button>
        </CardHeader>
        <CardContent>
          {viciLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
            </div>
          ) : vicidialCampaigns.length === 0 ? (
            <p className="text-sm text-muted-foreground">No ViciDial campaigns found. Check server connection.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Campaign ID</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Dial Method</TableHead>
                    <TableHead>Caller ID</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vicidialCampaigns.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-mono text-sm">{c.id}</TableCell>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell>
                        <Badge variant={c.active ? 'default' : 'secondary'}>
                          {c.active ? 'Active' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">{c.dialMethod}</TableCell>
                      <TableCell className="font-mono text-sm">{c.callerId || '—'}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            variant={c.active ? 'secondary' : 'default'}
                            disabled={!!viciToggling[c.id]}
                            onClick={() => void toggleVicidialCampaign(c.id, c.active)}
                          >
                            {viciToggling[c.id] ? '…' : c.active ? <><Pause className="mr-1 h-3 w-3" />Deactivate</> : <><Play className="mr-1 h-3 w-3" />Activate</>}
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => openDial(c.id)}>
                            <PhoneCall className="mr-1 h-3 w-3" /> Manual Dial
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* AVR Campaigns */}
      <Card className="border-border/60">
        <CardHeader>
          <CardTitle>AVR Campaigns</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : campaigns.length === 0 ? (
            <p className="text-sm text-muted-foreground">No campaigns yet. Create one to get started.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead>Timezone</TableHead>
                    <TableHead>Caller ID</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {campaigns.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS_VARIANT[c.status]}>{c.status}</Badge>
                      </TableCell>
                      <TableCell className="text-sm capitalize">{c.dialingMode}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{c.timezone}</TableCell>
                      <TableCell className="font-mono text-sm">{c.callerId}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          {(c.status === 'draft' || c.status === 'paused') && (
                            <Button size="sm" disabled={actionMap[c.id]}
                              onClick={() => updateStatus(c.id, c.status === 'paused' ? 'resume' : 'launch')}>
                              <Play className="mr-1 h-3 w-3" />
                              {c.status === 'paused' ? 'Resume' : 'Launch'}
                            </Button>
                          )}
                          {c.status === 'active' && (
                            <Button size="sm" variant="secondary" disabled={actionMap[c.id]}
                              onClick={() => updateStatus(c.id, 'pause')}>
                              <Pause className="mr-1 h-3 w-3" /> Pause
                            </Button>
                          )}
                          {(c.status === 'active' || c.status === 'paused') && (
                            <Button size="sm" variant="destructive" disabled={actionMap[c.id]}
                              onClick={() => updateStatus(c.id, 'stop')}>
                              <Square className="mr-1 h-3 w-3" /> Stop
                            </Button>
                          )}
                          <Button size="sm" variant="outline"
                            onClick={() => router.push(`/campaigns/${c.id}/edit`)}>
                            <Pencil className="mr-1 h-3 w-3" /> Edit
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Manual Dial Dialog */}
      <Dialog open={dialOpen} onOpenChange={setDialOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Manual Dial via ViciDial</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <label className="text-sm font-medium">Phone Number</label>
              <Input
                placeholder="+12125551234 or 10-digit"
                value={dialPhone}
                onChange={(e) => setDialPhone(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitDial(); }}
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Campaign</label>
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={dialCampaign}
                onChange={(e) => setDialCampaign(e.target.value)}
              >
                {vicidialCampaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.id})</option>
                ))}
                {vicidialCampaigns.length === 0 && (
                  <option value="ACS1">ACS Campaign (ACS1)</option>
                )}
              </select>
            </div>
            {dialResult && (
              <p className={`text-sm ${dialResult.startsWith('✓') ? 'text-green-600' : 'text-destructive'}`}>
                {dialResult}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialOpen(false)}>Cancel</Button>
            <Button disabled={dialLoading || !dialPhone.trim()} onClick={submitDial}>
              {dialLoading ? 'Dialing…' : <><PhoneCall className="mr-2 h-4 w-4" /> Dial</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
