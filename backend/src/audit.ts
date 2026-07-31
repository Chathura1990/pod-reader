import { logger } from './logger';
import type { AuthenticatedUser } from './types';

export interface AuditEvent {
  timestamp: string;
  user: string;
  role: string;
  action: string;
  environment?: string;
  target?: string;
  sourceIp?: string;
  result: 'allow' | 'deny';
}

// In-memory ring buffer for the demo. In production, persist to Postgres
// (see docs/plan.md §6 audit_events) — this module is the single choke point.
const buffer: AuditEvent[] = [];
const MAX = 5000;

export function audit(
  user: AuthenticatedUser | undefined,
  action: string,
  result: 'allow' | 'deny',
  extra: { environment?: string; target?: string; sourceIp?: string } = {},
): void {
  const event: AuditEvent = {
    timestamp: new Date().toISOString(),
    user: user?.email ?? 'anonymous',
    role: user?.role ?? 'none',
    action,
    result,
    ...extra,
  };
  buffer.push(event);
  if (buffer.length > MAX) buffer.shift();
  logger.info({ audit: event }, 'audit');
}

export function recentAudit(limit = 200): AuditEvent[] {
  return buffer.slice(-limit).reverse();
}
