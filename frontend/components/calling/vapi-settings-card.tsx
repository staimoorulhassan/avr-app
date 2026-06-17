'use client';

import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api';

interface VapiSettings {
  VAPI_API_KEY?: string;
  VAPI_DEFAULT_ASSISTANT_ID?: string;
  VAPI_DEFAULT_PHONE_NUMBER_ID?: string;
}

export function VapiSettingsCard({ isReadOnly }: { isReadOnly: boolean }) {
  const [settings, setSettings] = useState<VapiSettings>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<Record<string, string>>('/settings');
      setSettings({
        VAPI_API_KEY: data.VAPI_API_KEY ?? '',
        VAPI_DEFAULT_ASSISTANT_ID: data.VAPI_DEFAULT_ASSISTANT_ID ?? '',
        VAPI_DEFAULT_PHONE_NUMBER_ID: data.VAPI_DEFAULT_PHONE_NUMBER_ID ?? '',
      });
    } catch {
      // leave blank on load error — user can still type
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleSave = async () => {
    if (isReadOnly) return;
    setSaving(true);
    setStatus('idle');
    setErrorMsg('');
    try {
      await apiFetch('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          VAPI_API_KEY: settings.VAPI_API_KEY ?? '',
          VAPI_DEFAULT_ASSISTANT_ID: settings.VAPI_DEFAULT_ASSISTANT_ID ?? '',
          VAPI_DEFAULT_PHONE_NUMBER_ID: settings.VAPI_DEFAULT_PHONE_NUMBER_ID ?? '',
        }),
      });
      setStatus('saved');
      setTimeout(() => setStatus('idle'), 3000);
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const set = (key: keyof VapiSettings) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setSettings((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <Card className="border-border/60">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          VAPI Configuration
        </CardTitle>
        <CardDescription>
          API key and defaults stored in the database — no server access required.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-4">
            {/* API Key */}
            <div className="space-y-1">
              <Label htmlFor="vapi-key">API Key</Label>
              <div className="relative">
                <Input
                  id="vapi-key"
                  type={showKey ? 'text' : 'password'}
                  value={settings.VAPI_API_KEY ?? ''}
                  onChange={set('VAPI_API_KEY')}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  disabled={isReadOnly}
                  className="pr-10 font-mono text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  tabIndex={-1}
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Default Assistant ID */}
            <div className="space-y-1">
              <Label htmlFor="vapi-assistant">Default Assistant ID</Label>
              <Input
                id="vapi-assistant"
                value={settings.VAPI_DEFAULT_ASSISTANT_ID ?? ''}
                onChange={set('VAPI_DEFAULT_ASSISTANT_ID')}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                disabled={isReadOnly}
                className="font-mono text-sm"
              />
              <p className="text-xs text-muted-foreground">
                Pre-fills the Assistant ID field in Manual Dial.
              </p>
            </div>

            {/* Default Phone Number ID */}
            <div className="space-y-1">
              <Label htmlFor="vapi-phone-id">Default Phone Number ID (optional)</Label>
              <Input
                id="vapi-phone-id"
                value={settings.VAPI_DEFAULT_PHONE_NUMBER_ID ?? ''}
                onChange={set('VAPI_DEFAULT_PHONE_NUMBER_ID')}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                disabled={isReadOnly}
                className="font-mono text-sm"
              />
            </div>

            <div className="flex items-center gap-3 pt-1">
              <Button
                onClick={() => void handleSave()}
                disabled={isReadOnly || saving}
                className="gap-2"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : 'Save'}
              </Button>
              {status === 'saved' && (
                <span className="text-sm text-green-600">Saved successfully</span>
              )}
              {status === 'error' && (
                <span className="text-sm text-destructive">{errorMsg}</span>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
