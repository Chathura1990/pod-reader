import { getClients } from '../k8s/clusterClient';
import type {
  EnvironmentConfig,
  PodHealth,
  PodSummary,
  SessionCredentials,
} from '../types';
import { listPodsByNode } from './clusterService';

export interface NodeView {
  name: string;
  ready: boolean;
  health: PodHealth;
  roles: string[];
  version: string;
  ageSeconds: number;
  cpu?: string;
  memory?: string;
  internalIP?: string;
  instanceType?: string;
  pressure: string[]; // active pressure conditions
  taints: number;
}

export interface NodeDetailView extends NodeView {
  conditions: { type: string; status: string; reason?: string; message?: string }[];
  capacity: Record<string, string>;
  allocatable: Record<string, string>;
  labels: Record<string, string>;
  pods: PodSummary[];
}

function rolesOf(labels: Record<string, string>): string[] {
  const roles = Object.keys(labels)
    .filter((k) => k.startsWith('node-role.kubernetes.io/'))
    .map((k) => k.replace('node-role.kubernetes.io/', ''))
    .filter(Boolean);
  return roles.length ? roles : ['worker'];
}

function age(ts?: unknown): number {
  if (!ts) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(ts as string).getTime()) / 1000));
}

// Minimal shapes we read off V1Node.
interface NodeLike {
  metadata?: { name?: string; labels?: Record<string, string>; creationTimestamp?: unknown };
  status?: {
    conditions?: { type?: string; status?: string; reason?: string; message?: string }[];
    nodeInfo?: { kubeletVersion?: string };
    capacity?: Record<string, string>;
    allocatable?: Record<string, string>;
    addresses?: { type?: string; address?: string }[];
  };
  spec?: { taints?: unknown[] };
}

function toView(n: NodeLike): NodeView {
  const labels = n.metadata?.labels ?? {};
  const conditions = n.status?.conditions ?? [];
  const ready = conditions.some((c) => c.type === 'Ready' && c.status === 'True');
  const pressure = conditions
    .filter((c) => c.type !== 'Ready' && c.status === 'True')
    .map((c) => c.type ?? '')
    .filter(Boolean);
  const internalIP = n.status?.addresses?.find((a) => a.type === 'InternalIP')?.address;
  return {
    name: n.metadata?.name ?? '',
    ready,
    health: !ready ? 'critical' : pressure.length ? 'warning' : 'healthy',
    roles: rolesOf(labels),
    version: n.status?.nodeInfo?.kubeletVersion ?? '',
    ageSeconds: age(n.metadata?.creationTimestamp),
    cpu: n.status?.capacity?.['cpu'],
    memory: n.status?.capacity?.['memory'],
    internalIP,
    instanceType: labels['node.kubernetes.io/instance-type'] || labels['beta.kubernetes.io/instance-type'],
    pressure,
    taints: n.spec?.taints?.length ?? 0,
  };
}

export async function listNodes(
  env: EnvironmentConfig,
  creds?: SessionCredentials,
): Promise<NodeView[]> {
  const { core } = await getClients(env, creds);
  const res = await core.listNode();
  return res.body.items.map(toView).sort((a, b) => a.name.localeCompare(b.name));
}

export async function nodeDetail(
  env: EnvironmentConfig,
  name: string,
  creds?: SessionCredentials,
): Promise<NodeDetailView> {
  const { core } = await getClients(env, creds);
  const n = (await core.readNode(name)).body as NodeLike;
  const base = toView(n);
  let pods: PodSummary[] = [];
  try {
    pods = await listPodsByNode(env, name, creds);
  } catch {
    /* pod listing optional */
  }
  return {
    ...base,
    conditions: (n.status?.conditions ?? []).map((c) => ({
      type: c.type ?? '',
      status: c.status ?? '',
      reason: c.reason,
      message: c.message,
    })),
    capacity: n.status?.capacity ?? {},
    allocatable: n.status?.allocatable ?? {},
    labels: n.metadata?.labels ?? {},
    pods,
  };
}
