'use client';

import { Badge } from '@/components/ui/badge';

const DISPOSITION_CLASSES: Record<string, string> = {
  answered: 'bg-green-100 text-green-800 border-green-300',
  voicemail: 'bg-yellow-100 text-yellow-800 border-yellow-300',
  ivr: 'bg-orange-100 text-orange-800 border-orange-300',
  transferred: 'bg-blue-100 text-blue-800 border-blue-300',
  failed: 'bg-red-100 text-red-800 border-red-300',
  transfer_failed: 'bg-red-100 text-red-800 border-red-300',
  opted_out: 'bg-gray-100 text-gray-600 border-gray-300',
};

const STATUS_CLASSES: Record<string, string> = {
  connected: 'bg-green-100 text-green-800 border-green-300',
  transferring: 'bg-purple-100 text-purple-800 border-purple-300',
  ringing: 'bg-yellow-100 text-yellow-800 border-yellow-300',
  dialing: 'bg-blue-100 text-blue-800 border-blue-300',
  ended: 'bg-gray-100 text-gray-600 border-gray-300',
  failed: 'bg-red-100 text-red-800 border-red-300',
  'ai-handling': 'bg-cyan-100 text-cyan-800 border-cyan-300',
};

interface DispositionBadgeProps {
  disposition?: string | null;
}

export function DispositionBadge({ disposition }: DispositionBadgeProps) {
  if (!disposition) {
    return (
      <Badge variant="outline" className="bg-gray-100 text-gray-500 border-gray-300">
        unknown
      </Badge>
    );
  }
  const cls = DISPOSITION_CLASSES[disposition.toLowerCase()] ?? 'bg-gray-100 text-gray-500 border-gray-300';
  return (
    <Badge variant="outline" className={cls}>
      {disposition}
    </Badge>
  );
}

interface StatusBadgeProps {
  status?: string | null;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  if (!status) {
    return (
      <Badge variant="outline" className="bg-gray-100 text-gray-500 border-gray-300">
        unknown
      </Badge>
    );
  }
  const cls = STATUS_CLASSES[status.toLowerCase()] ?? 'bg-gray-100 text-gray-500 border-gray-300';
  return (
    <Badge variant="outline" className={cls}>
      {status}
    </Badge>
  );
}
