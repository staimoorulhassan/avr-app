'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';

interface ComplianceRow {
  id: string;
  campaign_id: string;
  lead_id: string;
  check_type: string;
  result: string;
  reason: string | null;
  created_at: string;
}

interface ComplianceResponse {
  rows: ComplianceRow[];
  total: number;
  page: number;
}

const PAGE_SIZE = 50;

export default function ComplianceAuditPage() {
  const searchParams = useSearchParams();
  const campaignId = searchParams.get('campaignId') ?? '';
  const [data, setData] = useState<ComplianceResponse | null>(null);
  const [page, setPage] = useState(1);
  const [checkType, setCheckType] = useState('');
  const [result, setResult] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!campaignId) return;
    setLoading(true);
    const params = new URLSearchParams({ page: String(page) });
    if (checkType) params.set('checkType', checkType);
    if (result) params.set('result', result);

    apiFetch<ComplianceResponse>(
      `/api/v1/reports/compliance/${campaignId}?${params.toString()}`,
    )
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [campaignId, page, checkType, result]);

  const totalPages = data ? Math.ceil(data.total / PAGE_SIZE) : 1;

  return (
    <div className="space-y-4 p-6">
      <h1 className="text-xl font-bold">Compliance Audit Log</h1>

      {!campaignId && (
        <p className="text-sm text-muted-foreground">
          Pass <span className="font-mono">?campaignId=...</span> to view compliance logs.
        </p>
      )}

      {campaignId && (
        <>
          <div className="flex flex-wrap gap-3">
            <input
              className="h-8 rounded-md border border-border bg-background px-2 text-sm"
              placeholder="Filter: checkType"
              value={checkType}
              onChange={(e) => { setCheckType(e.target.value); setPage(1); }}
            />
            <input
              className="h-8 rounded-md border border-border bg-background px-2 text-sm"
              placeholder="Filter: result (pass/fail)"
              value={result}
              onChange={(e) => { setResult(e.target.value); setPage(1); }}
            />
          </div>

          {loading && (
            <p className="text-sm text-muted-foreground">Loading…</p>
          )}

          {data && (
            <>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Time</th>
                      <th className="px-3 py-2 text-left font-medium">Check Type</th>
                      <th className="px-3 py-2 text-left font-medium">Result</th>
                      <th className="px-3 py-2 text-left font-medium">Reason</th>
                      <th className="px-3 py-2 text-left font-medium">Lead ID</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.rows.map((row) => (
                      <tr key={row.id} className="hover:bg-muted/20">
                        <td className="px-3 py-2 font-mono text-xs tabular-nums">
                          {new Date(row.created_at).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-xs">{row.check_type}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                              row.result === 'pass'
                                ? 'bg-green-100 text-green-800'
                                : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {row.result}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">
                          {row.reason ?? '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs">
                          {row.lead_id.slice(0, 8)}…
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between text-sm text-muted-foreground">
                <span>{data.total} total rows</span>
                <div className="flex gap-2">
                  <button
                    className="rounded border border-border px-2 py-1 disabled:opacity-40"
                    disabled={page === 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Prev
                  </button>
                  <span>
                    {page} / {totalPages}
                  </span>
                  <button
                    className="rounded border border-border px-2 py-1 disabled:opacity-40"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
