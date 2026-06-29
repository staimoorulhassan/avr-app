'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { StatusBadge } from './badges';
import type { LiveCall } from '@/hooks/use-calls-board';

interface LiveCallCardProps {
  call: LiveCall;
  onTransfer?: (callId: string) => void;
}

function useElapsed(answeredAt?: string): string {
  const [elapsed, setElapsed] = useState('00:00');

  useEffect(() => {
    if (!answeredAt) {
      setElapsed('00:00');
      return;
    }
    const start = new Date(answeredAt).getTime();
    const tick = () => {
      const secs = Math.max(0, Math.floor((Date.now() - start) / 1000));
      const m = String(Math.floor(secs / 60)).padStart(2, '0');
      const s = String(secs % 60).padStart(2, '0');
      setElapsed(`${m}:${s}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [answeredAt]);

  return elapsed;
}

export function LiveCallCard({ call, onTransfer }: LiveCallCardProps) {
  const duration = useElapsed(call.answered_at);
  const [transferring, setTransferring] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);

  const handleTransfer = async () => {
    setTransferring(true);
    setTransferError(null);
    try {
      await apiFetch(`/api/v1/calls/${call.id}/transfer`, {
        method: 'POST',
        body: JSON.stringify({ phoneNumber: '' }),
      });
      onTransfer?.(call.id);
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : 'Transfer failed');
    } finally {
      setTransferring(false);
    }
  };

  return (
    <Card className="border-border/60">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between gap-2 text-sm font-medium">
          <span className="font-mono">{call.phone_number ?? 'Unknown'}</span>
          <StatusBadge status={call.status} />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {call.campaign_name ? (
          <p className="text-xs text-muted-foreground">{call.campaign_name}</p>
        ) : null}
        <div className="flex items-center justify-between">
          <span className="font-mono text-sm tabular-nums">{duration}</span>
          {call.status === 'connected' && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleTransfer}
              disabled={transferring}
            >
              {transferring ? 'Transferring…' : 'Transfer'}
            </Button>
          )}
        </div>
        {transferError ? (
          <p className="text-xs text-destructive">{transferError}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}
