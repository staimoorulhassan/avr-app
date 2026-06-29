'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';

export interface CallRecord {
  id: string;
  phone_number?: string;
  status?: string;
  disposition?: string | null;
  campaign_id?: string;
  campaign_name?: string;
  started_at?: string;
  answered_at?: string;
  ended_at?: string;
  duration_seconds?: number;
  created_at?: string;
}

export interface CallTranscript {
  turns: Array<{
    sequence: number;
    speaker: 'ai' | 'human';
    text: string;
    spoken_at: string;
    confidence?: number;
  }>;
}

export interface CallEvent {
  id: string;
  event_type: string;
  occurred_at: string;
  source?: string;
  payload?: Record<string, unknown>;
}

export interface CallFilters {
  campaignId?: string;
  from?: string;
  to?: string;
  disposition?: string;
  status?: string;
  page?: number;
  perPage?: number;
}

export function useCalls(filters?: CallFilters) {
  const [data, setData] = useState<CallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchCalls = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query: Record<string, string | number | undefined> = {};
      if (filters?.campaignId) query.campaignId = filters.campaignId;
      if (filters?.from) query.from = filters.from;
      if (filters?.to) query.to = filters.to;
      if (filters?.disposition) query.disposition = filters.disposition;
      if (filters?.status) query.status = filters.status;
      if (filters?.page) query.page = filters.page;
      if (filters?.perPage) query.perPage = filters.perPage;

      const result = await apiFetch<CallRecord[] | { data: CallRecord[] }>('/api/v1/calls', { query });
      setData(Array.isArray(result) ? result : result.data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load calls');
    } finally {
      setLoading(false);
    }
  }, [filters?.campaignId, filters?.from, filters?.to, filters?.disposition, filters?.status, filters?.page, filters?.perPage]);

  useEffect(() => {
    void fetchCalls();
  }, [fetchCalls]);

  return { data, loading, error, refetch: fetchCalls };
}

export function useCall(id: string | null) {
  const [data, setData] = useState<CallRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<CallRecord>(`/api/v1/calls/${id}`)
      .then((result) => { if (active) setData(result); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Failed to load call'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  return { data, loading, error };
}

export function useCallTranscript(id: string | null) {
  const [data, setData] = useState<CallTranscript | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<CallTranscript>(`/api/v1/calls/${id}/transcript`)
      .then((result) => { if (active) setData(result); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Failed to load transcript'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  return { data, loading, error };
}

export function useCallEvents(id: string | null) {
  const [data, setData] = useState<CallEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<CallEvent[]>(`/api/v1/calls/${id}/events`)
      .then((result) => { if (active) setData(Array.isArray(result) ? result : []); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Failed to load events'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  return { data, loading, error };
}

export function useExportCalls(filters?: CallFilters): string {
  const params = new URLSearchParams();
  if (filters?.campaignId) params.set('campaignId', filters.campaignId);
  if (filters?.from) params.set('from', filters.from);
  if (filters?.to) params.set('to', filters.to);
  if (filters?.disposition) params.set('disposition', filters.disposition);
  if (filters?.status) params.set('status', filters.status);
  const qs = params.toString();
  return `/api/v1/calls/export${qs ? `?${qs}` : ''}`;
}
