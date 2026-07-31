import { getClients } from '../k8s/clusterClient';
import type { EnvironmentConfig, SessionCredentials, Tier } from '../types';

export type EventLevel = 'info' | 'warn' | 'error';

export interface EventView {
  level: EventLevel;
  type: string;
  reason: string;
  message: string;
  objectKind: string;
  objectName: string;
  namespace: string;
  count: number;
  lastSeen?: string;
  source?: string;
}

export interface RecentActivityItem extends EventView {
  envId: string;
  envName: string;
  tier: Tier;
}

const ERROR_REASONS =
  /BackOff|Failed|Error|Unhealthy|CrashLoop|Evicted|OOMKilled|FailedScheduling|FailedMount|FailedCreate|Killing/i;

function classify(type: string, reason: string): EventLevel {
  if (ERROR_REASONS.test(reason)) return 'error';
  if (type === 'Warning') return 'warn';
  return 'info';
}

// V1Event (core/v1) shape — accessed loosely to tolerate field variance.
function toView(e: {
  type?: string;
  reason?: string;
  message?: string;
  count?: number;
  lastTimestamp?: unknown;
  firstTimestamp?: unknown;
  eventTime?: unknown;
  involvedObject?: { kind?: string; name?: string; namespace?: string };
  metadata?: { namespace?: string };
  source?: { component?: string };
  reportingComponent?: string;
}): EventView {
  const type = e.type ?? '';
  const reason = e.reason ?? '';
  const last = e.lastTimestamp ?? e.eventTime ?? e.firstTimestamp;
  return {
    level: classify(type, reason),
    type,
    reason,
    message: e.message ?? '',
    objectKind: e.involvedObject?.kind ?? '',
    objectName: e.involvedObject?.name ?? '',
    namespace: e.involvedObject?.namespace ?? e.metadata?.namespace ?? '',
    count: e.count ?? 1,
    lastSeen: last ? new Date(last as string).toISOString() : undefined,
    source: e.source?.component ?? e.reportingComponent ?? undefined,
  };
}

function byLastSeenDesc(a: EventView, b: EventView): number {
  return (b.lastSeen ?? '').localeCompare(a.lastSeen ?? '');
}

function allNs(namespace?: string): boolean {
  return !namespace || namespace === 'all' || namespace === '*';
}

export async function listEvents(
  env: EnvironmentConfig,
  namespace: string | undefined,
  creds?: SessionCredentials,
): Promise<EventView[]> {
  const { core } = await getClients(env, creds);
  const res = allNs(namespace)
    ? await core.listEventForAllNamespaces()
    : await core.listNamespacedEvent(namespace!);
  return res.body.items.map(toView).sort(byLastSeenDesc);
}

/**
 * Estate-wide recent activity: fan out across the session's clusters, take the
 * newest events from each, merge and sort. Failing clusters are skipped.
 */
export async function recentActivity(
  envs: EnvironmentConfig[],
  creds: SessionCredentials | undefined,
  perCluster = 20,
  limit = 40,
): Promise<RecentActivityItem[]> {
  const results = await Promise.allSettled(
    envs.map(async (env) => {
      const events = await listEvents(env, undefined, creds);
      return events.slice(0, perCluster).map<RecentActivityItem>((e) => ({
        ...e,
        envId: env.id,
        envName: env.name,
        tier: env.tier,
      }));
    }),
  );
  const all = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  all.sort(byLastSeenDesc);
  return all.slice(0, limit);
}
