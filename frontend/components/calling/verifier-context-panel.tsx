'use client';

import { useMemo } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import type { LiveCall } from '@/hooks/use-calls-board';

interface VerifierContextPanelProps {
  call: LiveCall | null;
  open: boolean;
  onClose: () => void;
}

function formatElapsed(startedAt?: string): string {
  if (!startedAt) return '—';
  const secs = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function truncateId(id: string): string {
  if (id.length <= 8) return id;
  return `${id.slice(0, 4)}…${id.slice(-4)}`;
}

export function VerifierContextPanel({ call, open, onClose }: VerifierContextPanelProps) {
  const elapsed = useMemo(() => formatElapsed(call?.started_at), [call?.started_at]);

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>Verifier Context</SheetTitle>
        </SheetHeader>
        {call ? (
          <div className="mt-4 space-y-4 text-sm">
            <div>
              <span className="font-medium text-muted-foreground">Prospect Phone</span>
              <p className="mt-1 font-mono">{call.phone_number ?? '—'}</p>
            </div>
            <div>
              <span className="font-medium text-muted-foreground">Call ID</span>
              <p className="mt-1 font-mono text-xs" title={call.id}>{truncateId(call.id)}</p>
            </div>
            <div>
              <span className="font-medium text-muted-foreground">Elapsed</span>
              <p className="mt-1 font-mono">{elapsed}</p>
            </div>
            <div>
              <span className="font-medium text-muted-foreground">AI Summary</span>
              <p className="mt-1 text-muted-foreground">
                {(call as LiveCall & { ai_summary?: string }).ai_summary ?? 'No summary available'}
              </p>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">No call selected.</p>
        )}
      </SheetContent>
    </Sheet>
  );
}
