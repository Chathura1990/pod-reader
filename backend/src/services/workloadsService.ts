import { getClients } from '../k8s/clusterClient';
import type {
  EnvironmentConfig,
  PodHealth,
  PodSummary,
  SessionCredentials,
} from '../types';
import { listPodsBySelector } from './clusterService';

export interface WorkloadSummary {
  kind: string;
  name: string;
  namespace: string;
  ageSeconds: number;
  desired: number; // -1 => not applicable (e.g. CronJob)
  ready: number;
  images: string[];
  health: PodHealth;
  info?: string; // schedule, job status, etc.
}

export interface WorkloadDetailView extends WorkloadSummary {
  labels: Record<string, string>;
  selector: Record<string, string>;
  spec: unknown;
  pods: PodSummary[];
}

const KINDS = [
  'deployment',
  'statefulset',
  'daemonset',
  'replicaset',
  'job',
  'cronjob',
] as const;
export type WorkloadKind = (typeof KINDS)[number];

function allNs(namespace?: string): boolean {
  return !namespace || namespace === 'all' || namespace === '*';
}

function age(ts?: unknown): number {
  if (!ts) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(ts as string).getTime()) / 1000));
}

function healthFrom(desired: number, ready: number): PodHealth {
  if (desired <= 0) return 'unknown';
  if (ready >= desired) return 'healthy';
  if (ready === 0) return 'critical';
  return 'warning';
}

function imagesOf(containers?: { image?: string }[]): string[] {
  return (containers ?? []).map((c) => c.image ?? '').filter(Boolean);
}

export async function listWorkloads(
  env: EnvironmentConfig,
  namespace: string | undefined,
  creds?: SessionCredentials,
): Promise<WorkloadSummary[]> {
  const { apps, batch } = await getClients(env, creds);
  const all = allNs(namespace);
  const out: WorkloadSummary[] = [];

  const tasks = [
    (async () => {
      const r = all
        ? await apps.listDeploymentForAllNamespaces()
        : await apps.listNamespacedDeployment(namespace!);
      for (const d of r.body.items) {
        const desired = d.spec?.replicas ?? 0;
        const ready = d.status?.readyReplicas ?? 0;
        out.push({
          kind: 'Deployment',
          name: d.metadata?.name ?? '',
          namespace: d.metadata?.namespace ?? '',
          ageSeconds: age(d.metadata?.creationTimestamp),
          desired,
          ready,
          images: imagesOf(d.spec?.template.spec?.containers),
          health: healthFrom(desired, ready),
        });
      }
    })(),
    (async () => {
      const r = all
        ? await apps.listStatefulSetForAllNamespaces()
        : await apps.listNamespacedStatefulSet(namespace!);
      for (const s of r.body.items) {
        const desired = s.spec?.replicas ?? 0;
        const ready = s.status?.readyReplicas ?? 0;
        out.push({
          kind: 'StatefulSet',
          name: s.metadata?.name ?? '',
          namespace: s.metadata?.namespace ?? '',
          ageSeconds: age(s.metadata?.creationTimestamp),
          desired,
          ready,
          images: imagesOf(s.spec?.template.spec?.containers),
          health: healthFrom(desired, ready),
        });
      }
    })(),
    (async () => {
      const r = all
        ? await apps.listDaemonSetForAllNamespaces()
        : await apps.listNamespacedDaemonSet(namespace!);
      for (const d of r.body.items) {
        const desired = d.status?.desiredNumberScheduled ?? 0;
        const ready = d.status?.numberReady ?? 0;
        out.push({
          kind: 'DaemonSet',
          name: d.metadata?.name ?? '',
          namespace: d.metadata?.namespace ?? '',
          ageSeconds: age(d.metadata?.creationTimestamp),
          desired,
          ready,
          images: imagesOf(d.spec?.template.spec?.containers),
          health: healthFrom(desired, ready),
        });
      }
    })(),
    (async () => {
      const r = all
        ? await apps.listReplicaSetForAllNamespaces()
        : await apps.listNamespacedReplicaSet(namespace!);
      for (const rs of r.body.items) {
        const desired = rs.spec?.replicas ?? 0;
        // Skip old, scaled-down ReplicaSets owned by a Deployment (noise).
        if (desired === 0 && (rs.metadata?.ownerReferences?.length ?? 0) > 0) continue;
        const ready = rs.status?.readyReplicas ?? 0;
        out.push({
          kind: 'ReplicaSet',
          name: rs.metadata?.name ?? '',
          namespace: rs.metadata?.namespace ?? '',
          ageSeconds: age(rs.metadata?.creationTimestamp),
          desired,
          ready,
          images: imagesOf(rs.spec?.template?.spec?.containers),
          health: healthFrom(desired, ready),
        });
      }
    })(),
    (async () => {
      const r = all
        ? await batch.listJobForAllNamespaces()
        : await batch.listNamespacedJob(namespace!);
      for (const j of r.body.items) {
        const completions = j.spec?.completions ?? 1;
        const succeeded = j.status?.succeeded ?? 0;
        const failed = j.status?.failed ?? 0;
        const active = j.status?.active ?? 0;
        out.push({
          kind: 'Job',
          name: j.metadata?.name ?? '',
          namespace: j.metadata?.namespace ?? '',
          ageSeconds: age(j.metadata?.creationTimestamp),
          desired: completions,
          ready: succeeded,
          images: imagesOf(j.spec?.template.spec?.containers),
          health: failed > 0 ? 'critical' : succeeded >= completions ? 'healthy' : 'warning',
          info: active ? `${active} active` : failed ? `${failed} failed` : undefined,
        });
      }
    })(),
    (async () => {
      const r = all
        ? await batch.listCronJobForAllNamespaces()
        : await batch.listNamespacedCronJob(namespace!);
      for (const c of r.body.items) {
        const suspended = c.spec?.suspend ?? false;
        const active = c.status?.active?.length ?? 0;
        out.push({
          kind: 'CronJob',
          name: c.metadata?.name ?? '',
          namespace: c.metadata?.namespace ?? '',
          ageSeconds: age(c.metadata?.creationTimestamp),
          desired: -1,
          ready: active,
          images: imagesOf(c.spec?.jobTemplate.spec?.template.spec?.containers),
          health: suspended ? 'unknown' : 'healthy',
          info: `${c.spec?.schedule ?? ''}${suspended ? ' · suspended' : ''}`,
        });
      }
    })(),
  ];

  await Promise.allSettled(tasks);

  return out.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind.localeCompare(b.kind),
  );
}

