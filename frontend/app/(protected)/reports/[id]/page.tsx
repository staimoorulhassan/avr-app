'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';

interface DispositionStat {
  dispositionCode: string;
  count: number;
  percentage: number;
}

interface CampaignReport {
  campaignId: string;
  from: string;
  to: string;
  totalDials: number;
  totalConnects: number;
  connectRate: number;
  totalOptOuts: number;
  totalCallbacks: number;
  avgDurationSeconds: number;
  dispositionBreakdown: DispositionStat[];
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
    </div>
  );
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

export default function CampaignReportPage() {
  const { id } = useParams<{ id: string }>();
  const [report, setReport] = useState<CampaignReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportJobId, setExportJobId] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<CampaignReport>(`/api/v1/reports/campaign/${id}`)
      .then(setReport)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await apiFetch<{ jobId?: string } | Blob>(
        `/api/v1/reports/campaign/${id}/export`,
      );
      if (res instanceof Blob) {
        const url = URL.createObjectURL(res);
        const a = document.createElement('a');
        a.href = url;
        a.download = `campaign-${id}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      } else if (res && 'jobId' in res && res.jobId) {
        setExportJobId(res.jobId);
      }
    } catch {
      // error handled by user seeing no file
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6">
        <p className="text-sm text-muted-foreground">Loading report…</p>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="p-6">
        <p className="text-sm text-destructive">Failed to load report.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Campaign Report</h1>
          <p className="text-xs text-muted-foreground">
            {new Date(report.from).toLocaleDateString()} —{' '}
            {new Date(report.to).toLocaleDateString()}
          </p>
        </div>
        <button
          className="rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
          disabled={exporting}
          onClick={() => void handleExport()}
        >
          {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>

      {exportJobId && (
        <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
          Large export queued — job ID: <span className="font-mono">{exportJobId}</span>. Download will be available when processing completes.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard label="Total Dials" value={report.totalDials} />
        <StatCard label="Connects" value={report.totalConnects} />
        <StatCard
          label="Connect Rate"
          value={`${(report.connectRate * 100).toFixed(1)}%`}
        />
        <StatCard label="Opt-Outs" value={report.totalOptOuts} />
        <StatCard label="Callbacks" value={report.totalCallbacks} />
      </div>

      <StatCard
        label="Avg Call Duration"
        value={formatDuration(report.avgDurationSeconds)}
      />

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Disposition Breakdown</h2>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Disposition</th>
                <th className="px-3 py-2 text-right font-medium">Count</th>
                <th className="px-3 py-2 text-right font-medium">%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {report.dispositionBreakdown.map((d) => (
                <tr key={d.dispositionCode} className="hover:bg-muted/20">
                  <td className="px-3 py-2 font-mono text-xs">
                    {d.dispositionCode}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {d.count}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {d.percentage.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
