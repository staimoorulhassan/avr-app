'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { motion } from 'framer-motion';
import { z } from 'zod';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { resolveApiErrorMessage } from '@/lib/resolve-api-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

const campaignSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  dialingMode: z.enum(['predictive', 'progressive', 'preview']),
  timezone: z.string().min(1, 'Timezone is required'),
  callerId: z.string().min(1, 'Caller ID is required'),
  callWindowStart: z.string().regex(/^\d{2}:\d{2}$/, 'Format HH:MM'),
  callWindowEnd: z.string().regex(/^\d{2}:\d{2}$/, 'Format HH:MM'),
  maxAttemptsPerLead: z.coerce.number().int().min(1).max(10),
  amdAction: z.enum(['skip', 'hangup']),
  vapiAssistantId: z.string().optional(),
});

type CampaignFormValues = z.infer<typeof campaignSchema>;

export default function CampaignEditPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const isNew = params.id === 'new';

  const [loading, setLoading] = useState(!isNew);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const form = useForm<CampaignFormValues>({
    resolver: zodResolver(campaignSchema) as Resolver<CampaignFormValues>,
    defaultValues: {
      name: '',
      dialingMode: 'progressive',
      timezone: 'America/New_York',
      callerId: '',
      callWindowStart: '09:00',
      callWindowEnd: '17:00',
      maxAttemptsPerLead: 3,
      amdAction: 'hangup',
      vapiAssistantId: '',
    },
  });

  const load = useCallback(async () => {
    if (isNew) return;
    setLoading(true);
    try {
      const data = await apiFetch<CampaignFormValues & { vapiConfig?: { assistantId?: string } }>(
        `/api/v1/calling/campaigns/${params.id}`,
      );
      form.reset({
        name: data.name,
        dialingMode: data.dialingMode,
        timezone: data.timezone,
        callerId: data.callerId,
        callWindowStart: data.callWindowStart,
        callWindowEnd: data.callWindowEnd,
        maxAttemptsPerLead: data.maxAttemptsPerLead,
        amdAction: data.amdAction,
        vapiAssistantId: data.vapiConfig?.assistantId ?? '',
      });
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setLoading(false);
    }
  }, [isNew, params.id, form]);

  useEffect(() => { void load(); }, [load]);

  const onSubmit = async (values: CampaignFormValues) => {
    setSubmitting(true);
    setError(null);
    try {
      const body = {
        ...values,
        vapiConfig: values.vapiAssistantId ? { assistantId: values.vapiAssistantId } : {},
      };
      if (isNew) {
        await apiFetch('/api/v1/calling/campaigns', {
          method: 'POST',
          body: JSON.stringify(body),
        });
      } else {
        await apiFetch(`/api/v1/calling/campaigns/${params.id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      }
      router.push('/campaigns');
    } catch (err) {
      setError(resolveApiErrorMessage(err, {}));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => router.push('/campaigns')}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {isNew ? 'New Campaign' : 'Edit Campaign'}
          </h1>
          <p className="text-sm text-muted-foreground">Configure outbound calling parameters.</p>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <Card className="border-border/60">
        <CardHeader>
          <CardTitle>Campaign Settings</CardTitle>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-6 md:grid-cols-2">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Campaign Name</FormLabel>
                    <FormControl><Input placeholder="Q3 Outreach" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="dialingMode"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Dialing Mode</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="predictive">Predictive</SelectItem>
                        <SelectItem value="progressive">Progressive</SelectItem>
                        <SelectItem value="preview">Preview</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="timezone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Timezone</FormLabel>
                    <FormControl><Input placeholder="America/New_York" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="callerId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Caller ID (E.164)</FormLabel>
                    <FormControl><Input placeholder="+12125551234" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="callWindowStart"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Call Window Start (HH:MM)</FormLabel>
                    <FormControl><Input placeholder="09:00" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="callWindowEnd"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Call Window End (HH:MM)</FormLabel>
                    <FormControl><Input placeholder="17:00" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="maxAttemptsPerLead"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Max Attempts per Lead</FormLabel>
                    <FormControl><Input type="number" min={1} max={10} {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="amdAction"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>AMD Action (voicemail detected)</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="hangup">Hang up</SelectItem>
                        <SelectItem value="skip">Skip (no action)</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="vapiAssistantId"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>VAPI Assistant ID (optional)</FormLabel>
                    <FormControl>
                      <Input placeholder="asst_xxxxxxxxxxxxxxxx" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="md:col-span-2 flex justify-end gap-3">
                <Button type="button" variant="outline" onClick={() => router.push('/campaigns')}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Saving…' : isNew ? 'Create Campaign' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </motion.div>
  );
}
