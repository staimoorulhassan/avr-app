import { apiFetch, type PaginatedResponse } from '@/lib/api';
import type {
  AgentDto,
  CallDetailDto,
  CallSummaryDto,
  CallSummaryResponse,
  CockpitSnapshot,
  DockerContainerDto,
  TrunkDto,
  VicidialStatusDto,
} from './types';

function isFailureEvent(detail: CallDetailDto): boolean {
  return (detail.events ?? []).some((event) => {
    if (event.type === 'interruption') {
      return true;
    }
    const payload = event.payload;
    if (!payload || typeof payload !== 'object') {
      return false;
    }
    const text = JSON.stringify(payload).toLowerCase();
    return text.includes('error') || text.includes('failed') || text.includes('timeout');
  });
}

export async function fetchCockpitSnapshot(
  range: string,
  agentFilter: string,
): Promise<CockpitSnapshot> {
  const params = new URLSearchParams();
  params.append('range', range);
  if (agentFilter !== 'all') {
    params.append('agentId', agentFilter);
  }
  const query = params.toString();

  // Use allSettled so a single failing endpoint doesn't black out the whole dashboard
  const [agentsRes, summaryRes, callsRes, dockerRes, vicidialRes] = await Promise.allSettled([
    apiFetch<PaginatedResponse<AgentDto>>('/agents', {
      query: { page: 1, limit: 100 },
      paginated: true,
    }),
    apiFetch<CallSummaryResponse>(`/webhooks/summary?${query}`),
    apiFetch<PaginatedResponse<CallSummaryDto>>(`/webhooks/calls?${query}&page=1&limit=20`, {
      paginated: true,
    }),
    apiFetch<DockerContainerDto[]>('/docker/containers'),
    apiFetch<VicidialStatusDto>('/api/v1/vicidial/status'),
  ]);

  const agentsData: AgentDto[] = agentsRes.status === 'fulfilled' ? (agentsRes.value.data ?? []) : [];
  const summaryData: CallSummaryResponse =
    summaryRes.status === 'fulfilled'
      ? summaryRes.value
      : { totalCalls: 0, averageDurationSeconds: 0 };
  const calls: CallSummaryDto[] =
    callsRes.status === 'fulfilled' ? (callsRes.value.data ?? []) : [];
  const containersRaw: DockerContainerDto[] =
    dockerRes.status === 'fulfilled' ? dockerRes.value : [];
  const vicidialStatus: VicidialStatusDto | null =
    vicidialRes.status === 'fulfilled' ? vicidialRes.value : null;

  const details = await Promise.allSettled(
    calls.slice(0, 10).map((call) => apiFetch<CallDetailDto>(`/webhooks/calls/${call.id}`)),
  );

  const callErrorCount = details.reduce((count, result) => {
    if (result.status !== 'fulfilled') {
      return count;
    }
    return isFailureEvent(result.value) ? count + 1 : count;
  }, 0);

  // Include both avr- and acs- prefixed containers (avr-core, avr-ami, acs-postgres, acs-redis …)
  const containers = containersRaw.filter(
    (c) => c.name.startsWith('/avr-') || c.name.startsWith('/acs-'),
  );

  return {
    agents: agentsData,
    summary: summaryData,
    calls,
    trunks: [] as TrunkDto[],
    containers,
    callErrorCount,
    vicidialStatus,
  };
}
