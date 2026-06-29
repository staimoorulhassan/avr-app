import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api';

export interface VicidialLiveAgent {
  user: string;
  extension: string;
  status: string;
  campaignId: string;
  callerNumber: string;
  callDuration: number;
  callsToday: number;
  channel: string;
  uniqueId: string;
  lastStateChange: string;
  leadId: number;
  humanDetected: boolean;
}

export interface VicidialActiveCall {
  callId: string;
  campaignId: string;
  status: string;
  phoneNumber: string;
  callTime: string;
  duration: number;
  channel: string;
  leadId: number;
  humanDetected: boolean;
}

export interface VicidialRealtimeStats {
  agents: VicidialLiveAgent[];
  activeCalls: VicidialActiveCall[];
  agentsAlive: number;
  agentsOnCall: number;
  callsRinging: number;
  callsLive: number;
  hopperCount: number;
  dialRatio: number;
  dialedToday: number;
  campaignId: string;
}

const EMPTY: VicidialRealtimeStats = {
  agents: [], activeCalls: [],
  agentsAlive: 0, agentsOnCall: 0, callsRinging: 0, callsLive: 0,
  hopperCount: 0, dialRatio: 1, dialedToday: 0, campaignId: '',
};

export function useRealtime(campaignId?: string, intervalMs = 5000) {
  const [data, setData] = useState<VicidialRealtimeStats>(EMPTY);
  // Only show skeleton on the very first fetch — campaign changes show stale data while refreshing
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasFetchedOnce = useRef(false);

  const doFetch = useCallback(async () => {
    if (!hasFetchedOnce.current) {
      setInitialLoading(true);
    } else {
      setRefreshing(true);
    }
    try {
      const url = '/api/v1/vicidial/realtime' + (campaignId ? `?campaignId=${encodeURIComponent(campaignId)}` : '');
      const result = await apiFetch<VicidialRealtimeStats>(url);
      setData(result ?? EMPTY);
      setLastUpdated(new Date());
      setError(null);
      hasFetchedOnce.current = true;
    } catch (err) {
      setError(String(err));
    } finally {
      setInitialLoading(false);
      setRefreshing(false);
    }
  }, [campaignId]);

  useEffect(() => {
    // Reset hasFetchedOnce when campaignId changes so we get a clean load indicator
    // but only blank-out the UI on the very first mount (hasFetchedOnce stays true
    // across campaignId changes, keeping old data visible while the new fetch runs)
    void doFetch();
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => { void doFetch(); }, intervalMs);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [doFetch, intervalMs]);

  return {
    data,
    loading: initialLoading,   // true only on first-ever fetch (shows skeleton)
    refreshing,                // true on background re-fetches (shows spinner only)
    error,
    lastUpdated,
    refresh: doFetch,
  };
}
