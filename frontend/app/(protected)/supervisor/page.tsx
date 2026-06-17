'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { useCampaign } from '@/hooks/useCampaign';
import { LiveCallTable } from '@/components/calling/LiveCallTable';
import { CampaignControls } from '@/components/calling/CampaignControls';

interface Campaign {
  id: string;
  name: string;
  status: 'draft' | 'active' | 'paused' | 'completed';
  connectAlertThreshold: number | null;
}

function KpiCard({
  label,
  value,
  alert,
}: {
  label: string;
  value: string | number;
  alert?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border p-4 ${alert ? 'border-destructive bg-destructive/10' : 'border-border bg-card'}`}
    >
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={`mt-1 text-2xl font-bold tabular-nums ${alert ? 'text-destructive' : ''}`}
      >
        {value}
      </p>
    </div>
  );
}

function CampaignBoard({ campaign }: { campaign: Campaign }) {
  const [status, setStatus] = useState(campaign.status);
  const { kpi, isConnected } = useCampaign(
    status === 'active' || status === 'paused' ? campaign.id : null,
  );

  return (
    <section className="space-y-4 rounded-xl border border-border bg-muted/10 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{campaign.name}</h2>
          <p className="text-xs text-muted-foreground">
            {isConnected ? '● Live' : '○ Disconnected'}
          </p>
        </div>
        <CampaignControls
          campaignId={campaign.id}
          status={status}
          onStatusChange={setStatus}
        />
      </div>

      {kpi.alertFired && (
        <div className="rounded-md border border-destructive bg-destructive/10 px-3 py-2 text-sm text-destructive">
          Alert: Connect rate {(kpi.connectRate * 100).toFixed(1)}% below
          threshold{' '}
          {campaign.connectAlertThreshold
            ? `${(campaign.connectAlertThreshold * 100).toFixed(1)}%`
            : ''}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard label="Active Calls" value={kpi.activeCalls} />
        <KpiCard label="Calls / Hour" value={kpi.callsPerHour} />
        <KpiCard
          label="Connect Rate"
          value={`${(kpi.connectRate * 100).toFixed(1)}%`}
          alert={kpi.alertFired}
        />
        <KpiCard label="Opt-Outs" value={kpi.optOuts} />
      </div>
    </section>
  );
}

export default function SupervisorPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<Campaign[]>('/api/v1/campaigns')
      .then((data) => {
        setCampaigns(
          data.filter(
            (c) => c.status === 'active' || c.status === 'paused',
          ),
        );
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-xl font-bold">Supervisor Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Live campaign monitoring — KPIs refresh every 2 seconds
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Active Calls
        </h2>
        <LiveCallTable />
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Campaigns
        </h2>
        {loading && (
          <p className="text-sm text-muted-foreground">Loading campaigns…</p>
        )}
        {!loading && campaigns.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No active or paused campaigns
          </p>
        )}
        {campaigns.map((c) => (
          <CampaignBoard key={c.id} campaign={c} />
        ))}
      </section>
    </div>
  );
}
