import type {
  V1Container,
  V1ContainerStatus,
  V1Pod,
} from '@kubernetes/client-node';
import { Log } from '@kubernetes/client-node';
import type { Writable } from 'stream';
import { getClients } from '../k8s/clusterClient';
import type {
  ConfigMapView,
  ContainerInfo,
  EnvironmentConfig,
  EnvironmentHealth,
  PodDetail,
  PodHealth,
  PodSummary,
  SessionCredentials,
  WorkloadSpecView,
} from '../types';

/** Cache/isolation key derived from the caller's identity (never the secret). */
function idKey(creds?: SessionCredentials): string {
  return creds?.accessKeyId ? creds.accessKeyId.slice(-6) : 'default';
}

const UNSTABLE_WAITING_REASONS = new Set([
  'CrashLoopBackOff',
  'ImagePullBackOff',
  'ErrImagePull',
  'CreateContainerConfigError',
  'CreateContainerError',
  'RunContainerError',
]);

// ── simple TTL cache to protect the API server from repeated reads ──
interface CacheEntry<T> {
  value: T;
  expires: number;
}
const cache = new Map<string, CacheEntry<unknown>>();

async function cached<T>(key: string, ttlSeconds: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const value = await fn();
  cache.set(key, { value, expires: Date.now() + ttlSeconds * 1000 });
  return value;
}

function componentOf(pod: V1Pod): string | undefined {
  const labels = pod.metadata?.labels ?? {};
  return (
    labels['app.kubernetes.io/name'] ||
    labels['app'] ||
    labels['k8s-app'] ||
    pod.metadata?.ownerReferences?.[0]?.name
  );
}

function ageSeconds(pod: V1Pod): number {
  const ts = pod.metadata?.creationTimestamp;
  if (!ts) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 1000));
}

function deriveStatus(pod: V1Pod): { status: string; unstable: boolean } {
  const statuses = pod.status?.containerStatuses ?? [];
  // Waiting reasons take precedence (CrashLoopBackOff etc.)
  for (const cs of statuses) {
    const reason = cs.state?.waiting?.reason;
    if (reason) {
      return { status: reason, unstable: UNSTABLE_WAITING_REASONS.has(reason) };
    }
  }
  for (const cs of statuses) {
    const term = cs.state?.terminated;
    if (term && term.exitCode !== 0) {
      return { status: term.reason || 'Error', unstable: true };
    }
  }
  const phase = pod.status?.phase ?? 'Unknown';
  if (phase === 'Failed') return { status: 'Failed', unstable: true };
  if (phase === 'Pending') return { status: 'Pending', unstable: true };

  const total = statuses.length;
  const ready = statuses.filter((c) => c.ready).length;
  if (phase === 'Running' && total > 0 && ready < total) {
    return { status: 'NotReady', unstable: true };
  }
  return { status: phase, unstable: false };
}

function readyString(pod: V1Pod): string {
  const statuses = pod.status?.containerStatuses ?? [];
  const ready = statuses.filter((c) => c.ready).length;
  return `${ready}/${statuses.length}`;
}

function totalRestarts(pod: V1Pod): number {
  return (pod.status?.containerStatuses ?? []).reduce(
    (sum, c) => sum + (c.restartCount ?? 0),
    0,
  );
}

function healthFor(unstable: boolean, restarts: number): PodHealth {
  if (unstable) return 'critical';
  if (restarts > 5) return 'warning';
  return 'healthy';
}

function toSummary(pod: V1Pod): PodSummary {
  const { status, unstable } = deriveStatus(pod);
  const restarts = totalRestarts(pod);
  const unstableFinal = unstable || restarts > 10;
  return {
    name: pod.metadata?.name ?? '',
    namespace: pod.metadata?.namespace ?? '',
    component: componentOf(pod),
    phase: pod.status?.phase ?? 'Unknown',
    status,
    health: healthFor(unstableFinal, restarts),
    ready: readyString(pod),
    restarts,
    ageSeconds: ageSeconds(pod),
    node: pod.spec?.nodeName,
    primaryImage: pod.spec?.containers?.[0]?.image,
    unstable: unstableFinal,
  };
}

function containerInfo(spec: V1Container, cs?: V1ContainerStatus): ContainerInfo {
  return {
    name: spec.name,
    image: cs?.image || spec.image || '',
    ready: cs?.ready ?? false,
    restartCount: cs?.restartCount ?? 0,
    lastTerminationReason: cs?.lastState?.terminated?.reason,
    lastTerminationExitCode: cs?.lastState?.terminated?.exitCode,
    requests: {
      cpu: spec.resources?.requests?.['cpu'],
      memory: spec.resources?.requests?.['memory'],
    },
    limits: {
      cpu: spec.resources?.limits?.['cpu'],
      memory: spec.resources?.limits?.['memory'],
    },
  };
}

