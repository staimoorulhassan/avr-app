'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Search, ChevronDown, ChevronRight, PhoneCall, Calendar,
  Pencil, Check, X, StickyNote, PhoneMissed, RefreshCw,
  PlusCircle, List, Users, ToggleLeft, ToggleRight, Ban, Volume2,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';

// ─── Types ───────────────────────────────────────────────────────────────────

interface VicidialList {
  listId: number;
  listName: string;
  campaignId: string;
  active: boolean;
  description: string;
  leadCount: number;
  newLeadCount: number;
  lastCallDate: string | null;
}

interface VicidialLead {
  id: number;
  listId: number;
  listName: string;
  campaignId: string;
  phone: string;
  firstName: string;
  lastName: string;
  email: string;
  status: string;
  calledSinceReset: string;
  calledCount: number;
  lastCalledAt: string | null;
  entryDate: string;
  recordingUrl?: string;
}

interface LeadsResponse { data: VicidialLead[]; total: number; }
interface LocalLeadData { notes: string; callbackAt: string; }

// ─── Status colours ───────────────────────────────────────────────────────────

const STATUS_LABEL: Record<string, string> = {
  NEW: 'New', INCALL: 'In Call', CALLBK: 'Callback', SALE: 'Sale',
  A: 'Answered', NA: 'No Answer', B: 'Busy', NI: 'Not Interested',
  DROP: 'Dropped', AMD: 'Machine', VM: 'Voicemail', VMAIL: 'Voicemail',
  DNC: 'DNC', DNCL: 'DNC List', XFER: 'Transferred',
};

const STATUS_COLOR: Record<string, string> = {
  NEW: 'border-blue-400 bg-blue-50 text-blue-700 dark:bg-blue-950/40',
  INCALL: 'border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950/40',
  CALLBK: 'border-purple-400 bg-purple-50 text-purple-700 dark:bg-purple-950/40',
  SALE: 'border-green-400 bg-green-50 text-green-700 dark:bg-green-950/40',
  A: 'border-green-400 bg-green-50 text-green-700 dark:bg-green-950/40',
  XFER: 'border-green-400 bg-green-50 text-green-700 dark:bg-green-950/40',
  NA: 'border-border bg-muted text-muted-foreground',
  B: 'border-border bg-muted text-muted-foreground',
  NI: 'border-border bg-muted text-muted-foreground',
  DROP: 'border-border bg-muted text-muted-foreground',
  AMD: 'border-orange-400 bg-orange-50 text-orange-700 dark:bg-orange-950/40',
  VM: 'border-orange-400 bg-orange-50 text-orange-700 dark:bg-orange-950/40',
  VMAIL: 'border-orange-400 bg-orange-50 text-orange-700 dark:bg-orange-950/40',
  DNC: 'border-red-400 bg-red-50 text-red-700 dark:bg-red-950/40',
  DNCL: 'border-red-400 bg-red-50 text-red-700 dark:bg-red-950/40',
};

const LIMIT = 50;

function getLocal(id: number): LocalLeadData {
  if (typeof window === 'undefined') return { notes: '', callbackAt: '' };
  try { const r = localStorage.getItem(`vl:${id}`); return r ? JSON.parse(r) as LocalLeadData : { notes: '', callbackAt: '' }; }
  catch { return { notes: '', callbackAt: '' }; }
}
function saveLocal(id: number, patch: Partial<LocalLeadData>) {
  localStorage.setItem(`vl:${id}`, JSON.stringify({ ...getLocal(id), ...patch }));
}

// ─── Expanded lead row ────────────────────────────────────────────────────────

