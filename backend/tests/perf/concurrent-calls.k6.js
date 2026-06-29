// T083: Concurrent call throughput k6 test
// Goal: 50 simultaneous calls, p(95) webhook latency < 500ms

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';

export const options = {
  vus: 50,
  duration: '60s',
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
    webhook_latency: ['p(95)<500'],
  },
};

const webhookLatency = new Trend('webhook_latency');
const webhookSuccessRate = new Rate('webhook_success_rate');

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3001';
const TOKEN = __ENV.JWT_TOKEN || '';
const WEBHOOK_SECRET = __ENV.VAPI_WEBHOOK_SECRET || '';

function randomUuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

export default function () {
  const callId = randomUuid();
  const campaignId = randomUuid();

  // Simulate VAPI end-of-call-report webhook
  const payload = JSON.stringify({
    type: 'end-of-call-report',
    call: {
      id: callId,
      status: 'ended',
      endedReason: 'hangup',
      startedAt: new Date(Date.now() - 45000).toISOString(),
      endedAt: new Date().toISOString(),
    },
    transcript: [
      { role: 'assistant', message: 'Hello, this is a test call.', time: 1 },
      { role: 'user', message: 'Yes, I understand.', time: 3 },
    ],
    recordingUrl: null,
  });

  const before = Date.now();
  const res = http.post(
    `${BASE_URL}/api/webhooks/vapi`,
    payload,
    {
      headers: {
        'Content-Type': 'application/json',
        'x-vapi-secret': WEBHOOK_SECRET,
        Authorization: `Bearer ${TOKEN}`,
      },
      timeout: '10s',
    },
  );
  const latency = Date.now() - before;
  webhookLatency.add(latency);

  const ok = check(res, {
    'webhook status 2xx': (r) => r.status >= 200 && r.status < 300,
  });
  webhookSuccessRate.add(ok ? 1 : 0);

  sleep(0.1);
}
