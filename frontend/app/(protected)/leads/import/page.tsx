'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { ArrowLeft, Upload, CheckCircle, AlertCircle, Loader2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
type ImportStatus = 'idle' | 'uploading' | 'processing' | 'done' | 'error';

interface ImportProgress {
  jobId: string;
  status: 'waiting' | 'active' | 'completed' | 'failed';
  progress?: {
    processed: number;
    imported: number;
    skipped: number;
    invalid: number;
  };
  error?: string;
}

interface Campaign {
  id: string;
  name: string;
}

export default function LeadImportPage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [listName, setListName] = useState('');
  const [organisationId, setOrganisationId] = useState('');
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [importStatus, setImportStatus] = useState<ImportStatus>('idle');
  const [jobId, setJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollingRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    apiFetch<Campaign[]>('/api/v1/calling/campaigns')
      .then(setCampaigns)
      .catch(() => {});
  }, []);

  const pollStatus = useCallback(async (id: string) => {
    const poll = async () => {
      try {
        const data = await apiFetch<{ jobId: string; state: string }>(`/api/v1/lead-lists/import/${id}`);
        setProgress({ jobId: data.jobId, status: data.state === 'completed' ? 'completed' : data.state === 'failed' ? 'failed' : 'active' });
        if (data.state === 'completed') {
          setImportStatus('done');
        } else if (data.state === 'failed') {
          setImportStatus('error');
          setError('Import failed');
        } else {
          pollingRef.current = setTimeout(() => { void poll(); }, 2000);
        }
      } catch {
        setImportStatus('error');
        setError('Failed to poll import status');
      }
    };
    await poll();
  }, []);

  const handleSubmit = async () => {
    if (!file || !listName.trim()) {
      setError('File and list name are required');
      return;
    }

    setError(null);
    setImportStatus('uploading');

    const formData = new FormData();
    formData.append('file', file);
    formData.append('listName', listName);
    if (organisationId) {
      formData.append('organisationId', organisationId);
    }

    try {
      const res = await apiFetch<{ jobId: string }>(
        '/api/v1/lead-lists/import',
        { method: 'POST', body: formData },
      );
      setJobId(res.jobId);
      setImportStatus('processing');
      void pollStatus(res.jobId);
    } catch (err) {
      setImportStatus('error');
      setError(resolveApiErrorMessage(err, {}));
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => router.push('/leads')}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Import Leads</h1>
          <p className="text-sm text-muted-foreground">Upload a CSV file to add leads to the system.</p>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="border-border/60">
          <CardHeader>
            <CardTitle>Upload CSV</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1">
              <label className="text-sm font-medium">List Name</label>
              <Input
                placeholder="e.g. Q3 Leads Batch 1"
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                disabled={importStatus !== 'idle'}
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Campaign (optional)</label>
              <Select onValueChange={setOrganisationId} disabled={importStatus !== 'idle'}>
                <SelectTrigger>
                  <SelectValue placeholder="Select campaign to assign" />
                </SelectTrigger>
                <SelectContent>
                  {campaigns.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">CSV File</label>
              <input
                type="file"
                accept=".csv"
                disabled={importStatus !== 'idle'}
                className="block w-full text-sm text-muted-foreground file:mr-4 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-2 file:text-sm file:font-medium"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <Button
              className="w-full"
              disabled={importStatus !== 'idle' || !file || !listName.trim()}
              onClick={handleSubmit}
            >
              {importStatus === 'uploading' ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Uploading…</>
              ) : (
                <><Upload className="mr-2 h-4 w-4" /> Start Import</>
              )}
            </Button>
          </CardContent>
        </Card>

        <Card className="border-border/60">
          <CardHeader>
            <CardTitle>Import Progress</CardTitle>
          </CardHeader>
          <CardContent>
            {importStatus === 'idle' && (
              <p className="text-sm text-muted-foreground">Upload a file to see import progress.</p>
            )}
            {(importStatus === 'uploading' || importStatus === 'processing') && (
              <div className="flex items-center gap-3 text-sm text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
                {importStatus === 'uploading' ? 'Uploading file…' : `Processing job ${jobId}…`}
              </div>
            )}
            {importStatus === 'done' && progress && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium text-green-600">
                  <CheckCircle className="h-5 w-5" /> Import complete
                </div>
                {progress.progress && (
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-muted-foreground">Processed</dt>
                      <dd className="font-semibold">{progress.progress.processed}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Imported</dt>
                      <dd className="font-semibold text-green-600">{progress.progress.imported}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Skipped (dup)</dt>
                      <dd className="font-semibold">{progress.progress.skipped}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Invalid</dt>
                      <dd className="font-semibold text-destructive">{progress.progress.invalid}</dd>
                    </div>
                  </dl>
                )}
                <Button onClick={() => router.push('/leads')}>View Leads</Button>
              </div>
            )}
            {importStatus === 'error' && (
              <div className="flex items-center gap-2 text-sm text-destructive">
                <AlertCircle className="h-5 w-5" />
                {error ?? 'Import failed'}
              </div>
            )}
            <div className="mt-6 rounded-md bg-muted/50 p-4 text-xs text-muted-foreground">
              <p className="font-medium mb-2">Expected CSV columns:</p>
              <code>phone, firstName, lastName, email</code>
              <p className="mt-2">Phone numbers must be in E.164 format (+12125551234) or local format (auto-converted). Duplicate phones and DNC numbers are automatically skipped.</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </motion.div>
  );
}