// ── public service functions ──

export async function listPods(
  env: EnvironmentConfig,
  namespace: string | undefined,
  ttlSeconds: number,
  creds?: SessionCredentials,
): Promise<PodSummary[]> {
  return cached(
    `pods:${idKey(creds)}:${env.id}:${namespace ?? '*'}`,
    ttlSeconds,
    async () => {
      const { core } = await getClients(env, creds);
    const res = namespace
      ? await core.listNamespacedPod(namespace)
      : await core.listPodForAllNamespaces();
    return res.body.items.map(toSummary).sort((a, b) => {
      if (a.unstable !== b.unstable) return a.unstable ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  });
}

/** Pods matching a label selector in a namespace (used for workload drill-down). */
export async function listPodsBySelector(
  env: EnvironmentConfig,
  namespace: string,
  labelSelector: string,
  creds?: SessionCredentials,
): Promise<PodSummary[]> {
  const { core } = await getClients(env, creds);
  const res = await core.listNamespacedPod(
    namespace,
    undefined, // pretty
    undefined, // allowWatchBookmarks
    undefined, // continue
    undefined, // fieldSelector
    labelSelector,
  );
  return res.body.items.map(toSummary).sort((a, b) => {
    if (a.unstable !== b.unstable) return a.unstable ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/** Pods scheduled on a given node. */
export async function listPodsByNode(
  env: EnvironmentConfig,
  nodeName: string,
  creds?: SessionCredentials,
): Promise<PodSummary[]> {
  const { core } = await getClients(env, creds);
  const res = await core.listPodForAllNamespaces(
    undefined, // allowWatchBookmarks
    undefined, // continue
    `spec.nodeName=${nodeName}`, // fieldSelector
  );
  return res.body.items.map(toSummary).sort((a, b) => a.name.localeCompare(b.name));
}

export async function environmentHealth(
  env: EnvironmentConfig,
  ttlSeconds: number,
  creds?: SessionCredentials,
): Promise<EnvironmentHealth> {
  const base: EnvironmentHealth = {
    id: env.id,
    name: env.name,
    tier: env.tier,
    region: env.region,
    accountId: env.accountId,
    clusterName: env.clusterName,
    reachable: false,
    health: 'unknown',
    pods: { total: 0, running: 0, pending: 0, failed: 0, unstable: 0 },
    lastRefreshed: new Date().toISOString(),
  };
  try {
    const pods = await listPods(env, undefined, ttlSeconds, creds);
    const running = pods.filter((p) => p.phase === 'Running' && !p.unstable).length;
    const pending = pods.filter((p) => p.phase === 'Pending').length;
    const failed = pods.filter((p) => p.phase === 'Failed').length;
    const unstable = pods.filter((p) => p.unstable).length;

    let nodes: EnvironmentHealth['nodes'];
    try {
      const { core } = await getClients(env, creds);
      const nodeRes = await core.listNode();
      const total = nodeRes.body.items.length;
      const ready = nodeRes.body.items.filter((n) =>
        n.status?.conditions?.some((c) => c.type === 'Ready' && c.status === 'True'),
      ).length;
      nodes = { total, ready };
    } catch {
      // node listing may not be permitted; ignore.
    }

    const health: PodHealth =
      unstable > 0 ? 'critical' : pending > 0 ? 'warning' : 'healthy';

    return {
      ...base,
      reachable: true,
      health,
      pods: { total: pods.length, running, pending, failed, unstable },
      nodes,
    };
  } catch (err) {
    return { ...base, error: (err as Error).message };
  }
}

export async function podDetail(
  env: EnvironmentConfig,
  namespace: string,
  name: string,
  creds?: SessionCredentials,
): Promise<PodDetail> {
  const { core } = await getClients(env, creds);
  const podRes = await core.readNamespacedPod(name, namespace);
  const pod = podRes.body;
  const summary = toSummary(pod);

  const statusByName = new Map(
    (pod.status?.containerStatuses ?? []).map((c) => [c.name, c]),
  );
  const containers = (pod.spec?.containers ?? []).map((c) =>
    containerInfo(c, statusByName.get(c.name)),
  );

  let events: PodDetail['events'] = [];
  try {
    const evRes = await core.listNamespacedEvent(
      namespace,
      undefined,
      undefined,
      undefined,
      `involvedObject.name=${name}`,
    );
    events = evRes.body.items
      .map((e) => ({
        type: e.type ?? '',
        reason: e.reason ?? '',
        message: e.message ?? '',
        count: e.count ?? 1,
        lastSeen: (e.lastTimestamp ?? e.eventTime)?.toString(),
      }))
      .slice(-25);
  } catch {
    // events optional
  }

  return {
    ...summary,
    containers,
    ownerKind: pod.metadata?.ownerReferences?.[0]?.kind,
    ownerName: pod.metadata?.ownerReferences?.[0]?.name,
    conditions: (pod.status?.conditions ?? []).map((c) => ({
      type: c.type,
      status: c.status,
      reason: c.reason,
      message: c.message,
    })),
    events,
  };
}

/** Empty / "all" => list across all namespaces. */
function allNs(namespace?: string): boolean {
  return !namespace || namespace === 'all' || namespace === '*';
}

export async function listConfigMaps(
  env: EnvironmentConfig,
  namespace: string | undefined,
  creds?: SessionCredentials,
): Promise<ConfigMapView[]> {
  const { core } = await getClients(env, creds);
  const res = allNs(namespace)
    ? await core.listConfigMapForAllNamespaces()
    : await core.listNamespacedConfigMap(namespace!);
  return res.body.items.map((cm) => ({
    name: cm.metadata?.name ?? '',
    namespace: cm.metadata?.namespace ?? namespace ?? '',
    data: cm.data ?? {},
  }));
}

/** Secret KEY NAMES only — values are never returned. */
export async function listSecretKeys(
  env: EnvironmentConfig,
  namespace: string | undefined,
  creds?: SessionCredentials,
): Promise<{ name: string; namespace: string; keys: string[] }[]> {
  const { core } = await getClients(env, creds);
  const res = allNs(namespace)
    ? await core.listSecretForAllNamespaces()
    : await core.listNamespacedSecret(namespace!);
  return res.body.items.map((s) => ({
    name: s.metadata?.name ?? '',
    namespace: s.metadata?.namespace ?? namespace ?? '',
    keys: Object.keys(s.data ?? {}),
  }));
}

export async function workloadSpecs(
  env: EnvironmentConfig,
  namespace: string | undefined,
  creds?: SessionCredentials,
): Promise<WorkloadSpecView[]> {
  const { apps } = await getClients(env, creds);
  const out: WorkloadSpecView[] = [];
  const all = allNs(namespace);

  const deps = all
    ? await apps.listDeploymentForAllNamespaces()
    : await apps.listNamespacedDeployment(namespace!);
  for (const d of deps.body.items) {
    out.push({
      kind: 'Deployment',
      name: d.metadata?.name ?? '',
      namespace: d.metadata?.namespace ?? namespace ?? '',
      desiredReplicas: d.spec?.replicas,
      availableReplicas: d.status?.availableReplicas,
      images: (d.spec?.template.spec?.containers ?? []).map((c) => c.image ?? ''),
      spec: d.spec?.template.spec,
    });
  }

  const sts = all
    ? await apps.listStatefulSetForAllNamespaces()
    : await apps.listNamespacedStatefulSet(namespace!);
  for (const s of sts.body.items) {
    out.push({
      kind: 'StatefulSet',
      name: s.metadata?.name ?? '',
      namespace: s.metadata?.namespace ?? namespace ?? '',
      desiredReplicas: s.spec?.replicas,
      availableReplicas: s.status?.availableReplicas,
      images: (s.spec?.template.spec?.containers ?? []).map((c) => c.image ?? ''),
      spec: s.spec?.template.spec,
    });
  }

  return out;
}

/**
 * Follow a container's logs, piping lines into `out`. Returns an abortable
 * handle; call `.abort()` to stop the upstream stream when the client leaves.
 */
export async function streamPodLogs(
  env: EnvironmentConfig,
  namespace: string,
  pod: string,
  container: string | undefined,
  out: Writable,
  opts: { tailLines?: number },
  creds?: SessionCredentials,
): Promise<{ abort: () => void }> {
  const { kc } = await getClients(env, creds);
  const log = new Log(kc);
  const request = await log.log(namespace, pod, container ?? '', out, {
    follow: true,
    tailLines: opts.tailLines ?? 200,
    pretty: false,
    timestamps: true,
  });
  return {
    abort: () => {
      try {
        (request as { abort?: () => void })?.abort?.();
      } catch {
        /* already closed */
      }
    },
  };
}

export async function podLogs(
  env: EnvironmentConfig,
  namespace: string,
  pod: string,
  container: string | undefined,
  opts: { previous?: boolean; tailLines?: number; sinceSeconds?: number },
  creds?: SessionCredentials,
): Promise<string> {
  const { core } = await getClients(env, creds);
  const res = await core.readNamespacedPodLog(
    pod,
    namespace,
    container,
    undefined, // follow
    undefined, // insecureSkipTLSVerifyBackend
    undefined, // limitBytes
    undefined, // pretty
    opts.previous,
    opts.sinceSeconds,
    opts.tailLines,
    true, // timestamps
  );
  return typeof res.body === 'string' ? res.body : String(res.body);
}
