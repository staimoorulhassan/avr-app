'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Phone, PhoneOff, Clock, User, Megaphone, Wifi, WifiOff } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { useCallState } from '@/hooks/useCallState';
import { TranscriptPane } from '@/components/calling/transcript-pane';
import { useTranscript } from '@/hooks/use-transcript';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';

interface Disposition {
  code: string;
  label: string;
  requiresCallback: boolean;
}

function useCallDuration(connectedAt: string | null): string {
  const [elapsed, setElapsed] = useState('00:00');

  useEffect(() => {
    if (!connectedAt) {
      setElapsed('00:00');
      return;
    }
    const start = new Date(connectedAt).getTime();
    const tick = () => {
      const secs = Math.floor((Date.now() - start) / 1000);
      const m = String(Math.floor(secs / 60)).padStart(2, '0');
      const s = String(secs % 60).padStart(2, '0');
      setElapsed(`${m}:${s}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [connectedAt]);

  return elapsed;
}

const STATE_BADGE: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  dialing: 'outline',
  ringing: 'outline',
  connected: 'default',
  'ai-handling': 'default',
  'human-handling': 'secondary',
  'wrap-up': 'secondary',
};

const DISPOSITIONS: Disposition[] = [
  { code: 'ANS_QUALIFIED', label: 'Qualified', requiresCallback: false },
  { code: 'ANS_NOT_QUALIFIED', label: 'Not Qualified', requiresCallback: false },
  { code: 'ANS_CALLBACK', label: 'Callback Requested', requiresCallback: true },
  { code: 'ANS_OPT_OUT', label: 'Opt-Out', requiresCallback: false },
  { code: 'NO_ANSWER', label: 'No Answer', requiresCallback: false },
  { code: 'BUSY', label: 'Busy', requiresCallback: false },
  { code: 'VOICEMAIL', label: 'Voicemail', requiresCallback: false },
];

export default function AgentPanelPage() {
  const { call, isConnected } = useCallState();
  const duration = useCallDuration(call?.connectedAt ?? null);
  const [disposition, setDisposition] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testCampaignId, setTestCampaignId] = useState('');
  const [testCallId, setTestCallId] = useState<string | null>(null);
  const [testCalling, setTestCalling] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const { turns } = useTranscript(testCallId);

  useEffect(() => {
    if (call) {
      setDisposition('');
      setNotes('');
      setSubmitted(false);
      setError(null);
    }
  }, [call?.id]);

  const handleTestCall = async () => {
    if (!testPhone || !testCampaignId) return;
    setTestCalling(true);
    setTestError(null);
    try {
      const result = await apiFetch<{ id: string }>('/api/v1/calls/test', {
        method: 'POST',
        body: JSON.stringify({ phoneNumber: testPhone, campaignId: testCampaignId }),
      });
      setTestCallId(result.id);
    } catch (err) {
      setTestError(resolveApiErrorMessage(err, {}));
    } finally {
      setTestCalling(false);
    }
  };

  const handleBarge = async () => {
    if (!call) return;
    try {
      await apiFetch(`/api/v1/calls/${call.id}/takeover`, { method: 'POST' });
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    }
  };

  const handleDisposition = async () => {
    if (!call || !disposition) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/calls/${call.id}/disposition`, {
        method: 'POST',
        body: JSON.stringify({ dispositionCode: disposition, notes }),
      });
      setSubmitted(true);
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Agent Panel</h1>
          <p className="text-sm text-muted-foreground">Live call management and disposition.</p>
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {isConnected ? (
            <><Wifi className="h-4 w-4 text-green-500" /> Live</>
          ) : (
            <><WifiOff className="h-4 w-4 text-destructive" /> Disconnected</>
          )}
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {!call ? (
        <Card className="border-border/60">
          <CardContent className="flex flex-col items-center justify-center gap-4 py-16">
            <PhoneOff className="h-12 w-12 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">No active call. Waiting for the dialer…</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Active call card */}
          <Card className="border-border/60">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Phone className="h-4 w-4" /> Active Call
                </CardTitle>
                <Badge variant={STATE_BADGE[call.state] ?? 'outline'}>{call.state}</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-muted-foreground flex items-center gap-1">
                    <User className="h-3 w-3" /> Lead
                  </dt>
                  <dd className="font-medium">{call.leadName ?? call.leadPhone}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground font-mono text-xs">Phone</dt>
                  <dd className="font-mono">{call.leadPhone}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground flex items-center gap-1">
                    <Megaphone className="h-3 w-3" /> Campaign
                  </dt>
                  <dd className="font-medium">{call.campaignName ?? call.campaignId}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground flex items-center gap-1">
                    <Clock className="h-3 w-3" /> Duration
                  </dt>
                  <dd className="font-mono font-semibold tabular-nums">{duration}</dd>
                </div>
              </dl>

              {call.state === 'ai-handling' && (
                <Button variant="secondary" className="w-full" onClick={handleBarge}>
                  Barge In (Take Over)
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Disposition panel */}
          <Card className="border-border/60">
            <CardHeader>
              <CardTitle>Wrap-Up</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {submitted ? (
                <p className="text-sm font-medium text-green-600">Disposition submitted. Call wrapped up.</p>
              ) : (
                <>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Disposition</label>
                    <Select value={disposition} onValueChange={setDisposition}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select outcome…" />
                      </SelectTrigger>
                      <SelectContent>
                        {DISPOSITIONS.map((d) => (
                          <SelectItem key={d.code} value={d.code}>{d.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-sm font-medium">Notes</label>
                    <Textarea
                      placeholder="Optional call notes…"
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </div>

                  <Button
                    className="w-full"
                    disabled={!disposition || submitting || call.state === 'ai-handling'}
                    onClick={handleDisposition}
                  >
                    {submitting ? 'Submitting…' : 'Submit Disposition'}
                  </Button>
                  {call.state === 'ai-handling' && (
                    <p className="text-xs text-muted-foreground">Barge in first to submit disposition manually.</p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
      {/* Test Call Section */}
      <Card className="border-border/60">
        <CardHeader>
          <CardTitle>Test Call</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {testError ? <p className="text-xs text-destructive">{testError}</p> : null}
          <div className="flex flex-wrap gap-3">
            <Input
              placeholder="Campaign ID"
              value={testCampaignId}
              onChange={(e) => setTestCampaignId(e.target.value)}
              className="w-48"
            />
            <Input
              placeholder="Phone number"
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              className="w-48"
            />
            <Button
              variant="outline"
              disabled={!testPhone || !testCampaignId || testCalling}
              onClick={handleTestCall}
            >
              {testCalling ? 'Calling…' : 'Make Test Call'}
            </Button>
          </div>
          {testCallId ? (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground font-mono">Call ID: {testCallId}</p>
              <Card className="border-border/40">
                <CardHeader className="pb-1 pt-3">
                  <CardTitle className="text-sm">Live Transcript</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <TranscriptPane turns={turns} />
                </CardContent>
              </Card>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </motion.div>
  );
}
