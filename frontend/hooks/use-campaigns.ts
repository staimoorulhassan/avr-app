'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';

export interface Campaign {
  id: string;
  name: string;
  status?: string;
  description?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

export function useCampaigns() {
  const [data, setData] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<Campaign[] | { data: Campaign[] }>('/api/v1/campaigns');
      setData(Array.isArray(result) ? result : result.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load campaigns');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void fetch(); }, [fetch]);

  return { data, loading, error, refetch: fetch };
}

export function useCampaign(id: string | null) {
  const [data, setData] = useState<Campaign | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<Campaign>(`/api/v1/campaigns/${id}`)
      .then((r) => { if (active) setData(r); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Failed'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  return { data, loading, error };
}

export function useCreateCampaign() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (body: Partial<Campaign>) => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<Campaign>('/api/v1/campaigns', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create campaign';
      setError(msg);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  return { mutate, loading, error };
}

export function useUpdateCampaign() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string, body: Partial<Campaign>) => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<Campaign>(`/api/v1/campaigns/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update campaign';
      setError(msg);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  return { mutate, loading, error };
}

export function useUpdateCampaignStatus() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string, action: 'launch' | 'pause' | 'stop') => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<Campaign>(`/api/v1/campaigns/${id}/${action}`, {
        method: 'POST',
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to ${action} campaign`;
      setError(msg);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  return { mutate, loading, error };
}

export function useDeleteCampaign() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      await apiFetch(`/api/v1/campaigns/${id}`, { method: 'DELETE' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete campaign';
      setError(msg);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  return { mutate, loading, error };
}
