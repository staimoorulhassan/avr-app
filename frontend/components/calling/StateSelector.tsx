'use client';

import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { Button } from '@/components/ui/button';

type AgentState = 'offline' | 'ready' | 'on-call' | 'wrap-up' | 'break';

interface StateSelectorProps {
  currentState: AgentState;
  onStateChange?: (newState: AgentState) => void;
}

const STATE_TRANSITIONS: Record<AgentState, AgentState[]> = {
  offline: ['ready'],
  ready: ['break', 'offline'],
  'on-call': ['wrap-up'],
  'wrap-up': ['ready', 'offline'],
  break: ['ready', 'offline'],
};

const STATE_LABELS: Record<AgentState, string> = {
  offline: 'Offline',
  ready: 'Ready',
  'on-call': 'On Call',
  'wrap-up': 'Wrap-Up',
  break: 'Break',
};

const STATE_COLORS: Record<AgentState, string> = {
  offline: 'bg-muted text-muted-foreground',
  ready: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
  'on-call': 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200',
  'wrap-up': 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200',
  break: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200',
};

export function StateSelector({ currentState, onStateChange }: StateSelectorProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const available = STATE_TRANSITIONS[currentState] ?? [];

  const transition = async (newState: AgentState) => {
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/api/v1/agents/me/state', {
        method: 'PATCH',
        body: JSON.stringify({ state: newState }),
      });
      onStateChange?.(newState);
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-muted-foreground">Status:</span>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATE_COLORS[currentState]}`}>
          {STATE_LABELS[currentState]}
        </span>
      </div>

      {available.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {available.map((state) => (
            <Button
              key={state}
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => void transition(state)}
              title={`Switch to ${STATE_LABELS[state]} (keyboard: ${state[0].toUpperCase()})`}
            >
              {STATE_LABELS[state]}
              <span className="ml-1.5 rounded border px-1 text-xs text-muted-foreground">
                {state[0].toUpperCase()}
              </span>
            </Button>
          ))}
        </div>
      )}

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
