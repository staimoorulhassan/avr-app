'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { env } from 'next-runtime-env';
import { getStoredToken } from '@/lib/api';

export interface TranscriptTurn {
  sequence: number;
  speaker: 'ai' | 'human';
  text: string;
  spoken_at: string;
  confidence?: number;
}

export function useTranscript(callId: string | null): { turns: TranscriptTurn[]; connected: boolean } {
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!callId) {
      setTurns([]);
      return;
    }

    const apiUrl = env('NEXT_PUBLIC_API_URL') ?? 'http://localhost:3001';
    const token = getStoredToken();

    const socket = io(`${apiUrl}/calls`, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
      reconnectionDelay: 1000,
      reconnectionAttempts: 10,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      socket.emit('subscribe:transcript', callId);
    });

    socket.on('disconnect', () => setConnected(false));

    socket.on('transcript.history', (history: TranscriptTurn[]) => {
      setTurns(Array.isArray(history) ? [...history].sort((a, b) => a.sequence - b.sequence) : []);
    });

    socket.on('transcript.turn', (turn: TranscriptTurn) => {
      setTurns((prev) => {
        const filtered = prev.filter((t) => t.sequence !== turn.sequence);
        return [...filtered, turn].sort((a, b) => a.sequence - b.sequence);
      });
    });

    return () => {
      socket.emit('unsubscribe:transcript', callId);
      socket.disconnect();
      socketRef.current = null;
      setConnected(false);
    };
  }, [callId]);

  return { turns, connected };
}
