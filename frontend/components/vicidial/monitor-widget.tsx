'use client';

import { Users, PhoneCall, Phone, List, RefreshCw } from 'lucide-react';
import { useRealtime } from '@/hooks/use-realtime';

interface Props { campaignId?: string; className?: string; intervalMs?: number; }

export function MonitorWidget({ campaignId, className = '', intervalMs = 30000 }: Props) {
  const { data, loading, refreshing, lastUpdated } = useRealtime(campaignId, intervalMs);

  const stats = [
    { icon: Users,     label: 'Agents Alive', value: data.agentsAlive, color: 'text-green-600',  bg: 'bg-green-50 dark:bg-green-950/30',  border: 'border-green-200 dark:border-green-800' },
    { icon: PhoneCall, label: 'On Call',       value: data.agentsOnCall, color: 'text-blue-600',  bg: 'bg-blue-50 dark:bg-blue-950/30',   border: 'border-blue-200 dark:border-blue-800' },
    { icon: Phone,     label: 'Ringing',       value: data.callsRinging, color: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-950/30', border: 'border-amber-200 dark:border-amber-800' },
    { icon: List,      label: 'Hopper',        value: data.hopperCount,  color: 'text-slate-600', bg: 'bg-slate-50 dark:bg-slate-900/50', border: 'border-slate-200 dark:border-slate-700' },
  ];

  return (
    <div className={`space-y-1 ${className}`}>
      <div className="flex items-center justify-between px-0.5 mb-2">
        <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest">Live Monitor</span>
        <div className="flex items-center gap-1.5">
          {(loading || refreshing) && <RefreshCw className="h-3 w-3 animate-spin text-muted-foreground" />}
          {lastUpdated && (
            <span className="text-[10px] text-muted-foreground">
              {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          )}
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {stats.map(({ icon: Icon, label, value, color, bg, border }) => (
          <div key={label} className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${bg} ${border}`}>
            <Icon className={`h-4 w-4 flex-shrink-0 ${color}`} />
            <div className="min-w-0">
              <p className={`text-lg font-bold leading-none ${color}`}>{value}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{label}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
