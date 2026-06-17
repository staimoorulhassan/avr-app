'use client';

import { useEffect, useState } from 'react';
import { Phone, Delete } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api';

const DIAL_KEYS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['*', '0', '#'],
];

interface ManualDialResult {
  vapiCallId: string;
  status: string;
}

export function ManualDialDialog() {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [assistantId, setAssistantId] = useState('');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [defaults, setDefaults] = useState<{ assistantId: string; phoneNumberId: string }>({
    assistantId: '',
    phoneNumberId: '',
  });

  useEffect(() => {
    let cancelled = false;
    apiFetch<Record<string, string>>('/settings').then((data) => {
      if (cancelled) return;
      const a = data.VAPI_DEFAULT_ASSISTANT_ID ?? '';
      const p = data.VAPI_DEFAULT_PHONE_NUMBER_ID ?? '';
      setDefaults({ assistantId: a, phoneNumberId: p });
      setAssistantId((prev) => prev || a);
      setPhoneNumberId((prev) => prev || p);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const [status, setStatus] = useState<'idle' | 'calling' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const handleKey = (key: string) => {
    setPhone((prev) => prev + key);
  };

  const handleBackspace = () => {
    setPhone((prev) => prev.slice(0, -1));
  };

  const handleDial = async () => {
    if (!phone.trim() || !assistantId.trim()) return;
    setStatus('calling');
    setMessage('');
    try {
      const result = await apiFetch<ManualDialResult>('/api/v1/calls/manual-dial', {
        method: 'POST',
        body: JSON.stringify({
          phone: phone.trim(),
          assistantId: assistantId.trim(),
          ...(phoneNumberId.trim() ? { phoneNumberId: phoneNumberId.trim() } : {}),
        }),
      });
      setStatus('success');
      setMessage(`Call initiated — VAPI ID: ${result.vapiCallId}`);
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Dial failed');
    }
  };

  const handleClose = (isOpen: boolean) => {
    if (!isOpen) {
      setPhone('');
      setAssistantId(defaults.assistantId);
      setPhoneNumberId(defaults.phoneNumberId);
      setStatus('idle');
      setMessage('');
    }
    setOpen(isOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2">
          <Phone className="h-4 w-4" />
          Manual Dial
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Manual Dial</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Phone number display */}
          <div className="relative">
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1 (555) 000-0000"
              className="pr-10 text-center text-lg font-mono tracking-widest"
            />
            {phone && (
              <button
                type="button"
                onClick={handleBackspace}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <Delete className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Dialpad */}
          <div className="grid grid-cols-3 gap-2">
            {DIAL_KEYS.flat().map((key) => (
              <Button
                key={key}
                variant="outline"
                className="h-12 text-lg font-medium"
                onClick={() => handleKey(key)}
              >
                {key}
              </Button>
            ))}
          </div>

          {/* Assistant ID */}
          <div className="space-y-1">
            <Label htmlFor="assistantId">VAPI Assistant ID</Label>
            <Input
              id="assistantId"
              value={assistantId}
              onChange={(e) => setAssistantId(e.target.value)}
              placeholder="asst_xxxxxxxxxxxxxxxx"
            />
          </div>

          {/* Phone Number ID (optional) */}
          <div className="space-y-1">
            <Label htmlFor="phoneNumberId">Phone Number ID (optional)</Label>
            <Input
              id="phoneNumberId"
              value={phoneNumberId}
              onChange={(e) => setPhoneNumberId(e.target.value)}
              placeholder="pn_xxxxxxxxxxxxxxxx"
            />
          </div>

          {/* Status message */}
          {message && (
            <p
              className={`text-sm ${status === 'error' ? 'text-destructive' : 'text-green-600'}`}
            >
              {message}
            </p>
          )}

          {/* Dial button */}
          <Button
            className="w-full gap-2"
            disabled={!phone.trim() || !assistantId.trim() || status === 'calling'}
            onClick={() => void handleDial()}
          >
            <Phone className="h-4 w-4" />
            {status === 'calling' ? 'Calling…' : 'Call'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