function ExpandedLeadRow({ lead, onDial, onSuppress }: {
  lead: VicidialLead;
  onDial: (phone: string, cid?: string) => void;
  onSuppress: (id: number, suppress: boolean) => void;
}) {
  const [local, setLocal] = useState<LocalLeadData>(() => getLocal(lead.id));
  const [editNotes, setEditNotes] = useState(false);
  const [notesDraft, setNotesDraft] = useState(local.notes);
  const [cbOpen, setCbOpen] = useState(false);
  const [cbDraft, setCbDraft] = useState(local.callbackAt);

  const saveNotes = () => {
    const d = { ...local, notes: notesDraft };
    setLocal(d); saveLocal(lead.id, d); setEditNotes(false);
  };
  const saveCallback = () => {
    const d = { ...local, callbackAt: cbDraft };
    setLocal(d); saveLocal(lead.id, d); setCbOpen(false);
  };

  return (
    <>
      <TableRow className="bg-primary/5 hover:bg-primary/5 border-0">
        <TableCell colSpan={9} className="p-0 pb-2">
          <div className="border-l-2 border-primary/40 ml-10 mr-4 rounded-lg bg-card border border-border/50 shadow-sm overflow-hidden">
            <div className="grid sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-border/40">
              <div className="p-4 space-y-3">
                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Call Info</p>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                  <div><dt className="text-[10px] text-muted-foreground uppercase">Phone</dt><dd className="font-mono font-semibold">{lead.phone}</dd></div>
                  <div><dt className="text-[10px] text-muted-foreground uppercase">Email</dt><dd className="truncate text-xs">{lead.email || '—'}</dd></div>
                  <div><dt className="text-[10px] text-muted-foreground uppercase">Called</dt><dd className="font-bold text-base">{lead.calledCount}×</dd></div>
                  <div><dt className="text-[10px] text-muted-foreground uppercase">Last Called</dt><dd className="text-xs">{lead.lastCalledAt ? new Date(lead.lastCalledAt).toLocaleString() : '—'}</dd></div>
                  <div><dt className="text-[10px] text-muted-foreground uppercase">List</dt><dd className="text-xs truncate">{lead.listName || lead.listId}</dd></div>
                  <div><dt className="text-[10px] text-muted-foreground uppercase">Campaign</dt><dd className="font-mono text-xs">{lead.campaignId || '—'}</dd></div>
                </dl>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  <Button size="sm" className="h-7 text-xs" onClick={() => onDial(lead.phone, lead.campaignId)}>
                    <PhoneCall className="mr-1 h-3 w-3" />Manual Dial
                  </Button>
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setCbOpen(true)}>
                    <Calendar className="mr-1 h-3 w-3" />Callback
                  </Button>
                  {lead.status !== 'DNC' ? (
                    <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => onSuppress(lead.id, true)}>
                      <Ban className="mr-1 h-3 w-3" />Suppress
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" className="h-7 text-xs text-blue-600" onClick={() => onSuppress(lead.id, false)}>
                      <Check className="mr-1 h-3 w-3" />Restore
                    </Button>
                  )}
                </div>
              </div>
              <div className="p-4 space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-1"><StickyNote className="h-3 w-3" />Agent Notes</p>
                    {!editNotes && (
                      <button className="text-[11px] text-primary hover:underline flex items-center gap-0.5" onClick={() => { setNotesDraft(local.notes); setEditNotes(true); }}>
                        <Pencil className="h-2.5 w-2.5" />Edit
                      </button>
                    )}
                  </div>
                  {editNotes ? (
                    <div className="space-y-2">
                      <textarea className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-ring" rows={3} placeholder="Call notes…" value={notesDraft} onChange={(e) => setNotesDraft(e.target.value)} autoFocus />
                      <div className="flex gap-2">
                        <Button size="sm" className="h-7 text-xs" onClick={saveNotes}><Check className="mr-1 h-3 w-3" />Save</Button>
                        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditNotes(false)}><X className="h-3 w-3" /></Button>
                      </div>
                    </div>
                  ) : (
                    <div className="min-h-[60px] rounded-md border border-dashed border-border bg-muted/20 px-3 py-2 text-sm text-muted-foreground cursor-pointer hover:bg-muted/40 transition-colors" onClick={() => { setNotesDraft(local.notes); setEditNotes(true); }}>
                      {local.notes ? <span className="text-foreground whitespace-pre-wrap text-xs">{local.notes}</span> : <span className="italic text-xs">Click to add notes…</span>}
                    </div>
                  )}
                </div>
                {lead.recordingUrl ? (
                  <div>
                    <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-1 mb-1.5"><Volume2 className="h-3 w-3" />Recording</p>
                    <audio controls className="w-full" style={{ height: '36px' }} src={lead.recordingUrl} />
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground italic">No recording available.</p>
                )}
              </div>
            </div>
          </div>
        </TableCell>
      </TableRow>
      <Dialog open={cbOpen} onOpenChange={setCbOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader><DialogTitle>Set Callback</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <label className="text-sm font-medium">Date & Time</label>
            <Input type="datetime-local" value={cbDraft} onChange={(e) => setCbDraft(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCbOpen(false)}>Cancel</Button>
            <Button onClick={saveCallback}><Check className="mr-1 h-3 w-3" />Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Lists tab ────────────────────────────────────────────────────────────────

function ListsTab({ campaigns, onViewLeads }: {
  campaigns: Array<{ id: string; name: string }>;
  onViewLeads: (listId: number, listName: string) => void;
}) {
  const [lists, setLists] = useState<VicidialList[]>([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<Record<number, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  // Add list form state
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ listId: '', listName: '', campaignId: '', description: '' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<VicidialList[]>('/api/v1/vicidial/lists');
      setLists(Array.isArray(data) ? data : []);
      setError(null);
    } catch (err) { setError(resolveApiErrorMessage(err, {})); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleToggle = async (listId: number, currentActive: boolean) => {
    setToggling((p) => ({ ...p, [listId]: true }));
    try {
      await apiFetch(`/api/v1/vicidial/lists/${listId}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ active: !currentActive }),
      });
      setLists((prev) => prev.map((l) => l.listId === listId ? { ...l, active: !currentActive } : l));
    } catch (err) { setError(resolveApiErrorMessage(err, {})); }
    finally { setToggling((p) => ({ ...p, [listId]: false })); }
  };

  const handleAdd = async () => {
    if (!form.listId || !form.listName || !form.campaignId) {
      setSaveError('List ID, Name and Campaign are required'); return;
    }
    setSaving(true); setSaveError(null);
    try {
      const r = await apiFetch<{ success: boolean; message?: string }>('/api/v1/vicidial/lists', {
        method: 'POST',
        body: JSON.stringify({ listId: parseInt(form.listId, 10), listName: form.listName, campaignId: form.campaignId, description: form.description }),
      });
      if (!r.success) { setSaveError(r.message ?? 'Failed'); return; }
      setAddOpen(false);
      setForm({ listId: '', listName: '', campaignId: '', description: '' });
      await load();
    } catch (err) { setSaveError(resolveApiErrorMessage(err, {})); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">ViciDial calling lists connected to campaigns.</p>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={load} disabled={loading}><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /></Button>
          <Button size="sm" onClick={() => setAddOpen(true)}><PlusCircle className="mr-1.5 h-3.5 w-3.5" />New List</Button>
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <Card className="border-border/60">
        <CardContent className="p-0">
          {loading ? (
            <div className="p-4 space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : lists.length === 0 ? (
            <div className="py-12 text-center">
              <List className="mx-auto h-8 w-8 text-muted-foreground/40 mb-2" />
              <p className="text-sm text-muted-foreground">No lists found in ViciDial.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="text-xs [&_tr]:border-border/40">
                <TableHeader>
                  <TableRow className="bg-muted/60 hover:bg-muted/60">
                    <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider">List ID</TableHead>
                    <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider">List Name</TableHead>
                    <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider">Campaign</TableHead>
                    <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider text-right">Leads</TableHead>
                    <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider text-right">New</TableHead>
                    <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider">Last Called</TableHead>
                    <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider text-center">Active</TableHead>
                    <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lists.map((l) => (
                    <TableRow key={l.listId} className={`h-10 ${!l.active ? 'opacity-60' : ''}`}>
                      <TableCell className="py-1 font-mono text-[11px] text-muted-foreground">{l.listId}</TableCell>
                      <TableCell className="py-1 font-medium">{l.listName}</TableCell>
                      <TableCell className="py-1">
                        <Badge variant="outline" className="text-[10px] font-mono">{l.campaignId}</Badge>
                      </TableCell>
                      <TableCell className="py-1 text-right font-mono font-bold">{l.leadCount.toLocaleString()}</TableCell>
                      <TableCell className="py-1 text-right font-mono text-blue-600">{l.newLeadCount.toLocaleString()}</TableCell>
                      <TableCell className="py-1 text-muted-foreground whitespace-nowrap">
                        {l.lastCallDate ? new Date(l.lastCallDate).toLocaleDateString() : '—'}
                      </TableCell>
                      <TableCell className="py-1 text-center">
                        <button
                          disabled={!!toggling[l.listId]}
                          onClick={() => void handleToggle(l.listId, l.active)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium transition-colors ${l.active ? 'border-green-400 bg-green-50 text-green-700 dark:bg-green-950/40 hover:bg-green-100' : 'border-border bg-muted text-muted-foreground hover:bg-muted/80'} ${toggling[l.listId] ? 'opacity-50 cursor-wait' : 'cursor-pointer'}`}
                        >
                          {l.active ? <><ToggleRight className="h-3 w-3" />Active</> : <><ToggleLeft className="h-3 w-3" />Inactive</>}
                        </button>
                      </TableCell>
                      <TableCell className="py-1 text-right">
                        <Button size="sm" variant="outline" className="h-6 text-[10px] px-2" onClick={() => onViewLeads(l.listId, l.listName)}>
                          <Users className="mr-1 h-2.5 w-2.5" />View Leads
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

      {/* Add List Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Add New List</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-sm font-medium">List ID <span className="text-destructive">*</span></label>
                <Input type="number" placeholder="e.g. 1001" value={form.listId} onChange={(e) => setForm((p) => ({ ...p, listId: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium">Campaign <span className="text-destructive">*</span></label>
                <select
                  value={form.campaignId}
                  onChange={(e) => setForm((p) => ({ ...p, campaignId: e.target.value }))}
                  className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="">— select —</option>
                  {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.id})</option>)}
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">List Name <span className="text-destructive">*</span></label>
              <Input placeholder="e.g. Week 1 Prospects" value={form.listName} onChange={(e) => setForm((p) => ({ ...p, listName: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Description</label>
              <Input placeholder="Optional description" value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
            </div>
            {saveError && <p className="text-sm text-destructive">{saveError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button onClick={() => void handleAdd()} disabled={saving}>
              {saving ? 'Saving…' : <><PlusCircle className="mr-1.5 h-3.5 w-3.5" />Create List</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Leads tab ────────────────────────────────────────────────────────────────

function LeadsTab({ campaigns, initialListId, initialListName }: {
  campaigns: Array<{ id: string; name: string }>;
  initialListId?: number;
  initialListName?: string;
}) {
  const [leads, setLeads] = useState<VicidialLead[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [listFilter, setListFilter] = useState(initialListId ? String(initialListId) : '');
  const [campaignFilter, setCampaignFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [suppressing, setSuppressing] = useState<Record<number, boolean>>({});
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [lists, setLists] = useState<Array<{ listId: number; listName: string; campaignId: string }>>([]);

  const [dialOpen, setDialOpen] = useState(false);
  const [dialPhone, setDialPhone] = useState('');
  const [dialCampaign, setDialCampaign] = useState('');
  const [dialLoading, setDialLoading] = useState(false);
  const [dialResult, setDialResult] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (listFilter) params.set('listId', listFilter);
      else if (campaignFilter) params.set('campaignId', campaignFilter);
      const data = await apiFetch<LeadsResponse>(`/api/v1/vicidial/leads?${params}`);
      setLeads(Array.isArray(data?.data) ? data.data : []);
      setTotal(typeof data?.total === 'number' ? data.total : 0);
      setError(null);
    } catch (err) { setError(resolveApiErrorMessage(err, {})); }
    finally { setLoading(false); }
  }, [page, search, statusFilter, listFilter, campaignFilter]);

  useEffect(() => { void load(); }, [load]);

  // Load lists for filter dropdown
  useEffect(() => {
    apiFetch<VicidialList[]>('/api/v1/vicidial/lists')
      .then((d) => Array.isArray(d) ? setLists(d.map((l) => ({ listId: l.listId, listName: l.listName, campaignId: l.campaignId }))) : null)
      .catch(() => null);
  }, []);

  const handleSuppress = async (id: number, suppress: boolean) => {
    setSuppressing((p) => ({ ...p, [id]: true }));
    try {
      await apiFetch(`/api/v1/vicidial/leads/${id}/suppress`, { method: 'POST', body: JSON.stringify({ suppress }) });
      setLeads((prev) => prev.map((l) => l.id === id ? { ...l, status: suppress ? 'DNC' : 'NEW' } : l));
    } catch (err) { setError(resolveApiErrorMessage(err, {})); }
    finally { setSuppressing((p) => ({ ...p, [id]: false })); }
  };

  const openDial = (phone: string, cid?: string) => {
    setDialPhone(phone); setDialCampaign(cid ?? campaigns[0]?.id ?? ''); setDialResult(null); setDialOpen(true);
  };
  const submitDial = async () => {
    if (!dialPhone.trim()) return;
    setDialLoading(true); setDialResult(null);
    try {
      const r = await apiFetch<{ success: boolean; message: string }>('/api/v1/vicidial/dial', {
        method: 'POST', body: JSON.stringify({ phone: dialPhone.trim(), campaignId: dialCampaign }),
      });
      setDialResult(r.success ? `✓ ${r.message}` : `✗ ${r.message}`);
    } catch (e) { setDialResult(`✗ ${String(e)}`); }
    finally { setDialLoading(false); }
  };

  const toggleExpand = (id: number) => {
    setExpanded((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };

  const totalPages = Math.ceil(total / LIMIT);
  const statusTabs = [
    { value: '', label: 'All' }, { value: 'NEW', label: 'New' }, { value: 'INCALL', label: 'In Call' },
    { value: 'CALLBK', label: 'Callback' }, { value: 'NA', label: 'No Answer' }, { value: 'DNC', label: 'DNC' },
  ];

  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-destructive">{error}</p>}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2">
        <div className="relative flex-1 min-w-[160px] max-w-xs">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input ref={searchRef} className="pl-8 h-8 text-sm" placeholder="Phone, name, email…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>

        {/* List filter */}
        <select value={listFilter} onChange={(e) => { setListFilter(e.target.value); setCampaignFilter(''); setPage(1); }}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring">
          <option value="">All Lists</option>
          {lists.map((l) => <option key={l.listId} value={String(l.listId)}>{l.listName} ({l.listId})</option>)}
        </select>

        {/* Campaign filter (only when no list filter) */}
        {!listFilter && campaigns.length > 0 && (
          <select value={campaignFilter} onChange={(e) => { setCampaignFilter(e.target.value); setPage(1); }}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring">
            <option value="">All Campaigns</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}

        {/* Status filter */}
        <div className="flex gap-1">
          {statusTabs.map(({ value, label }) => (
            <button key={value} onClick={() => { setStatusFilter(value); setPage(1); }}
              className={`px-2 py-0.5 rounded border text-xs font-medium transition-colors ${statusFilter === value ? 'bg-primary text-primary-foreground border-primary' : 'border-border bg-background hover:bg-muted text-muted-foreground'}`}>
              {label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-muted-foreground">{total.toLocaleString()} leads</span>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Table */}
      <Card className="border-border/60">
        <CardContent className="p-0">
          {loading && !leads.length ? (
            <div className="p-4 space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
          ) : leads.length === 0 ? (
            <div className="py-16 text-center">
              <PhoneMissed className="mx-auto h-10 w-10 text-muted-foreground/40 mb-3" />
              <p className="text-sm text-muted-foreground">
                {search || statusFilter ? 'No leads match your filters.' : 'Select a list or use the Lists tab to manage your calling lists.'}
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table className="text-xs [&_tr]:border-border/40">
                  <TableHeader>
                    <TableRow className="bg-muted/60 hover:bg-muted/60">
                      <TableHead className="w-8 py-2" />
                      <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider w-8">#</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider">Phone</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider">First</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider">Last</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider">Email</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider">List</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider">Status</TableHead>
                      <TableHead className="py-2 text-[10px] font-bold uppercase tracking-wider text-right">Called</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {leads.map((lead, i) => (
                      <>
                        <TableRow key={lead.id} className={`group cursor-pointer h-9 ${expanded.has(lead.id) ? 'bg-primary/5 border-l-2 border-l-primary' : 'hover:bg-muted/40'} ${lead.status === 'DNC' ? 'opacity-50' : ''}`} onClick={() => toggleExpand(lead.id)}>
                          <TableCell className="py-1 pl-3 pr-0">
                            {expanded.has(lead.id) ? <ChevronDown className="h-3.5 w-3.5 text-primary" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 group-hover:text-foreground" />}
                          </TableCell>
                          <TableCell className="py-1 text-muted-foreground font-mono text-[10px]">{(page - 1) * LIMIT + i + 1}</TableCell>
                          <TableCell className="py-1 font-mono font-semibold tracking-tight">{lead.phone}</TableCell>
                          <TableCell className="py-1">{lead.firstName || <span className="text-muted-foreground/60">—</span>}</TableCell>
                          <TableCell className="py-1">{lead.lastName || <span className="text-muted-foreground/60">—</span>}</TableCell>
                          <TableCell className="py-1 text-muted-foreground max-w-[140px] truncate">{lead.email || '—'}</TableCell>
                          <TableCell className="py-1 text-muted-foreground text-[10px] font-mono">{lead.listId}</TableCell>
                          <TableCell className="py-1">
                            <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-medium ${STATUS_COLOR[lead.status] ?? 'border-border bg-muted text-muted-foreground'}`}>
                              {STATUS_LABEL[lead.status] ?? lead.status}
                            </span>
                          </TableCell>
                          <TableCell className="py-1 text-right font-mono">{lead.calledCount}</TableCell>
                        </TableRow>
                        {expanded.has(lead.id) && (
                          <ExpandedLeadRow key={`exp-${lead.id}`} lead={lead} onDial={openDial} onSuppress={(id, s) => void handleSuppress(id, s)} />
                        )}
                      </>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-border/40 px-4 py-2">
                  <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                  <span className="text-xs text-muted-foreground">Page {page} of {totalPages}</span>
                  <Button variant="ghost" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Manual Dial Dialog */}
      <Dialog open={dialOpen} onOpenChange={setDialOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Manual Dial</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <label className="text-sm font-medium">Phone Number</label>
              <Input value={dialPhone} onChange={(e) => setDialPhone(e.target.value)} placeholder="+1234567890" />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Campaign</label>
              <select value={dialCampaign} onChange={(e) => setDialCampaign(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-1 focus:ring-ring">
                <option value="">— select campaign —</option>
                {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {dialResult && <p className={`text-sm font-medium ${dialResult.startsWith('✓') ? 'text-green-600' : 'text-destructive'}`}>{dialResult}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialOpen(false)}>Cancel</Button>
            <Button onClick={() => void submitDial()} disabled={dialLoading || !dialPhone.trim()}>
              <PhoneCall className="mr-2 h-4 w-4" />{dialLoading ? 'Dialing…' : 'Dial'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function LeadsPage() {
  const [tab, setTab] = useState<'lists' | 'leads'>('lists');
  const [campaigns, setCampaigns] = useState<Array<{ id: string; name: string }>>([]);
  const [jumpListId, setJumpListId] = useState<number | undefined>();
  const [jumpListName, setJumpListName] = useState<string | undefined>();

  useEffect(() => {
    apiFetch<Array<{ id: string; name: string }>>('/api/v1/vicidial/campaigns')
      .then((c) => Array.isArray(c) ? setCampaigns(c) : null)
      .catch(() => null);
  }, []);

  const handleViewLeads = (listId: number, listName: string) => {
    setJumpListId(listId);
    setJumpListName(listName);
    setTab('leads');
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Leads</h1>
          <p className="text-sm text-muted-foreground">Manage ViciDial calling lists and leads.</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 rounded-lg border border-border/60 bg-muted/30 p-1 w-fit">
        <button
          onClick={() => setTab('lists')}
          className={`flex items-center gap-1.5 px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${tab === 'lists' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
        >
          <List className="h-3.5 w-3.5" />Lists
        </button>
        <button
          onClick={() => setTab('leads')}
          className={`flex items-center gap-1.5 px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${tab === 'leads' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
        >
          <Users className="h-3.5 w-3.5" />Leads
          {jumpListName && tab !== 'leads' && <span className="ml-1 text-[10px] text-primary">({jumpListName})</span>}
        </button>
      </div>

      {tab === 'lists' && <ListsTab campaigns={campaigns} onViewLeads={handleViewLeads} />}
      {tab === 'leads' && <LeadsTab campaigns={campaigns} initialListId={jumpListId} initialListName={jumpListName} key={jumpListId} />}
    </motion.div>
  );
}
