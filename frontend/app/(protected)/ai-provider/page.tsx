'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AudioLines, CheckCircle2, XCircle, AlertTriangle, RefreshCw,
  Power, KeyRound, Boxes, ArrowRightLeft,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from '@/components/ui/dialog';

interface ProviderItem {
  name: string;
  label: string;
  description: string;
  container: string;
  image: string;
  requiredEnv: string[];
  supportsTransfer: boolean;
  deployed: boolean;
  running: boolean;
  configured: boolean;
  missingKeys: string[];
  active: boolean;
}

interface ProviderStatus {
  active: string;
  stored: string | null;
  envDefault: string | null;
  dockerAvailable: boolean;
  providers: ProviderItem[];
}

interface SwitchResult {
  success: boolean;
  message: string;
  active: string;
}

function StatusPill({ ok, okLabel, badLabel }: { ok: boolean; okLabel: string; badLabel: string }) {
  return ok ? (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-green-600 dark:text-green-400">
      <CheckCircle2 className="h-3 w-3" />{okLabel}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
      <XCircle className="h-3 w-3" />{badLabel}
    </span>
  );
}

export default function AiProviderPage() {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<ProviderItem | null>(null);
  const [switching, setSwitching] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await apiFetch<ProviderStatus>('/api/v1/ai-provider/status');
      setStatus(data);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const confirmSwitch = async () => {
    if (!pending) return;
    setSwitching(true);
    setResult(null);
    try {
      const r = await apiFetch<SwitchResult>('/api/v1/ai-provider/switch', {
        method: 'POST',
        body: JSON.stringify({ provider: pending.name }),
      });
      setResult({ ok: r.success, text: r.message });
      setPending(null);
      await load();
    } catch (err) {
      setResult({ ok: false, text: String(err) });
    } finally {
      setSwitching(false);
    }
  };

  const activeProvider = status?.providers.find((p) => p.active);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <AudioLines className="h-6 w-6 text-primary" />
            AI Voice Provider
          </h1>
          <p className="text-sm text-muted-foreground">
            Choose which AI engine powers your calls. Switching swaps the active <code className="text-xs">avr-sts-*</code> bridge — no code changes needed.
          </p>
        </div>
        <Button variant="outline" size="sm" className="h-8" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />Refresh
        </Button>
      </div>

      {/* Active provider banner */}
      {loading && !status ? (
        <Skeleton className="h-20 w-full" />
      ) : activeProvider ? (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="flex items-center justify-between py-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-primary/15 p-2.5">
                <Power className="h-5 w-5 text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Currently active</p>
                <p className="text-lg font-bold">{activeProvider.label}</p>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1 text-right">
              <StatusPill ok={activeProvider.running} okLabel="Container running" badLabel="Container not running" />
              <StatusPill ok={activeProvider.configured} okLabel="Credentials present" badLabel="Credentials missing" />
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Docker / error notices */}
      {status && !status.dockerAvailable && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>Docker is not reachable from the backend. Live status and switching are unavailable; preferences will be saved but containers must be managed manually.</span>
        </div>
      )}
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {result && (
        <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${result.ok ? 'border-green-400 bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-400' : 'border-destructive/40 bg-destructive/10 text-destructive'}`}>
          {result.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" /> : <XCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />}
          <span>{result.text}</span>
        </div>
      )}

      {/* Provider grid */}
      <div className="grid gap-3 sm:grid-cols-2">
        {loading && !status
          ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-44 w-full" />)
          : status?.providers.map((p) => (
              <Card key={p.name} className={`flex flex-col ${p.active ? 'border-primary/50 ring-1 ring-primary/20' : 'border-border/60'}`}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center justify-between text-base">
                    <span className="flex items-center gap-2">
                      {p.label}
                      {p.active && <Badge className="bg-primary text-primary-foreground text-[10px]">ACTIVE</Badge>}
                    </span>
                    {p.supportsTransfer && (
                      <Badge variant="outline" className="text-[9px] font-normal">
                        <ArrowRightLeft className="mr-0.5 h-2.5 w-2.5" />3-way
                      </Badge>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col gap-3">
                  <p className="text-xs text-muted-foreground leading-relaxed">{p.description}</p>

                  <div className="space-y-1.5 rounded-md bg-muted/40 px-2.5 py-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Boxes className="h-3 w-3" />{p.container}
                      </span>
                      <StatusPill ok={p.deployed} okLabel="Deployed" badLabel="Not deployed" />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Power className="h-3 w-3" />Container
                      </span>
                      <StatusPill ok={p.running} okLabel="Running" badLabel="Stopped" />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <KeyRound className="h-3 w-3" />Credentials
                      </span>
                      <StatusPill ok={p.configured} okLabel="Present" badLabel={p.deployed ? 'Missing' : '—'} />
                    </div>
                    {!p.configured && p.deployed && p.missingKeys.length > 0 && (
                      <p className="pt-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                        Missing env: {p.missingKeys.join(', ')}
                      </p>
                    )}
                  </div>

                  <div className="mt-auto">
                    {p.active ? (
                      <Button disabled size="sm" variant="secondary" className="w-full h-8 text-xs">
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />In use
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full h-8 text-xs"
                        onClick={() => { setResult(null); setPending(p); }}
                      >
                        <Power className="mr-1.5 h-3.5 w-3.5" />
                        {p.deployed ? 'Switch to this' : 'Select (deploy required)'}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
      </div>

      {/* Help footer */}
      <Card className="border-border/60 bg-muted/20">
        <CardContent className="py-3 text-xs text-muted-foreground space-y-1.5">
          <p className="font-medium text-foreground">How provider switching works</p>
          <p>• Each provider runs in its own <code>avr-sts-&lt;name&gt;</code> container. The active container streams call audio to that AI service.</p>
          <p>• Switching stops the current bridge container and starts the selected one. Your choice is persisted across restarts.</p>
          <p>• To add a not-yet-deployed provider: add its <code>avr-sts-*</code> service (with API keys) to <code>docker-compose-acs.yml</code>, deploy it, then switch here.</p>
          <p>• Asterisk should route call audio to the shared <code>avr-sts</code> network alias so the active container always answers.</p>
        </CardContent>
      </Card>

      {/* Confirm switch dialog */}
      <Dialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Switch AI voice provider?</DialogTitle>
            <DialogDescription>
              {pending?.deployed
                ? `This stops the current bridge and starts ${pending?.label}. Active calls on the old provider will end.`
                : `${pending?.label} isn't deployed yet. Your preference will be saved, but you must add ${pending?.container} to docker-compose-acs.yml and deploy it before it can run.`}
            </DialogDescription>
          </DialogHeader>
          {pending && !pending.configured && pending.deployed && (
            <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
              <span>Credentials missing ({pending.missingKeys.join(', ')}). Calls may fail until these env vars are set on {pending.container}.</span>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)} disabled={switching}>Cancel</Button>
            <Button onClick={() => void confirmSwitch()} disabled={switching}>
              {switching ? <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Power className="mr-1.5 h-3.5 w-3.5" />}
              {switching ? 'Switching…' : 'Confirm switch'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
