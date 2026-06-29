'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';

export interface CampaignMetric {
  campaignId: string;
  campaignName?: string;
  totalCalls: number;
  answeredCalls: number;
  answerRate: number;
  transferCount: number;
  transferRate: number;
  avgDurationSeconds: number;
  dispositionCounts?: Record<string, number>;
}

export function useMetrics(from?: string, to?: string) {
  const [data, setData] = useState<CampaignMetric[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const query: Record<string, string | undefined> = {};
    if (from) query.from = from;
    if (to) query.to = to;

    setLoading(true);
    setError(null);

    apiFetch<CampaignMetric[] | { data: CampaignMetric[] }>('/api/v1/calling/metrics', { query })
      .then((result) => {
        if (!active) return;
        setData(Array.isArray(result) ? result : result.data ?? []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load metrics');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [from, to]);

  return { data, loading, error };
}
