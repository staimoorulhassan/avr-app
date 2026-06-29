'use client';

import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { motion } from 'framer-motion';
import { z } from 'zod';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Play, Square, PlusCircle, Waves, Pencil, Trash2, Shield,
  Users, RefreshCcw, UserPlus, ToggleLeft, ToggleRight, Headphones, PhoneCall,
} from 'lucide-react';
import { apiFetch, type PaginatedResponse } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { useI18n, type Dictionary } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/pagination';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

/* ─── AVR Agent types ─────────────────────────────────── */
interface ProviderDto {
  id: string;
  type: 'ASR' | 'LLM' | 'TTS' | 'STS';
  name: string;
}

type AgentMode = 'pipeline' | 'sts';

type AgentDto = {
  id: string;
  name: string;
  status: 'running' | 'stopped';
  mode: AgentMode;
  providerAsr?: ProviderDto | null;
  providerLlm?: ProviderDto | null;
  providerTts?: ProviderDto | null;
  providerSts?: ProviderDto | null;
};

/* ─── ViciDial Agent types ────────────────────────────── */
interface VicidialLiveAgent {
  user: string;
  fullName: string;
  campaignId: string;
  status: string;
  callsToday: number;
  loginTime: string | null;
  channel: string;
}

interface VicidialUser {
  user: string;
  fullName: string;
  userLevel: string;
  active: boolean;
  campaignId: string;
  email: string;
  phone: string;
}

/* ─── AVR Agent form ──────────────────────────────────── */
const createAgentSchema = (dict: Dictionary) =>
  z
    .object({
      name: z.string().min(2, dict.agents.validation.nameRequired),
      mode: z.enum(['pipeline', 'sts']),
      providerAsrId: z.string().optional(),
      providerLlmId: z.string().optional(),
      providerTtsId: z.string().optional(),
      providerStsId: z.string().optional(),
    })
    .superRefine((values, ctx) => {
      if (values.mode === 'sts') {
        if (!values.providerStsId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: dict.agents.validation.stsProviderRequired,
            path: ['providerStsId'],
          });
        }
        ['providerAsrId', 'providerLlmId', 'providerTtsId'].forEach((key) => {
          if (values[key as keyof typeof values]) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: dict.agents.validation.noExtraProviders,
              path: [key],
            });
          }
        });
      } else {
        if (!values.providerAsrId) ctx.addIssue({ code: z.ZodIssueCode.custom, message: dict.agents.validation.asrProviderRequired, path: ['providerAsrId'] });
        if (!values.providerLlmId) ctx.addIssue({ code: z.ZodIssueCode.custom, message: dict.agents.validation.llmProviderRequired, path: ['providerLlmId'] });
        if (!values.providerTtsId) ctx.addIssue({ code: z.ZodIssueCode.custom, message: dict.agents.validation.ttsProviderRequired, path: ['providerTtsId'] });
        if (values.providerStsId) ctx.addIssue({ code: z.ZodIssueCode.custom, message: dict.agents.validation.noStsInPipeline, path: ['providerStsId'] });
      }
    });

type AgentFormValues = z.infer<ReturnType<typeof createAgentSchema>>;

type ProviderSelectProps = {
  form: UseFormReturn<AgentFormValues>;
  name: keyof AgentFormValues;
  label: string;
  options: ProviderDto[];
  disabled?: boolean;
};

