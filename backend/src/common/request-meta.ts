import { Request } from 'express';

export interface RequestMeta {
  ipAddress: string;
  device: string;
}

/**
 * Extract client IP and a human-readable device/browser descriptor from a request.
 * The app runs behind Docker/compose, so the real client IP arrives via
 * X-Forwarded-For (first hop). Falls back to socket IP, then 'unknown'.
 * (FR-002 / FR-011 — always returns values, never throws, marks unknown.)
 */
export function extractRequestMeta(req: Request | undefined): RequestMeta {
  if (!req) return { ipAddress: 'unknown', device: 'unknown' };

  const xff = (req.headers?.['x-forwarded-for'] as string | undefined) ?? '';
  const ipAddress =
    (xff.split(',')[0] || '').trim() ||
    (req.socket && req.socket.remoteAddress) ||
    req.ip ||
    'unknown';

  const ua = (req.headers?.['user-agent'] as string | undefined) ?? '';
  return { ipAddress: ipAddress || 'unknown', device: describeUserAgent(ua) };
}

/** Best-effort browser/OS descriptor from a User-Agent string (no external dep). */
export function describeUserAgent(ua: string): string {
  if (!ua) return 'unknown';

  let browser = 'Unknown browser';
  if (/edg/i.test(ua)) browser = 'Edge';
  else if (/opr|opera/i.test(ua)) browser = 'Opera';
  else if (/chrome|crios/i.test(ua)) browser = 'Chrome';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/safari/i.test(ua)) browser = 'Safari';
  else if (/curl|wget|postman|node|python|axios/i.test(ua)) browser = ua.split('/')[0] || 'API client';

  let os = 'Unknown OS';
  if (/windows nt 10/i.test(ua)) os = 'Windows 10/11';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/android/i.test(ua)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/mac os x/i.test(ua)) os = 'macOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  return `${browser} on ${os}`;
}
