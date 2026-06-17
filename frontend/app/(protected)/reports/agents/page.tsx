'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';

interface AgentReport {
  agentId: string;
  totalCalls: number;
  avgHandleTimeSeconds: number;
  dispositionBreakdown: Array<{
    dispositionCode: string;
    count: number;
    percentage: number;
  }>;
}

export default function AgentPerformancePage() {
  const searchParams = useSearchParams();
  const agentId = searchParams.get('agentId') ?? '';
  const [report, setReport] = useState<AgentReport | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!agentId) return;
    setLoading(true);
    apiFetch<AgentReport>(`/api/v1/reports/agent/${agentId}`)
      .then(setReport)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [agentId]);

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-xl font-bold">Agent Performance</h1>
      {!agentId && (
        <p className="text-sm text-muted-foreground">
          Pass <span className="font-mono">?agentId=...</span> to view a specific agent's report.
        </p>
      )}
      {loading && (
        <p className="text-sm text-muted-foreground">Loading…</p>
      )}
      {report && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Total Calls</p>
              <p className="mt-1 text-2xl font-bold">{report.totalCalls}</p>
            </div>
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Avg Handle Time</p>
              <p className="mt-1 text-2xl font-bold">
                {Math.round(report.avgHandleTimeSeconds / 60)}m{' '}
                {report.avgHandleTimeSeconds % 60}s
              </p>
            </div>
          </div>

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
                    <td className="px-3 py-2 font-mono text-xs">{d.dispositionCode}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{d.count}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{d.percentage.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