function selectorString(matchLabels?: Record<string, string>): string {
  return Object.entries(matchLabels ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join(',');
}

export async function workloadDetail(
  env: EnvironmentConfig,
  kind: string,
  namespace: string,
  name: string,
  creds?: SessionCredentials,
): Promise<WorkloadDetailView> {
  const { apps, batch } = await getClients(env, creds);
  const k = kind.toLowerCase();

  let meta: { labels?: Record<string, string>; creationTimestamp?: unknown } | undefined;
  let matchLabels: Record<string, string> = {};
  let podSpec: unknown;
  let images: string[] = [];
  let desired = 0;
  let ready = 0;
  let displayKind = kind;
  let info: string | undefined;

  if (k === 'deployment') {
    const d = (await apps.readNamespacedDeployment(name, namespace)).body;
    meta = d.metadata;
    matchLabels = d.spec?.selector.matchLabels ?? {};
    podSpec = d.spec?.template.spec;
    images = imagesOf(d.spec?.template.spec?.containers);
    desired = d.spec?.replicas ?? 0;
    ready = d.status?.readyReplicas ?? 0;
    displayKind = 'Deployment';
  } else if (k === 'statefulset') {
    const s = (await apps.readNamespacedStatefulSet(name, namespace)).body;
    meta = s.metadata;
    matchLabels = s.spec?.selector.matchLabels ?? {};
    podSpec = s.spec?.template.spec;
    images = imagesOf(s.spec?.template.spec?.containers);
    desired = s.spec?.replicas ?? 0;
    ready = s.status?.readyReplicas ?? 0;
    displayKind = 'StatefulSet';
  } else if (k === 'daemonset') {
    const d = (await apps.readNamespacedDaemonSet(name, namespace)).body;
    meta = d.metadata;
    matchLabels = d.spec?.selector.matchLabels ?? {};
    podSpec = d.spec?.template.spec;
    images = imagesOf(d.spec?.template.spec?.containers);
    desired = d.status?.desiredNumberScheduled ?? 0;
    ready = d.status?.numberReady ?? 0;
    displayKind = 'DaemonSet';
  } else if (k === 'replicaset') {
    const rs = (await apps.readNamespacedReplicaSet(name, namespace)).body;
    meta = rs.metadata;
    matchLabels = rs.spec?.selector.matchLabels ?? {};
    podSpec = rs.spec?.template?.spec;
    images = imagesOf(rs.spec?.template?.spec?.containers);
    desired = rs.spec?.replicas ?? 0;
    ready = rs.status?.readyReplicas ?? 0;
    displayKind = 'ReplicaSet';
  } else if (k === 'job') {
    const j = (await batch.readNamespacedJob(name, namespace)).body;
    meta = j.metadata;
    matchLabels = j.spec?.selector?.matchLabels ?? {};
    podSpec = j.spec?.template.spec;
    images = imagesOf(j.spec?.template.spec?.containers);
    desired = j.spec?.completions ?? 1;
    ready = j.status?.succeeded ?? 0;
    displayKind = 'Job';
  } else if (k === 'cronjob') {
    const c = (await batch.readNamespacedCronJob(name, namespace)).body;
    meta = c.metadata;
    podSpec = c.spec?.jobTemplate.spec?.template.spec;
    images = imagesOf(c.spec?.jobTemplate.spec?.template.spec?.containers);
    desired = -1;
    ready = c.status?.active?.length ?? 0;
    info = `${c.spec?.schedule ?? ''}${c.spec?.suspend ? ' · suspended' : ''}`;
    displayKind = 'CronJob';
  } else {
    throw new Error(`Unsupported workload kind: ${kind}`);
  }

  const selector = selectorString(matchLabels);
  const pods =
    selector && k !== 'cronjob'
      ? await listPodsBySelector(env, namespace, selector, creds)
      : [];

  return {
    kind: displayKind,
    name,
    namespace,
    ageSeconds: age(meta?.creationTimestamp),
    desired,
    ready,
    images,
    health: k === 'cronjob' ? (info?.includes('suspended') ? 'unknown' : 'healthy') : healthFrom(desired, ready),
    info,
    labels: meta?.labels ?? {},
    selector: matchLabels,
    spec: podSpec,
    pods,
  };
}
