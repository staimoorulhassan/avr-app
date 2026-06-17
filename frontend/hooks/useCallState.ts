'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { env } from 'next-runtime-env';
import { getStoredToken } from '@/lib/api';

export type CallState =
  | 'idle'
  | 'dialing'
  | 'ringing'
  | 'connected'
  | 'ai-handling'
  | 'human-handling'
  | 'wrap-up'
  | 'ended';

export interface ActiveCall {
  id: string;
  leadId: string;
  campaignId: string;
  leadPhone: string;
  leadName: string | null;
  campaignName: string | null;
  state: CallState;
  dialedAt: string;
  connectedAt: string | null;
  aiSessionId: string | null;
  dispositionCode: string | null;
}

export interface CallStatePayload {
  call: ActiveCall | null;
  isConnected: boolean;
}

interface CallEvent {
  callId: string;
  campaignId: string;
  eventType: string;
  timestamp: string;
  metadata: Record<string, unknown> | null;
}

export function useCallState(): CallStatePayload {
  const [call, setCall] = useState<ActiveCall | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);

  const handleCallEvent = useCallback((event: CallEvent) => {
    if (event.eventType === 'ended' || event.eventType === 'failed') {
      setCall(null);
      return;
    }
    setCall((prev) => {
      if (!prev || prev.id !== event.callId) return prev;
      const stateMap: Record<string, CallState> = {
        initiated: 'dialing',
        answered: 'connected',
        ai_session_started: 'ai-handling',
        takeover_confirmed: 'human-handling',
      };
      const newState = stateMap[event.eventType];
      return newState ? { ...prev, state: newState } : prev;
    });
  }, []);

  const handleCallStarted = useCallback((data: ActiveCall) => {
    setCall(data);
  }, []);

  const handleCallEnded = useCallback((data: { callId: string }) => {
    setCall((prev) => (prev?.id === data.callId ? null : prev));
  }, []);

  useEffect(() => {
    const apiUrl = env('NEXT_PUBLIC_API_URL') ?? 'http://localhost:5000';
    const token = getStoredToken();

    const socket = io(`${apiUrl}/calls`, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
      reconnectionDelay: 1000,
      reconnectionAttempts: 10,
    });

    socketRef.current = socket;

    socket.on('connect', () => setIsConnected(true));
    socket.on('disconnect', () => setIsConnected(false));
    socket.on('call.event', handleCallEvent);
    socket.on('call.started', handleCallStarted);
    socket.on('call.ended', handleCallEnded);

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [handleCallEvent, handleCallStarted, handleCallEnded]);

  return { call, isConnected };
}
