'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BarChart3,
  RefreshCcw,
  Phone,
  Users,
  Activity,
  Server,
  CheckCircle2,
  XCircle,
  AlertCircle,
} from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { MonitorWidget } from '@/components/vicidial/monitor-widget';
import { CockpitBanner } from '@/components/voiceops/cockpit-banner';
import { fetchCockpitSnapshot } from '@/lib/voiceops-cockpit/transport';
import { getExitedContainers, getStoppedAgents, getTopFailure } from '@/lib/voiceops-cockpit/view-model';
import type { AgentDto, CallSummaryDto, CallSummaryResponse, DockerContainerDto, VicidialStatusDto } from '@/lib/voiceops-cockpit/types';
import { useCallsBoard } from '@/hooks/use-calls-board';
import { LiveCallCard } from '@/components/calling/live-call-card';
import { VerifierContextPanel } from '@/components/calling/verifier-context-panel';
import type { LiveCall } from '@/hooks/use-calls-board';

type CockpitActionStatus = 'idle' | 'pending' | 'success' | 'error';

const timeRangeOptions = ['1', '3', '6', '12'] as const;
type TimeRange = (typeof timeRangeOptions)[number];

export default function DashboardPage() {
  const { dictionary } = useI18n();
  const { user } = useAuth();
  const isReadOnly = user?.role === 'viewer';

  const [agents, setAgents] = useState<AgentDto[]>([]);
  const [containers, setContainers] = useState<DockerContainerDto[]>([]);
  const [calls, setCalls] = useState<CallSummaryDto[]>([]);
  const [callErrorCount, setCallErrorCount] = useState(0);
  const [summary, setSummary] = useState<CallSummaryResponse>({
    totalCalls: 0,
    averageDurationSeconds: 0,
  });
  const [vicidialStatus, setVicidialStatus] = useState<VicidialStatusDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<TimeRange>('1');
  const [agentFilter, setAgentFilter] = useState<string>('all');

  const [actionStatus, setActionStatus] = useState<CockpitActionStatus>('idle');
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const { liveCalls, connected: liveConnected } = useCallsBoard();
  const [verifierCall, setVerifierCall] = useState<LiveCall | null>(null);
  const [verifierOpen, setVerifierOpen] = useState(false);

  useEffect(() => {
    const transferring = Array.from(liveCalls.values()).find((c) => c.status === 'transferring');
    if (transferring) {
      setVerifierCall(transferring);
      setVerifierOpen(true);
    }
  }, [liveCalls]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snapshot = await fetchCockpitSnapshot(range, agentFilter);
      setAgents(snapshot.agents);
      setSummary(snapshot.summary);
      setCalls(snapshot.calls);
      setContainers(snapshot.containers);
      setCallErrorCount(snapshot.callErrorCount);
      setVicidialStatus(snapshot.vicidialStatus);
    } catch (err) {
      console.error(err);
      setError(dictionary.dashboard.errors.load);
    } finally {
      setLoading(false);
    }
  }, [agentFilter, dictionary.dashboard.errors.load, range]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const stoppedAgents = useMemo(() => getStoppedAgents(agents), [agents]);
  const exitedContainers = useMemo(() => getExitedContainers(containers), [containers]);

  const topFailure = useMemo(
    () =>
      getTopFailure({
        stoppedAgentsCount: stoppedAgents.length,
        exitedContainersCount: exitedContainers.length,
        callErrorCount,
        vicidialConnected: vicidialStatus == null || vicidialStatus.mysqlConnected || vicidialStatus.connected,
      }),
    [callErrorCount, exitedContainers.length, stoppedAgents.length, vicidialStatus],
  );

  const failureTitle = useMemo(() => {
    if (!topFailure) return dictionary.dashboard.cockpit.noFailures;
    switch (topFailure.key) {
      case 'agents':
        return dictionary.dashboard.cockpit.topFailures.agents(topFailure.count);
      case 'containers':
        return dictionary.dashboard.cockpit.topFailures.containers(topFailure.count);
      case 'calls':
        return dictionary.dashboard.cockpit.topFailures.calls(topFailure.count);
      case 'vicidial':
        return 'ViciDial MySQL unreachable — outbound dialing offline';
      default:
        return dictionary.dashboard.cockpit.noFailures;
    }
  }, [dictionary.dashboard.cockpit, topFailure]);

  const failureGuidance = useMemo(() => {
    if (!topFailure) return dictionary.dashboard.cockpit.healthyGuidance;
    switch (topFailure.key) {
      case 'agents':
        return dictionary.dashboard.cockpit.guidance.restartAgent;
      case 'containers':
        return dictionary.dashboard.cockpit.guidance.retryContainer;
      case 'calls':
        return dictionary.dashboard.cockpit.guidance.inspectCallErrors;
      case 'vicidial':
        return 'Check VICIDIAL_MYSQL_HOST env var. Ensure MySQL port 3306 is reachable from the backend container.';
      default:
        return dictionary.dashboard.cockpit.healthyGuidance;
    }
  }, [dictionary.dashboard.cockpit, topFailure]);

  const actionLabel = useMemo(() => {
    if (!topFailure) return null;
    if (topFailure.key === 'agents') return dictionary.dashboard.cockpit.actions.restart;
    if (topFailure.key === 'containers') return dictionary.dashboard.cockpit.actions.retry;
    return dictionary.dashboard.cockpit.actions.refresh;
  }, [dictionary.dashboard.cockpit.actions, topFailure]);

  const runTopFailureAction = useCallback(async () => {
    if (!topFailure) return;
    setActionStatus('pending');
    setActionMessage(null);
    try {
      if (topFailure.key === 'agents' && stoppedAgents[0]) {
        await apiFetch(`/agents/${stoppedAgents[0].id}/run`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
      } else if (topFailure.key === 'containers' && exitedContainers[0]) {
        await apiFetch(`/docker/containers/${exitedContainers[0].id}/pull`, {
          method: 'POST',
        });
      }
      await fetchData();
      setActionStatus('success');
      setActionMessage(dictionary.dashboard.cockpit.actionState.success);
    } catch (err) {
      setActionStatus('error');
      setActionMessage(
        err instanceof ApiError ? err.message : dictionary.dashboard.cockpit.actionState.error,
      );
    }
  }, [dictionary.dashboard.cockpit.actionState.error, dictionary.dashboard.cockpit.actionState.success, exitedContainers, fetchData, stoppedAgents, topFailure]);

  const agentOptions = useMemo(() => {
    const set = new Map<string, string>();
    agents.forEach((agent) => set.set(agent.id, agent.name));
    calls.forEach((call) => {
      if (call.agentId && !set.has(call.agentId)) {
        set.set(call.agentId, call.agentId);
      }
    });
    return Array.from(set.entries()).map(([value, label]) => ({ value, label }));
  }, [agents, calls]);

  const chartData = useMemo(() => {
    const buckets = new Map<string, number>();
    calls.forEach((call) => {
      const dateStr = call.startedAt ?? call.endedAt;
      if (!dateStr) return;
      const date = new Date(dateStr);
      if (Number.isNaN(date.getTime())) return;
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    });
    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, value]) => ({ label, value }));
  }, [calls]);

  const maxChartValue = useMemo(
    () => chartData.reduce((max, item) => Math.max(max, item.value), 0),
    [chartData],
  );

  const recentCalls = useMemo(() => calls.slice(0, 5), [calls]);
  const runningContainers = useMemo(
    () => containers.filter((c) => c.state === 'running').length,
    [containers],
  );

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{dictionary.dashboard.title}</h1>
          <p className="text-sm text-muted-foreground">{dictionary.dashboard.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="w-40">
            <Select value={range} onValueChange={(value) => setRange(value as TimeRange)}>
              <SelectTrigger>
                <SelectValue placeholder={dictionary.dashboard.filters.timeRange} />
              </SelectTrigger>
              <SelectContent>
                {timeRangeOptions.map((option) => (
                  <SelectItem key={option} value={option}>
                    {dictionary.dashboard.filters.ranges[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="w-48">
            <Select value={agentFilter} onValueChange={setAgentFilter}>
              <SelectTrigger>
                <SelectValue placeholder={dictionary.dashboard.filters.agent} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{dictionary.dashboard.filters.allAgents}</SelectItem>
                {agentOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button variant="outline" onClick={fetchData} disabled={loading}>
            <RefreshCcw className="mr-2 h-4 w-4" /> {dictionary.dashboard.filters.refresh}
          </Button>
        </div>
      </div>

      {/* Live Monitor Widget */}
      <MonitorWidget className="mb-2" intervalMs={30000} />

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <CockpitBanner
        isReadOnly={isReadOnly}
        topFailure={topFailure}
        failureTitle={failureTitle}
        failureGuidance={failureGuidance}
        actionLabel={actionLabel}
        actionStatus={actionStatus}
        actionMessage={actionMessage}
        readOnlyLabel={dictionary.dashboard.cockpit.readOnly}
        alertTitle={dictionary.dashboard.cockpit.alertTitle}
        healthyTitle={dictionary.dashboard.cockpit.healthyTitle}
        noFailuresLabel={dictionary.dashboard.cockpit.noFailures}
        healthyGuidance={dictionary.dashboard.cockpit.healthyGuidance}
        onAction={runTopFailureAction}
      />

      {/* ACS System Monitoring — 4 stat cards */}
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
        <Card className="border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Activity className="h-4 w-4" />
              Campaigns Active
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-10 w-24 rounded" />
            ) : (
              <div className="space-y-1">
                <div className="text-3xl font-semibold tracking-tight">
                  {vicidialStatus?.campaignCount ?? '—'}
                </div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  {vicidialStatus?.mysqlConnected ? (
                    <><CheckCircle2 className="h-3 w-3 text-green-500" /> ViciDial connected</>
                  ) : vicidialStatus != null ? (
                    <><XCircle className="h-3 w-3 text-red-500" /> ViciDial offline</>
                  ) : (
                    <><AlertCircle className="h-3 w-3 text-amber-500" /> Checking…</>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Users className="h-4 w-4" />
              Agents Online
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-10 w-24 rounded" />
            ) : (
              <div className="space-y-1">
                <div className="text-3xl font-semibold tracking-tight">
                  {vicidialStatus?.agents ?? '—'}
                </div>
                <div className="text-xs text-muted-foreground">Live in ViciDial</div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Phone className="h-4 w-4" />
              Live Calls
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-10 w-24 rounded" />
            ) : (
              <div className="space-y-1">
                <div className="text-3xl font-semibold tracking-tight">
                  {vicidialStatus?.activeCalls ?? '—'}
                </div>
                <div className="text-xs text-muted-foreground">Active right now</div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Server className="h-4 w-4" />
              Docker Containers
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-10 w-24 rounded" />
            ) : (
              <div className="space-y-1">
                <div className="text-3xl font-semibold tracking-tight">
                  {runningContainers}
                  <span className="text-lg font-normal text-muted-foreground">
                    /{containers.length}
                  </span>
                </div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  {exitedContainers.length === 0 ? (
                    <><CheckCircle2 className="h-3 w-3 text-green-500" /> All running</>
                  ) : (
                    <><AlertCircle className="h-3 w-3 text-amber-500" /> {exitedContainers.length} not running</>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Docker Containers Health Grid */}
      {(containers.length > 0 || loading) && (
        <Card className="border-border/60">
          <CardHeader>
            <CardTitle className="text-base">ACS Stack — Container Health</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <DetailSkeleton />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {containers.map((container) => (
                  <div
                    key={container.id}
                    className="flex items-center justify-between rounded-md border border-border/50 px-3 py-2"
                  >
                    <span className="truncate font-mono text-xs text-muted-foreground">
                      {container.name.replace(/^\//, '')}
                    </span>
                    <Badge
                      variant={container.state === 'running' ? 'default' : 'destructive'}
                      className="ml-2 shrink-0 text-[10px]"
                    >
                      {container.state}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="border-border/60 lg:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <CardTitle>{dictionary.dashboard.charts.callsPerMonth}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {dictionary.dashboard.filters.ranges[range]}
              </p>
            </div>
            <BarChart3 className="h-5 w-5 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-32 w-full rounded" />
            ) : chartData.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {dictionary.dashboard.charts.empty}
              </p>
            ) : (
              <div className="flex h-48 items-end gap-2">
                {chartData.map((item) => {
                  const height = maxChartValue > 0 ? (item.value / maxChartValue) * 100 : 0;
                  return (
                    <div key={item.label} className="flex flex-1 flex-col items-center justify-end gap-2">
                      <div className="text-xs font-medium text-muted-foreground">{item.value}</div>
                      <div
                        className="w-6 rounded-t-md bg-primary/70"
                        style={{ height: `${height}%`, minHeight: height > 0 ? '8px' : '2px' }}
                      />
                      <div className="text-xs text-muted-foreground">{item.label}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-border/60 lg:col-span-4">
          <CardHeader>
            <CardTitle>{dictionary.calls.title}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {loading ? (
              <DetailSkeleton />
            ) : recentCalls.length === 0 ? (
              <p className="text-sm text-muted-foreground">{dictionary.calls.empty}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{dictionary.calls.table.uuid}</TableHead>
                    <TableHead>{dictionary.calls.table.startedAt}</TableHead>
                    <TableHead>{dictionary.calls.table.duration}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentCalls.map((call) => (
                    <TableRow key={call.id}>
                      <TableCell className="max-w-[180px] truncate font-mono text-xs text-muted-foreground">
                        {call.uuid}
                      </TableCell>
                      <TableCell className="text-sm">{formatDateTime(call.startedAt)}</TableCell>
                      <TableCell className="text-sm">
                        {formatDurationFromRange(call.startedAt, call.endedAt, dictionary.calls.durationUnknown)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Active AI Calls */}
      <Card className="border-border/60">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Active AI Calls
            <span className="inline-flex items-center rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
              {liveCalls.size}
            </span>
            {liveConnected ? (
              <span className="h-2 w-2 rounded-full bg-green-500" title="Live" />
            ) : (
              <span className="h-2 w-2 rounded-full bg-gray-400" title="Disconnected" />
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {liveCalls.size === 0 ? (
            <p className="text-sm text-muted-foreground">No active AI calls</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from(liveCalls.values()).map((call) => (
                <LiveCallCard
                  key={call.id}
                  call={call}
                  onTransfer={(callId) => {
                    const c = liveCalls.get(callId);
                    if (c) { setVerifierCall(c); setVerifierOpen(true); }
                  }}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <VerifierContextPanel
        call={verifierCall}
        open={verifierOpen}
        onClose={() => setVerifierOpen(false)}
      />
    </motion.div>
  );
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString()}`;
}

function formatDurationFromRange(
  start: string | null,
  end: string | null,
  fallback: string,
): string {
  if (!start || !end) return fallback;
  const startDate = new Date(start);
  const endDate = new Date(end);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return fallback;
  const seconds = Math.max(0, Math.floor((endDate.getTime() - startDate.getTime()) / 1000));
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  return `${minutes}m ${remaining.toString().padStart(2, '0')}s`;
}

function DetailSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 5 }).map((_, idx) => (
        <Skeleton key={idx} className="h-4 w-full" />
      ))}
    </div>
  );
}
