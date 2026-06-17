export const QUEUE_NAMES = {
  LEAD_IMPORT: 'lead-import',
  DIALING: 'dialing',
  OPT_OUT: 'opt-out',
  RECORDING_UPLOAD: 'recording-upload',
  REPORT_EXPORT: 'report-export',
  CALLBACK_SCHEDULER: 'callback-scheduler',
  DNC_IMPORT: 'dnc-import',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const QUEUE_DEFAULTS = {
  [QUEUE_NAMES.LEAD_IMPORT]: {
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    },
  },
  [QUEUE_NAMES.DIALING]: {
    defaultJobOptions: { attempts: 2, backoff: { type: 'fixed', delay: 2000 } },
  },
  [QUEUE_NAMES.OPT_OUT]: {
    defaultJobOptions: {
      priority: 1,
      attempts: 5,
      backoff: { type: 'exponential', delay: 1000 },
    },
  },
  [QUEUE_NAMES.RECORDING_UPLOAD]: {
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 10000 },
    },
  },
  [QUEUE_NAMES.REPORT_EXPORT]: {
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    },
  },
  [QUEUE_NAMES.CALLBACK_SCHEDULER]: {
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    },
  },
  [QUEUE_NAMES.DNC_IMPORT]: {
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    },
  },
} as const;
