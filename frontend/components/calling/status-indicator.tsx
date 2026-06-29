'use client';

type ServiceStatus = 'healthy' | 'degraded' | 'unhealthy' | 'ok' | 'error' | 'disconnected';

interface StatusIndicatorProps {
  service: string;
  status: ServiceStatus;
}

const DOT_CLASS: Record<ServiceStatus, string> = {
  healthy: 'bg-green-500',
  ok: 'bg-green-500',
  degraded: 'bg-yellow-500',
  disconnected: 'bg-yellow-500',
  unhealthy: 'bg-red-500',
  error: 'bg-red-500',
};

const TEXT_CLASS: Record<ServiceStatus, string> = {
  healthy: 'text-green-700',
  ok: 'text-green-700',
  degraded: 'text-yellow-700',
  disconnected: 'text-yellow-700',
  unhealthy: 'text-red-700',
  error: 'text-red-700',
};

export function StatusIndicator({ service, status }: StatusIndicatorProps) {
  return (
    <div className="flex items-center gap-2">
      <span className={`h-2.5 w-2.5 rounded-full ${DOT_CLASS[status] ?? 'bg-gray-400'}`} />
      <span className="text-sm font-medium capitalize">{service}</span>
      <span className={`text-xs ${TEXT_CLASS[status] ?? 'text-gray-500'}`}>{status}</span>
    </div>
  );
}
