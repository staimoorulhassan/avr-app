'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusIndicator } from '@/components/calling/status-indicator';

type ServiceStatus = 'healthy' | 'degraded' | 'unhealthy' | 'ok' | 'error' | 'disconnected';

interface HealthCheck {
  [key: string]: ServiceStatus | string | unknown;
}

function formatDateTime(d: Date): string {
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString()}`;
}

const SERVICE_KEYS = ['postgres', 'redis', 'ami', 'socketio', 'vapi'];

function normalizeStatus(val: unknown): ServiceStatus {
  const s = String(val ?? '').toLowerCase();
  if (s === 'healthy' || s === 'ok') return 'ok';
  if (s === 'degraded' || s === 'disconnected') return 'degraded';
  if (s === 'unhealthy' || s === 'error') return 'error';
  return 'degraded';
}

export default function HealthPage() {
  const [checks, setChecks] = useState<HealthCheck | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchHealth = () => {
    setLoading(true);
    apiFetch<HealthCheck>('/api/v1/calling/health')
      .then((data) => {
        setChecks(data);
        setLastChecked(new Date());
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to fetch health');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchHealth();
    const id = setInterval(fetchHealth, 15000);
    return () => clearInterval(id);
  }, []);

  const services = checks
    ? SERVICE_KEYS.filter((k) => k in checks).map((k) => ({
        name: k,
        status: normalizeStatus(checks[k]),
      }))
    : [];

  const allOk = services.length > 0 && services.every((s) => s.status === 'ok');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">System Health</h1>
        <p className="text-sm text-muted-foreground">
          {lastChecked ? `Last checked: ${formatDateTime(lastChecked)}` : 'Checking…'}
        </p>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {loading && !checks ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-64" />
          ))}
        </div>
      ) : (
        <>
          <Card className="border-border/60">
            <CardHeader>
              <CardTitle className={allOk ? 'text-green-600' : 'text-yellow-600'}>
                {allOk ? 'All systems operational' : 'Some services degraded'}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {services.length === 0 ? (
                <p className="text-sm text-muted-foreground">No health data available.</p>
              ) : (
                services.map((s) => (
                  <StatusIndicator key={s.name} service={s.name} status={s.status} />
                ))
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
