'use client';

import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { Button } from '@/components/ui/button';

type CampaignStatus = 'draft' | 'active' | 'paused' | 'completed';

interface CampaignControlsProps {
  campaignId: string;
  status: CampaignStatus;
  onStatusChange?: (newStatus: CampaignStatus) => void;
}

export function CampaignControls({
  campaignId,
  status,
  onStatusChange,
}: CampaignControlsProps) {
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);

  const callAction = async (action: 'pause' | 'resume' | 'stop') => {
    setLoading(action);
    setError(null);
    try {
      await apiFetch(`/api/v1/campaigns/${campaignId}/${action}`, {
        method: 'POST',
      });
      const nextStatus: Record<string, CampaignStatus> = {
        pause: 'paused',
        resume: 'active',
        stop: 'completed',
      };
      onStatusChange?.(nextStatus[action]);
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setLoading(null);
      setConfirmStop(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {status === 'active' && (
          <Button
            size="sm"
            variant="outline"
            disabled={loading !== null}
            onClick={() => void callAction('pause')}
          >
            {loading === 'pause' ? 'Pausing…' : 'Pause'}
          </Button>
        )}

        {status === 'paused' && (
          <Button
            size="sm"
            variant="outline"
            disabled={loading !== null}
            onClick={() => void callAction('resume')}
          >
            {loading === 'resume' ? 'Resuming…' : 'Resume'}
          </Button>
        )}

        {(status === 'active' || status === 'paused') && !confirmStop && (
          <Button
            size="sm"
            variant="destructive"
            disabled={loading !== null}
            onClick={() => setConfirmStop(true)}
          >
            Stop
          </Button>
        )}

        {confirmStop && (
          <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-1.5">
            <span className="text-xs text-destructive">Stop campaign?</span>
            <Button
              size="sm"
              variant="destructive"
              className="h-6 px-2 text-xs"
              disabled={loading !== null}
              onClick={() => void callAction('stop')}
            >
              {loading === 'stop' ? 'Stopping…' : 'Confirm'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={() => setConfirmStop(false)}
            >
              Cancel
            </Button>
          </div>
        )}
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
