'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { env } from 'next-runtime-env';
import { getStoredToken } from '@/lib/api';

export interface LiveCall {
  id: string;
  campaign_name?: string;
  phone_number?: string;
  status: string;
  disposition?: string | null;
  started_at?: string;
  answered_at?: string;
  duration_seconds?: number;
  ai_summary?: string;
}

export function useCallsBoard(): { liveCalls: Map<string, LiveCall>; connected: boolean } {
  const [liveCalls, setLiveCalls] = useState<Map<string, LiveCall>>(new Map());
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    const apiUrl = env('NEXT_PUBLIC_API_URL') ?? 'http://localhost:3001';
    const token = getStoredToken();

    const socket = io(`${apiUrl}/calls`, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
      reconnectionDelay: 1000,
      reconnectionAttempts: 10,
    });

    socketRef.current = socket;

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    socket.on('snapshot', (calls: LiveCall[]) => {
      setLiveCalls(new Map(calls.map((c) => [c.id, c])));
    });

    socket.on('call.new', (call: LiveCall) => {
      setLiveCalls((prev) => {
        const next = new Map(prev);
        next.set(call.id, call);
        return next;
      });
    });

    socket.on('call.updated', (call: LiveCall) => {
      setLiveCalls((prev) => {
        const next = new Map(prev);
        const existing = next.get(call.id);
        next.set(call.id, existing ? { ...existing, ...call } : call);
        return next;
      });
    });

    socket.on('call.status', (call: LiveCall) => {
      setLiveCalls((prev) => {
        const next = new Map(prev);
        const existing = next.get(call.id);
        next.set(call.id, existing ? { ...existing, ...call } : call);
        return next;
      });
    });

    socket.on('call.ended', (data: { id?: string; callId?: string }) => {
      const callId = data.id ?? data.callId;
      if (!callId) return;
      setLiveCalls((prev) => {
        const next = new Map(prev);
        next.delete(callId);
        return next;
      });
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  return { liveCalls, connected };
}
