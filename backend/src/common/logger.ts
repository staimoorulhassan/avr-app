import { Logger } from '@nestjs/common';

export interface CallLogger {
  log(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
  debug(msg: string, meta?: Record<string, unknown>): void;
}

export function createCallLogger(callId: string, context = 'Call'): CallLogger {
  const logger = new Logger(context);
  const prefix = `[call:${callId}]`;

  const format = (msg: string, meta?: Record<string, unknown>) =>
    meta ? `${prefix} ${msg} ${JSON.stringify(meta)}` : `${prefix} ${msg}`;

  return {
    log: (msg, meta) => logger.log(format(msg, meta)),
    warn: (msg, meta) => logger.warn(format(msg, meta)),
    error: (msg, meta) => logger.error(format(msg, meta)),
    debug: (msg, meta) => logger.debug(format(msg, meta)),
  };
}
