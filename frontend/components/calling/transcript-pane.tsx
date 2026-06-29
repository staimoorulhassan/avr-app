'use client';

import { useEffect, useRef } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import type { TranscriptTurn } from '@/hooks/use-transcript';

interface TranscriptPaneProps {
  turns: TranscriptTurn[];
  loading?: boolean;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

export function TranscriptPane({ turns, loading }: TranscriptPaneProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns.length]);

  if (loading) {
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-10 w-3/4" />
        <Skeleton className="ml-auto h-10 w-3/4" />
        <Skeleton className="h-10 w-1/2" />
      </div>
    );
  }

  if (turns.length === 0) {
    return (
      <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
        Waiting for call to connect…
      </div>
    );
  }

  return (
    <div className="flex max-h-96 flex-col gap-3 overflow-y-auto p-4">
      {turns.map((turn) => {
        const isAi = turn.speaker === 'ai';
        return (
          <div
            key={turn.sequence}
            className={`flex flex-col gap-1 ${isAi ? 'items-start' : 'items-end'}`}
          >
            <span className="text-xs text-muted-foreground">
              {isAi ? 'AI' : 'Human'} · {formatTime(turn.spoken_at)}
            </span>
            <div
              className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                isAi
                  ? 'bg-muted text-foreground'
                  : 'bg-primary text-primary-foreground'
              }`}
            >
              {turn.text}
            </div>
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}