function ProviderSelect({ form, name, label, options, disabled }: ProviderSelectProps) {
  const { dictionary } = useI18n();
  return (
    <FormField
      control={form.control}
      name={name as 'providerAsrId'}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Select
              onValueChange={(value) => field.onChange(value === 'none' ? undefined : value)}
              value={field.value ?? 'none'}
              disabled={disabled}
            >
              <SelectTrigger>
                <SelectValue placeholder={dictionary.common.none}>
                  {field.value ? options.find((p) => p.id === field.value)?.name : dictionary.common.none}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{dictionary.common.none}</SelectItem>
                {options.map((provider) => (
                  <SelectItem key={provider.id} value={provider.id}>{provider.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/* ─── ViciDial Agent status badge ────────────────────── */
function ViciStatusBadge({ status }: { status: string }) {
  const s = status?.toUpperCase();
  if (s === 'INCALL') return <Badge className="bg-green-600 text-white">INCALL</Badge>;
  if (s === 'READY') return <Badge className="bg-blue-600 text-white">READY</Badge>;
  if (s === 'PAUSED') return <Badge className="bg-yellow-500 text-white">PAUSED</Badge>;
  if (s === 'DEAD' || s === 'LOGOUT') return <Badge variant="destructive">{s}</Badge>;
  return <Badge variant="secondary">{status || 'OFFLINE'}</Badge>;
}

/* ─── Live Listen Dialog ─────────────────────────────── */
function LiveListenDialog({ agent, onClose }: { agent: { user: string; fullName: string; channel: string; status: string }; onClose: () => void }) {
  const [extension, setExtension] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const handleListen = async () => {
    if (!extension.trim()) return;
    setSubmitting(true);
    try {
      const ch = encodeURIComponent(agent.channel || agent.user);
      const res = await apiFetch<{ success: boolean; message: string }>(`/api/v1/vicidial/calls/${ch}/listen`, {
        method: 'POST',
        body: JSON.stringify({ extension: extension.trim() }),
      });
      setResult(res.success ? `Listening on extension ${extension}` : (res.message ?? 'Failed'));
    } catch (err) {
      setResult(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="w-80 rounded-lg border border-border bg-background p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center gap-2">
          <Headphones className="h-5 w-5 text-blue-400" />
          <h3 className="font-semibold">Listen to Live Call</h3>
        </div>
        <div className="mb-1 flex items-center gap-2 rounded-md bg-muted/40 px-3 py-2 text-sm">
          <PhoneCall className="h-4 w-4 text-green-500 animate-pulse" />
          <span className="font-medium">{agent.fullName || agent.user}</span>
          <Badge className="ml-auto bg-green-600 text-white text-[10px]">INCALL</Badge>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">Enter your SIP extension to silently listen to this call. The agent and customer will not be notified.</p>
        {result ? (
          <div className="rounded-md bg-muted/40 p-3 text-sm text-center">
            {result}
            <Button variant="outline" size="sm" className="mt-3 w-full" onClick={onClose}>Close</Button>
          </div>
        ) : (
          <>
            <div className="mb-3">
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Your SIP Extension</label>
              <Input
                placeholder="e.g. 1001"
                value={extension}
                onChange={(e) => setExtension(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void handleListen(); }}
                autoFocus
              />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="flex-1" onClick={onClose}>Cancel</Button>
              <Button size="sm" className="flex-1 bg-blue-600 hover:bg-blue-700" onClick={() => void handleListen()} disabled={submitting || !extension.trim()}>
                <Headphones className="mr-2 h-3.5 w-3.5" />
                {submitting ? 'Connecting…' : 'Listen'}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ─── ViciDial Agents Tab ────────────────────────────── */
function VicidialAgentsTab({ isReadOnly }: { isReadOnly: boolean }) {
  const [liveAgents, setLiveAgents] = useState<VicidialLiveAgent[]>([]);
  const [allUsers, setAllUsers] = useState<VicidialUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [togglingUser, setTogglingUser] = useState<string | null>(null);
  const [deletingUser, setDeletingUser] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VicidialUser | null>(null);
  const [listenTarget, setListenTarget] = useState<{ user: string; fullName: string; channel: string; status: string } | null>(null);

  const [campaigns, setCampaigns] = useState<{ id: string; name: string }[]>([]);

  const createForm = useForm({
    defaultValues: {
      user: '',
      pass: '',
      fullName: '',
      email: '',
      campaignId: '',
      userLevel: '1',
    },
  });

  const loadData = useCallback(async () => {
    try {
      const [realtimeRes, usersRes, campRes] = await Promise.allSettled([
        apiFetch<{ agents: VicidialLiveAgent[] }>('/api/v1/vicidial/realtime'),
        apiFetch<VicidialUser[]>('/api/v1/vicidial/users'),
        apiFetch<{ id: string; name: string }[]>('/api/v1/vicidial/campaigns'),
      ]);
      if (realtimeRes.status === 'fulfilled') {
        // Map realtime agent fields to VicidialLiveAgent
        const rawAgents = realtimeRes.value?.agents ?? [];
        setLiveAgents(rawAgents.map((a: any) => ({
          user: a.user,
          fullName: a.fullName ?? a.user,
          campaignId: a.campaignId ?? '',
          status: a.status ?? 'READY',
          callsToday: a.callsToday ?? 0,
          loginTime: a.lastStateChange ?? null,
          channel: a.channel ?? '',
        })));
      }
      if (usersRes.status === 'fulfilled') setAllUsers(usersRes.value);
      if (campRes.status === 'fulfilled') setCampaigns(campRes.value);
      setError(null);
    } catch {
      setError('Failed to load ViciDial agent data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  // 5-second auto-refresh for live agent status
  useEffect(() => {
    const id = window.setInterval(() => { void loadData(); }, 5000);
    return () => window.clearInterval(id);
  }, [loadData]);

  const handleCreate = createForm.handleSubmit(async (values) => {
    if (isReadOnly) return;
    setCreating(true);
    try {
      await apiFetch('/api/v1/vicidial/users', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setCreateOpen(false);
      createForm.reset();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create agent');
    } finally {
      setCreating(false);
    }
  });

  const toggleUser = async (user: string, active: boolean) => {
    if (isReadOnly) return;
    setTogglingUser(user);
    try {
      await apiFetch(`/api/v1/vicidial/users/${user}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ active }),
      });
      await loadData();
    } catch {
      setError('Toggle failed');
    } finally {
      setTogglingUser(null);
    }
  };

  const deleteUser = async () => {
    if (!deleteTarget || isReadOnly) return;
    setDeletingUser(deleteTarget.user);
    try {
      await apiFetch(`/api/v1/vicidial/users/${deleteTarget.user}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadData();
    } catch {
      setError('Delete failed');
    } finally {
      setDeletingUser(null);
    }
  };

  // Build map of live status by user
  const liveMap = useMemo(() => {
    const m = new Map<string, VicidialLiveAgent>();
    liveAgents.forEach((a) => m.set(a.user, a));
    return m;
  }, [liveAgents]);

  if (loading) return <CardSkeleton />;

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-destructive">{error}</p>}

      {/* Live agents summary */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded-md border border-border/50 bg-muted/40 px-3 py-1.5 text-sm">
          <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
          <span className="font-medium">{liveAgents.length}</span>
          <span className="text-muted-foreground">agents live right now</span>
        </div>
        <div className="flex items-center gap-2 rounded-md border border-border/50 bg-muted/40 px-3 py-1.5 text-sm">
          <Users className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="font-medium">{allUsers.length}</span>
          <span className="text-muted-foreground">total ViciDial users</span>
        </div>
        <Button variant="outline" size="sm" onClick={loadData}>
          <RefreshCcw className="mr-2 h-3.5 w-3.5" /> Refresh
        </Button>
        {!isReadOnly && (
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <UserPlus className="mr-2 h-3.5 w-3.5" /> New ViciDial Agent
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[460px]">
              <DialogHeader>
                <DialogTitle>Create ViciDial Agent</DialogTitle>
                <DialogDescription>
                  Create a new ViciDial user account that can log in as an AI agent.
                </DialogDescription>
              </DialogHeader>
              <form className="space-y-3" onSubmit={handleCreate}>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium">Username *</label>
                    <Input placeholder="ai_agent1" {...createForm.register('user', { required: true })} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium">Password *</label>
                    <Input type="password" placeholder="••••••••" {...createForm.register('pass', { required: true })} />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Full Name *</label>
                  <Input placeholder="AI Agent 1" {...createForm.register('fullName', { required: true })} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Email</label>
                  <Input type="email" placeholder="agent@example.com" {...createForm.register('email')} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium">Default Campaign</label>
                    <select
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      {...createForm.register('campaignId')}
                    >
                      <option value="">— none —</option>
                      {campaigns.map((c) => (
                        <option key={c.id} value={c.id}>{c.name} ({c.id})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium">User Level</label>
                    <select
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      {...createForm.register('userLevel')}
                    >
                      <option value="1">1 — Agent</option>
                      <option value="4">4 — Supervisor</option>
                      <option value="7">7 — Manager</option>
                      <option value="9">9 — Admin</option>
                    </select>
                  </div>
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={creating}>
                    {creating ? 'Creating…' : 'Create Agent'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </div>

      {/* All ViciDial users table — shows live status when logged in */}
      <Card className="border-border/60">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">All ViciDial Agents</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {allUsers.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No ViciDial users found. Create one above.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Username</TableHead>
                  <TableHead>Full Name</TableHead>
                  <TableHead>Live Status</TableHead>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Calls Today</TableHead>
                  <TableHead>Login Time</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {allUsers.map((u) => {
                  const live = liveMap.get(u.user);
                  return (
                    <TableRow key={u.user}>
                      <TableCell className="font-mono text-xs font-medium">{u.user}</TableCell>
                      <TableCell>{u.fullName || '—'}</TableCell>
                      <TableCell>
                        {live ? (
                          <ViciStatusBadge status={live.status} />
                        ) : (
                          <Badge variant="outline" className="text-muted-foreground">OFFLINE</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {live?.campaignId || u.campaignId || '—'}
                      </TableCell>
                      <TableCell className="text-center">{live?.callsToday ?? '—'}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {live?.loginTime ? new Date(live.loginTime).toLocaleTimeString() : '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant={u.active ? 'default' : 'secondary'}>
                          {u.active ? 'Active' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-2">
                          {live?.status?.toUpperCase() === 'INCALL' && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="border-blue-600/50 text-blue-400 hover:bg-blue-950/30"
                              onClick={() => setListenTarget({ user: u.user, fullName: u.fullName, channel: live.channel || u.user, status: live.status })}
                              title="Listen to live call"
                            >
                              <Headphones className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {!isReadOnly && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={togglingUser === u.user}
                                onClick={() => toggleUser(u.user, !u.active)}
                                title={u.active ? 'Deactivate' : 'Activate'}
                              >
                                {u.active ? (
                                  <ToggleRight className="h-3.5 w-3.5 text-green-500" />
                                ) : (
                                  <ToggleLeft className="h-3.5 w-3.5 text-muted-foreground" />
                                )}
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={deletingUser === u.user}
                                onClick={() => setDeleteTarget(u)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Live-only view — agents currently logged in */}
      {liveAgents.length > 0 && (
        <Card className="border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
              Live Right Now ({liveAgents.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {liveAgents.map((a) => (
                <div
                  key={a.user}
                  className="flex flex-col gap-1 rounded-md border border-border/50 px-3 py-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-medium">{a.user}</span>
                    <ViciStatusBadge status={a.status} />
                  </div>
                  <span className="text-xs text-muted-foreground truncate">{a.fullName}</span>
                  <span className="text-xs text-muted-foreground">
                    {a.campaignId} · {a.callsToday} calls
                  </span>
                  {a.status?.toUpperCase() === 'INCALL' && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-1 h-6 text-[10px] border-blue-600/50 text-blue-400 hover:bg-blue-950/30"
                      onClick={() => setListenTarget({ user: a.user, fullName: a.fullName, channel: a.channel || a.user, status: a.status })}
                    >
                      <Headphones className="mr-1 h-3 w-3" /> Listen Live
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Live Listen dialog */}
      {listenTarget && (
        <LiveListenDialog agent={listenTarget} onClose={() => setListenTarget(null)} />
      )}

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete ViciDial Agent</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently delete user <strong>{deleteTarget?.user}</strong> ({deleteTarget?.fullName}) from ViciDial?
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={deleteUser}
              disabled={!!deletingUser}
            >
              {deletingUser ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/* ─── Main Page ───────────────────────────────────────── */
export default function AgentsPage() {
  const [agents, setAgents] = useState<AgentDto[]>([]);
  const [providers, setProviders] = useState<ProviderDto[]>([]);
  const [pagination, setPagination] = useState({
    page: 1, limit: 10, total: 0, hasNextPage: false, hasPreviousPage: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionMap, setActionMap] = useState<Record<string, boolean>>({});
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<AgentDto | null>(null);
  const [updating, setUpdating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AgentDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'vicidial' | 'avr'>('vicidial');
  const { dictionary } = useI18n();
  const { user } = useAuth();
  const isReadOnly = user?.role === 'viewer';

  const apiErrorOptions = useMemo(
    () => ({ authRequired: dictionary.common.errors.authRequired, forbidden: dictionary.common.errors.forbidden }),
    [dictionary.common.errors],
  );

  const agentSchema = useMemo(() => createAgentSchema(dictionary), [dictionary]);

  const form = useForm<AgentFormValues>({
    resolver: zodResolver(agentSchema),
    defaultValues: { name: '', mode: 'sts', providerAsrId: undefined, providerLlmId: undefined, providerTtsId: undefined, providerStsId: undefined },
  });

  const editForm = useForm<AgentFormValues>({
    resolver: zodResolver(agentSchema),
    defaultValues: { name: '', mode: 'pipeline', providerAsrId: undefined, providerLlmId: undefined, providerTtsId: undefined, providerStsId: undefined },
  });

  const providerOptions = useMemo(() => {
    const grouped: Record<ProviderDto['type'], ProviderDto[]> = { ASR: [], LLM: [], TTS: [], STS: [] };
    providers.forEach((p) => grouped[p.type].push(p));
    return grouped;
  }, [providers]);

  const createMode = form.watch('mode');
  const editMode = editForm.watch('mode');

  useEffect(() => {
    if (createMode === 'sts') { form.setValue('providerAsrId', undefined); form.setValue('providerLlmId', undefined); form.setValue('providerTtsId', undefined); }
    else form.setValue('providerStsId', undefined);
  }, [createMode, form]);

  useEffect(() => {
    if (editMode === 'sts') { editForm.setValue('providerAsrId', undefined); editForm.setValue('providerLlmId', undefined); editForm.setValue('providerTtsId', undefined); }
    else editForm.setValue('providerStsId', undefined);
  }, [editMode, editForm]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [agentsRes, providersRes] = await Promise.all([
        apiFetch<PaginatedResponse<AgentDto>>('/agents', { query: { page: pagination.page, limit: pagination.limit }, paginated: true }),
        apiFetch<PaginatedResponse<ProviderDto>>('/providers', { query: { page: 1, limit: 100 }, paginated: true }),
      ]);
      setAgents(agentsRes.data);
      setPagination({ page: agentsRes.page, limit: agentsRes.limit, total: agentsRes.total, hasNextPage: agentsRes.hasNextPage, hasPreviousPage: agentsRes.hasPreviousPage });
      setProviders(providersRes.data);
      setError(null);
    } catch (err) {
      setError(resolveApiErrorMessage(err, { ...apiErrorOptions, fallback: dictionary.agents.errors.load }));
    } finally {
      setLoading(false);
    }
  }, [apiErrorOptions, dictionary.agents.errors.load, pagination.limit, pagination.page]);

  useEffect(() => { void loadData(); }, [loadData]);
  useEffect(() => {
    const id = window.setInterval(() => { void loadData(); }, 5000);
    return () => window.clearInterval(id);
  }, [loadData]);

  const toRequestBody = (values: AgentFormValues) => ({
    name: values.name, mode: values.mode,
    providerAsrId: values.providerAsrId || undefined,
    providerLlmId: values.providerLlmId || undefined,
    providerTtsId: values.providerTtsId || undefined,
    providerStsId: values.providerStsId || undefined,
  });

  const onSubmit = async (values: AgentFormValues) => {
    if (isReadOnly) return;
    setSubmitting(true);
    try {
      await apiFetch<AgentDto>('/agents', { method: 'POST', body: JSON.stringify(toRequestBody(values)) });
      setDialogOpen(false);
      form.reset({ name: '', mode: 'sts', providerAsrId: undefined, providerLlmId: undefined, providerTtsId: undefined, providerStsId: undefined });
      await loadData();
    } catch (err) {
      setError(resolveApiErrorMessage(err, { ...apiErrorOptions, fallback: dictionary.agents.errors.create }));
    } finally {
      setSubmitting(false);
    }
  };

  const openEditDialog = (agent: AgentDto) => {
    if (isReadOnly) return;
    setError(null);
    setEditingAgent(agent);
    editForm.reset({ name: agent.name, mode: agent.mode, providerAsrId: agent.providerAsr?.id, providerLlmId: agent.providerLlm?.id, providerTtsId: agent.providerTts?.id, providerStsId: agent.providerSts?.id });
    setEditDialogOpen(true);
  };

  const handleUpdate = async (values: AgentFormValues) => {
    if (!editingAgent || isReadOnly) return;
    setUpdating(true);
    try {
      await apiFetch<AgentDto>(`/agents/${editingAgent.id}`, { method: 'PUT', body: JSON.stringify(toRequestBody(values)) });
      setEditDialogOpen(false);
      setEditingAgent(null);
      await loadData();
    } catch (err) {
      setError(resolveApiErrorMessage(err, { ...apiErrorOptions, fallback: dictionary.agents.errors.update }));
    } finally {
      setUpdating(false);
    }
  };

  const handleDelete = async (event?: MouseEvent<HTMLButtonElement>) => {
    event?.preventDefault();
    if (!deleteTarget || isReadOnly) return;
    setDeleting(true);
    try {
      await apiFetch(`/agents/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setDeleteDialogOpen(false);
      await loadData();
    } catch (err) {
      setError(resolveApiErrorMessage(err, { ...apiErrorOptions, fallback: dictionary.agents.errors.delete }));
    } finally {
      setDeleting(false);
    }
  };

  const triggerAction = async (id: string, action: 'run' | 'stop') => {
    if (isReadOnly) return;
    setActionMap((prev) => ({ ...prev, [id]: true }));
    try {
      await apiFetch(`/agents/${id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
      await loadData();
    } catch (err) {
      setError(resolveApiErrorMessage(err, { ...apiErrorOptions, fallback: dictionary.agents.errors.action }));
    } finally {
      setActionMap((prev) => ({ ...prev, [id]: false }));
    }
  };

  const renderProvider = (provider?: ProviderDto | null) => provider ? `${provider.name} (${provider.type})` : '—';

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{dictionary.agents.title}</h1>
          <p className="text-sm text-muted-foreground">Manage AVR pipeline agents and ViciDial call-center agents.</p>
        </div>
        {isReadOnly && (
          <div className="flex items-center gap-2 rounded-md border border-border/60 bg-muted px-3 py-2 text-xs text-muted-foreground">
            <Shield className="h-4 w-4" />
            {dictionary.agents.notices.readOnly}
          </div>
        )}
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {/* Tab switcher */}
      <div className="flex gap-1 rounded-lg border border-border/60 bg-muted/40 p-1 w-fit">
        <button
          onClick={() => setActiveTab('vicidial')}
          className={`flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${activeTab === 'vicidial' ? 'bg-background shadow text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
        >
          <Users className="h-4 w-4" />
          ViciDial Agents
        </button>
        <button
          onClick={() => setActiveTab('avr')}
          className={`flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${activeTab === 'avr' ? 'bg-background shadow text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
        >
          <Waves className="h-4 w-4" />
          AVR Pipeline Agents
        </button>
      </div>

      {activeTab === 'vicidial' && (
        <div className="mt-2">
          <VicidialAgentsTab isReadOnly={isReadOnly} />
        </div>
      )}

      {activeTab === 'avr' && (
        <div className="mt-2">
          <div className="flex justify-end mb-4">
            {!isReadOnly && (
              <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogTrigger asChild>
                  <Button>
                    <PlusCircle className="mr-2 h-4 w-4" /> {dictionary.agents.new}
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-[520px]">
                  <DialogHeader>
                    <DialogTitle>{dictionary.agents.createTitle}</DialogTitle>
                    <DialogDescription>{dictionary.agents.createDescription}</DialogDescription>
                  </DialogHeader>
                  <Form {...form}>
                    <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)}>
                      <FormField control={form.control} name="mode" render={({ field }) => (
                        <FormItem>
                          <FormLabel>{dictionary.agents.modeLabel}</FormLabel>
                          <FormControl>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <SelectTrigger><SelectValue>{dictionary.agents.modes[field.value as AgentMode]}</SelectValue></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="pipeline">{dictionary.agents.modes.pipeline}</SelectItem>
                                <SelectItem value="sts">{dictionary.agents.modes.sts}</SelectItem>
                              </SelectContent>
                            </Select>
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="name" render={({ field }) => (
                        <FormItem>
                          <FormLabel>{dictionary.agents.fields.name}</FormLabel>
                          <FormControl><Input placeholder={dictionary.agents.placeholders.name} {...field} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      {createMode === 'pipeline' && <>
                        <ProviderSelect form={form} name="providerAsrId" label={dictionary.agents.fields.providerAsr} options={providerOptions.ASR} />
                        <ProviderSelect form={form} name="providerLlmId" label={dictionary.agents.fields.providerLlm} options={providerOptions.LLM} />
                        <ProviderSelect form={form} name="providerTtsId" label={dictionary.agents.fields.providerTts} options={providerOptions.TTS} />
                      </>}
                      {createMode === 'sts' && <ProviderSelect form={form} name="providerStsId" label={dictionary.agents.fields.providerSts} options={providerOptions.STS} />}
                      <DialogFooter>
                        <Button type="submit" disabled={submitting || isReadOnly}>{dictionary.agents.buttons.create}</Button>
                      </DialogFooter>
                    </form>
                  </Form>
                </DialogContent>
              </Dialog>
            )}
          </div>

          <Card className="border-border/60">
            <CardHeader><CardTitle>{dictionary.agents.title}</CardTitle></CardHeader>
            <CardContent>
              {loading ? <CardSkeleton /> : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{dictionary.agents.table.id}</TableHead>
                        <TableHead>{dictionary.agents.table.name}</TableHead>
                        <TableHead>{dictionary.agents.table.status}</TableHead>
                        <TableHead>{dictionary.agents.table.providerAsr}</TableHead>
                        <TableHead>{dictionary.agents.table.providerLlm}</TableHead>
                        <TableHead>{dictionary.agents.table.providerTts}</TableHead>
                        <TableHead>{dictionary.agents.table.providerSts}</TableHead>
                        <TableHead className="text-right">{dictionary.agents.table.actions}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {agents.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={8} className="text-center text-sm text-muted-foreground py-8">
                            No AVR pipeline agents created yet. Use "New agent" to create one.
                          </TableCell>
                        </TableRow>
                      )}
                      {agents.map((agent) => (
                        <TableRow key={agent.id}>
                          <TableCell className="max-w-[180px] truncate font-mono text-xs text-muted-foreground">{agent.id}</TableCell>
                          <TableCell className="font-medium">{agent.name}</TableCell>
                          <TableCell>
                            <Badge variant={agent.status === 'running' ? 'default' : 'secondary'}>
                              <Waves className="mr-2 h-3 w-3" />
                              {dictionary.common.status[agent.status]}
                            </Badge>
                          </TableCell>
                          <TableCell>{renderProvider(agent.providerAsr)}</TableCell>
                          <TableCell>{renderProvider(agent.providerLlm)}</TableCell>
                          <TableCell>{renderProvider(agent.providerTts)}</TableCell>
                          <TableCell>{renderProvider(agent.providerSts)}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex flex-wrap justify-end gap-2">
                              <Button size="sm" variant="outline" disabled={isReadOnly || actionMap[agent.id]} onClick={() => triggerAction(agent.id, 'run')}>
                                <Play className="mr-2 h-3 w-3" /> {dictionary.common.buttons.run}
                              </Button>
                              <Button size="sm" variant="secondary" disabled={isReadOnly || actionMap[agent.id]} onClick={() => triggerAction(agent.id, 'stop')}>
                                <Square className="mr-2 h-3 w-3" /> {dictionary.common.buttons.stop}
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => openEditDialog(agent)} disabled={isReadOnly}>
                                <Pencil className="mr-2 h-3 w-3" /> {dictionary.common.buttons.edit}
                              </Button>
                              <Button size="sm" variant="destructive" disabled={isReadOnly || (deleting && deleteTarget?.id === agent.id)}
                                onClick={() => { setError(null); setDeleteTarget(agent); setDeleteDialogOpen(true); }}>
                                <Trash2 className="mr-2 h-3 w-3" /> {dictionary.common.buttons.delete}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <TablePagination
                    page={pagination.page} limit={pagination.limit} total={pagination.total}
                    hasNextPage={pagination.hasNextPage} hasPreviousPage={pagination.hasPreviousPage}
                    labels={dictionary.pagination} pageSizeOptions={[10, 25, 50]}
                    onPageSizeChange={(limit) => setPagination((prev) => ({ ...prev, limit, page: 1 }))}
                    onPageChange={(page) => setPagination((prev) => ({ ...prev, page }))}
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Edit dialog */}
          <Dialog open={editDialogOpen} onOpenChange={(open) => { setEditDialogOpen(open); if (!open) setEditingAgent(null); }}>
            <DialogContent className="sm:max-w-[520px]">
              <DialogHeader>
                <DialogTitle>{dictionary.agents.editTitle}</DialogTitle>
                <DialogDescription>{dictionary.agents.editDescription}</DialogDescription>
              </DialogHeader>
              <Form {...editForm}>
                <form className="space-y-4" onSubmit={editForm.handleSubmit(handleUpdate)}>
                  <FormField control={editForm.control} name="mode" render={({ field }) => (
                    <FormItem>
                      <FormLabel>{dictionary.agents.modeLabel}</FormLabel>
                      <FormControl>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <SelectTrigger><SelectValue>{dictionary.agents.modes[field.value as AgentMode]}</SelectValue></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pipeline">{dictionary.agents.modes.pipeline}</SelectItem>
                            <SelectItem value="sts">{dictionary.agents.modes.sts}</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={editForm.control} name="name" render={({ field }) => (
                    <FormItem>
                      <FormLabel>{dictionary.agents.fields.name}</FormLabel>
                      <FormControl><Input placeholder={dictionary.agents.placeholders.name} {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  {editMode === 'pipeline' && <>
                    <ProviderSelect form={editForm} name="providerAsrId" label={dictionary.agents.fields.providerAsr} options={providerOptions.ASR} />
                    <ProviderSelect form={editForm} name="providerLlmId" label={dictionary.agents.fields.providerLlm} options={providerOptions.LLM} />
                    <ProviderSelect form={editForm} name="providerTtsId" label={dictionary.agents.fields.providerTts} options={providerOptions.TTS} />
                  </>}
                  {editMode === 'sts' && <ProviderSelect form={editForm} name="providerStsId" label={dictionary.agents.fields.providerSts} options={providerOptions.STS} />}
                  <DialogFooter>
                    <Button type="submit" disabled={updating || isReadOnly}>{dictionary.agents.buttons.update}</Button>
                  </DialogFooter>
                </form>
              </Form>
            </DialogContent>
          </Dialog>

          {/* Delete confirmation */}
          <AlertDialog open={deleteDialogOpen} onOpenChange={(open) => { setDeleteDialogOpen(open); if (!open) setDeleteTarget(null); }}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{dictionary.agents.delete.title}</AlertDialogTitle>
                <AlertDialogDescription>
                  {dictionary.agents.delete.description.replace('{name}', deleteTarget ? ` ${deleteTarget.name}` : '')}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isReadOnly || deleting}>{dictionary.common.buttons.cancel}</AlertDialogCancel>
                <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={handleDelete} disabled={isReadOnly || deleting}>
                  {deleting ? dictionary.agents.delete.processing : dictionary.agents.delete.confirm}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </motion.div>
  );
}

function CardSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 3 }).map((_, idx) => (
        <Skeleton key={idx} className="h-12 w-full" />
      ))}
    </div>
  );
}
