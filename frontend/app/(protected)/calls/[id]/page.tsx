'use client';

import React from 'react';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DispositionBadge, StatusBadge } from '@/components/calling/badges';
import { TranscriptPane } from '@/components/calling/transcript-pane';
import type { TranscriptTurn } from '@/hooks/use-transcript';

interface CallDetail {
  id: string;
  phone_number?: string;
  status?: string;
  disposition?: string | null;
  campaign_name?: string;
  started_at?: string;
  ended_at?: string;
  duration_seconds?: number;
}

interface CallEvent {
  id: string;
  event_type: string;
  occurred_at: string;
  source?: string;
  payload?: Record<string, unknown>;
}

interface CallTranscriptResponse {
  turns?: TranscriptTurn[];
}

function formatDateTime(value?: string): string {
  if (!value) return 'N/A';
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString()}`;
}

export default function CallDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [resolvedId, setResolvedId] = React.useState<string | null>(null);
  React.useEffect(() => {
    params.then((p) => setResolvedId(p.id));
  }, [params]);
  const id = resolvedId;
  const [call, setCall] = useState<CallDetail | null>(null);
  const [transcript, setTranscript] = useState<TranscriptTurn[]>([]);
  const [events, setEvents] = useState<CallEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([
      apiFetch<CallDetail>(`/api/v1/calls/${id}`).catch(() => null),
      apiFetch<CallTranscriptResponse | TranscriptTurn[]>(`/api/v1/calls/${id}/transcript`).catch(() => null),
      apiFetch<CallEvent[]>(`/api/v1/calls/${id}/events`).catch(() => []),
    ]).then(([callData, transcriptData, eventsData]) => {
      if (!active) return;
      setCall(callData);
      if (Array.isArray(transcriptData)) {
        setTranscript(transcriptData);
      } else if (transcriptData && 'turns' in transcriptData) {
        setTranscript(transcriptData.turns ?? []);
      }
      setEvents(Array.isArray(eventsData) ? eventsData : []);
    }).catch((err) => {
      if (active) setError(err instanceof Error ? err.message : 'Failed to load call');
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => { active = false; };
  }, [id]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/calls">
            <ChevronLeft className="mr-1 h-4 w-4" />
            Call Logs
          </Link>
        </Button>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : call ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-semibold">{call.phone_number ?? 'Unknown'}</h1>
            {call.status && <StatusBadge status={call.status} />}
            {call.disposition !== undefined && <DispositionBadge disposition={call.disposition} />}
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <Card className="border-border/60">
              <CardHeader>
                <CardTitle>Call Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {call.campaign_name ? (
                  <div><span className="font-medium">Campaign:</span> {call.campaign_name}</div>
                ) : null}
                <div><span className="font-medium">Started:</span> {formatDateTime(call.started_at)}</div>
                <div><span className="font-medium">Ended:</span> {formatDateTime(call.ended_at)}</div>
                {call.duration_seconds !== undefined ? (
                  <div>
                    <span className="font-medium">Duration:</span>{' '}
                    {Math.floor(call.duration_seconds / 60)}m {call.duration_seconds % 60}s
                  </div>
                ) : null}
                <div><span className="font-medium">Call ID:</span> <span className="font-mono text-xs">{call.id}</span></div>
              </CardContent>
            </Card>

            <Card className="border-border/60">
              <CardHeader>
                <CardTitle>Transcript</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <TranscriptPane turns={transcript} />
              </CardContent>
            </Card>
          </div>

          {events.length > 0 ? (
            <Card className="border-border/60">
              <CardHeader>
                <CardTitle>Events</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Event</TableHead>
                      <TableHead>Occurred At</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>Payload</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {events.map((event) => (
                      <TableRow key={event.id}>
                        <TableCell className="font-medium">{event.event_type}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {formatDateTime(event.occurred_at)}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {event.source ?? 'N/A'}
                        </TableCell>
                        <TableCell>
                          {event.payload ? (
                            <pre className="max-w-xs overflow-auto text-xs text-muted-foreground">
                              {JSON.stringify(event.payload, null, 2)}
                            </pre>
                          ) : 'N/A'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Call not found.</p>
      )}
    </div>
  );
}
