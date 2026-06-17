'use client';

import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { env } from 'next-runtime-env';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';

interface LiveCall {
  callId: string;
  leadPhone: string;
  campaignName: string;
  campaignId: string;
  state: string;
  connectedAt: string | null;
}

function useLiveCalls() {
  const [calls, setCalls] = useState<LiveCall[]>([]);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    const apiUrl = env('NEXT_PUBLIC_API_URL') ?? 'http://localhost:5000';
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('token') : null;

    const socket: Socket = io(`${apiUrl}/calls`, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
    });

    socketRef.current = socket;

    socket.on('call.started', (call: LiveCall) => {
      setCalls((prev) => {
        const exists = prev.some((c) => c.callId === call.callId);
        return exists ? prev : [...prev, call];
      });
    });

    socket.on('call.ended', (data: { callId: string }) => {
      setCalls((prev) => prev.filter((c) => c.callId !== data.callId));
    });

    socket.on('call.event', (event: { callId: string; eventType: string }) => {
      const stateMap: Record<string, string> = {
        initiated: 'dialing',
        answered: 'connected',
        ai_session_started: 'ai-handling',
        takeover_confirmed: 'human-handling',
      };
      const newState = stateMap[event.eventType];
      if (newState) {
        setCalls((prev) =>
          prev.map((c) =>
            c.callId === event.callId ? { ...c, state: newState } : c,
          ),
        );
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  return calls;
}

function callDuration(connectedAt: string | null): string {
  if (!connectedAt) return '—';
  const seconds = Math.floor(
    (Date.now() - new Date(connectedAt).getTime()) / 1000,
  );
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

const STATE_BADGE: Record<string, string> = {
  dialing: 'bg-yellow-100 text-yellow-800',
  connected: 'bg-blue-100 text-blue-800',
  'ai-handling': 'bg-purple-100 text-purple-800',
  'human-handling': 'bg-green-100 text-green-800',
};

export function LiveCallTable() {
  const calls = useLiveCalls();
  const [, forceUpdate] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => forceUpdate((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  if (calls.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        No active calls
      </p>
    );
  }

  const handleBarge = async (callId: string) => {
    await apiFetch(`/api/v1/calls/${callId}/takeover`, {
      method: 'POST',
      body: JSON.stringify({ agentSipUri: '' }),
    });
  };

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/40">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Phone</th>
            <th className="px-3 py-2 text-left font-medium">Campaign</th>
            <th className="px-3 py-2 text-left font-medium">Duration</th>
            <th className="px-3 py-2 text-left font-medium">State</th>
            <th className="px-3 py-2 text-left font-medium">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {calls.map((call) => (
            <tr key={call.callId} className="hover:bg-muted/20">
              <td className="px-3 py-2 font-mono text-xs">{call.leadPhone}</td>
              <td className="px-3 py-2">{call.campaignName}</td>
              <td className="px-3 py-2 font-mono text-xs tabular-nums">
                {callDuration(call.connectedAt)}
              </td>
              <td className="px-3 py-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATE_BADGE[call.state] ?? 'bg-muted text-muted-foreground'}`}
                >
                  {call.state}
                </span>
              </td>
              <td className="px-3 py-2">
                {call.state === 'ai-handling' && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-xs"
                    onClick={() => void handleBarge(call.callId)}
                  >
                    Barge
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
