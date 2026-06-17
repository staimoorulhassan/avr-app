'use client';

import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';

interface Disposition {
  code: string;
  label: string;
  requiresCallback: boolean;
}

interface WrapUpPanelProps {
  callId: string;
  timerSeconds?: number;
  onComplete?: () => void;
}

const DISPOSITIONS: Disposition[] = [
  { code: 'ANS_QUALIFIED', label: 'Qualified', requiresCallback: false },
  { code: 'ANS_NOT_QUALIFIED', label: 'Not Qualified', requiresCallback: false },
  { code: 'ANS_CALLBACK', label: 'Callback Requested', requiresCallback: true },
  { code: 'ANS_OPT_OUT', label: 'Opt-Out', requiresCallback: false },
  { code: 'NO_ANSWER', label: 'No Answer', requiresCallback: false },
  { code: 'BUSY', label: 'Busy', requiresCallback: false },
  { code: 'VOICEMAIL', label: 'Voicemail', requiresCallback: false },
];

export function WrapUpPanel({ callId, timerSeconds = 30, onComplete }: WrapUpPanelProps) {
  const [remaining, setRemaining] = useState(timerSeconds);
  const [disposition, setDisposition] = useState('');
  const [notes, setNotes] = useState('');
  const [callbackAt, setCallbackAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    intervalRef.current = setInterval(() => {
      setRemaining((s) => Math.max(0, s - 1));
    }, 1000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, []);

  const selectedDisposition = DISPOSITIONS.find((d) => d.code === disposition);
  const requiresCallback = selectedDisposition?.requiresCallback ?? false;

  const handleSubmit = async () => {
    if (!disposition) return;
    if (requiresCallback && !callbackAt) {
      setError('Please set a callback date/time');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/api/v1/calls/${callId}/disposition`, {
        method: 'POST',
        body: JSON.stringify({
          dispositionCode: disposition,
          notes: notes || undefined,
          callbackAt: callbackAt || undefined,
          requiresCallback,
        }),
      });
      if (intervalRef.current) clearInterval(intervalRef.current);
      onComplete?.();
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 rounded-lg border border-border/60 bg-muted/20 p-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold">Wrap-Up</span>
        <span className={`font-mono text-sm tabular-nums ${remaining <= 5 ? 'text-destructive' : 'text-muted-foreground'}`}>
          {remaining}s
        </span>
      </div>

      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Disposition</label>
        <Select value={disposition} onValueChange={setDisposition}>
          <SelectTrigger className="h-8 text-sm">
            <SelectValue placeholder="Select outcome…" />
          </SelectTrigger>
          <SelectContent>
            {DISPOSITIONS.map((d) => (
              <SelectItem key={d.code} value={d.code}>{d.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {requiresCallback && (
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Callback Date &amp; Time</label>
          <Input
            type="datetime-local"
            className="h-8 text-sm"
            value={callbackAt}
            min={new Date(Date.now() + 60_000).toISOString().slice(0, 16)}
            onChange={(e) => setCallbackAt(e.target.value)}
          />
        </div>
      )}

      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Notes (optional)</label>
        <Textarea
          rows={2}
          className="text-sm"
          placeholder="Add call notes…"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}

      <Button
        size="sm"
        className="w-full"
        disabled={!disposition || submitting}
        onClick={handleSubmit}
      >
        {submitting ? 'Submitting…' : 'Submit & Ready'}
      </Button>
    </div>
  );
}
