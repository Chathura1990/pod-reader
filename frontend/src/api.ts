import type {
  CRDView,
  CRInstance,
  ClusterRef,
  ConfigResponse,
  EnvironmentHealth,
  EventView,
  HelmReleaseView,
  IamRole,
  NamespaceView,
  MetricsResponse,
  NetworkResponse,
  NodeDetailView,
  NodeView,
  PodDetail,
  PodSummary,
  PolicyResponse,
  RbacResponse,
  RecentActivityItem,
  SessionInfo,
  StorageResponse,
  WorkloadDetailView,
  WorkloadSummary,
} from './types';

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (res.status === 401) {
    throw new ApiError('Not authenticated', 401);
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.error || body.detail || detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(detail, res.status);
  }
  return (await res.json()) as T;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const api = {
  me: () => req<SessionInfo>('/auth/me'),
  logout: () => req<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  loginUrl: () => '/api/auth/login',
  connect: (credentials: string, roleArn?: string) =>
    req<SessionInfo>('/auth/connect', {
      method: 'POST',
      body: JSON.stringify({ credentials, roleArn: roleArn || undefined }),
    }),

  listRoles: (credentials: string, verify = true) =>
    req<{ roles: IamRole[]; error?: string; note?: string }>('/auth/list-roles', {
      method: 'POST',
      body: JSON.stringify({ credentials, verify }),
    }),

  environments: () => req<{ environments: EnvironmentHealth[] }>('/environments'),

  namespaces: (envId: string) =>
    req<{ namespaces: NamespaceView[] }>(`/environments/${envId}/namespaces`),

  events: (envId: string, namespace?: string) =>
    req<{ events: EventView[] }>(
      `/environments/${envId}/events${namespace ? `?namespace=${encodeURIComponent(namespace)}` : ''}`,
    ),

  recentActivity: () => req<{ events: RecentActivityItem[] }>('/events/recent'),

  workloads: (envId: string, namespace?: string) =>
    req<{ workloads: WorkloadSummary[] }>(
      `/environments/${envId}/workloads${namespace ? `?namespace=${encodeURIComponent(namespace)}` : ''}`,
    ),

  workload: (envId: string, kind: string, ns: string, name: string) =>
    req<WorkloadDetailView>(
      `/environments/${envId}/workloads/${encodeURIComponent(kind)}/${ns}/${name}`,
    ),

  clusters: () => req<{ clusters: ClusterRef[] }>('/clusters'),

  nodes: (envId: string) => req<{ nodes: NodeView[] }>(`/environments/${envId}/nodes`),

  node: (envId: string, name: string) =>
    req<NodeDetailView>(`/environments/${envId}/nodes/${name}`),

  network: (envId: string, namespace?: string) =>
    req<NetworkResponse>(
      `/environments/${envId}/network${namespace ? `?namespace=${encodeURIComponent(namespace)}` : ''}`,
    ),

  storage: (envId: string, namespace?: string) =>
    req<StorageResponse>(
      `/environments/${envId}/storage${namespace ? `?namespace=${encodeURIComponent(namespace)}` : ''}`,
    ),

  policies: (envId: string, namespace?: string) =>
    req<PolicyResponse>(
      `/environments/${envId}/policies${namespace ? `?namespace=${encodeURIComponent(namespace)}` : ''}`,
    ),

  rbac: (envId: string) => req<RbacResponse>(`/environments/${envId}/rbac`),

  helm: (envId: string, namespace?: string) =>
    req<{ releases: HelmReleaseView[] }>(
      `/environments/${envId}/helm${namespace ? `?namespace=${encodeURIComponent(namespace)}` : ''}`,
    ),

  crds: (envId: string) => req<{ crds: CRDView[] }>(`/environments/${envId}/crds`),

  metrics: (
    envId: string,
    scope: 'pod' | 'node' | 'cluster',
    opts: { namespace?: string; name?: string; range?: number },
  ) => {
    const q = new URLSearchParams({ scope });
    if (opts.namespace) q.set('namespace', opts.namespace);
    if (opts.name) q.set('name', opts.name);
    if (opts.range) q.set('range', String(opts.range));
    return req<MetricsResponse>(`/environments/${envId}/metrics?${q.toString()}`);
  },

  customResources: (
    envId: string,
    crd: CRDView,
    namespace?: string,
  ) => {
    const group = crd.group || '_';
    const q = new URLSearchParams();
    if (crd.scope === 'Namespaced') q.set('namespaced', 'true');
    if (namespace) q.set('namespace', namespace);
    return req<{ items: CRInstance[] }>(
      `/environments/${envId}/crds/${group}/${crd.version}/${crd.plural}?${q.toString()}`,
    );
  },

  pods: (envId: string, namespace?: string) =>
    req<{ pods: PodSummary[] }>(
      `/environments/${envId}/pods${namespace ? `?namespace=${encodeURIComponent(namespace)}` : ''}`,
    ),

  pod: (envId: string, ns: string, name: string) =>
    req<PodDetail>(`/environments/${envId}/pods/${ns}/${name}`),

  config: (envId: string, namespace: string) =>
    req<ConfigResponse>(
      `/environments/${envId}/config?namespace=${encodeURIComponent(namespace)}`,
    ),

  logsUrl: (
    envId: string,
    ns: string,
    name: string,
    opts: { container?: string; previous?: boolean; tailLines?: number; download?: boolean },
  ) => {
    const q = new URLSearchParams();
    if (opts.container) q.set('container', opts.container);
    if (opts.previous) q.set('previous', 'true');
    if (opts.tailLines) q.set('tailLines', String(opts.tailLines));
    if (opts.download) q.set('download', 'true');
    return `/api/environments/${envId}/pods/${ns}/${name}/logs?${q.toString()}`;
  },

  logsStreamUrl: (
    envId: string,
    ns: string,
    name: string,
    opts: { container?: string; tailLines?: number },
  ) => {
    const q = new URLSearchParams();
    if (opts.container) q.set('container', opts.container);
    if (opts.tailLines) q.set('tailLines', String(opts.tailLines));
    return `/api/environments/${envId}/pods/${ns}/${name}/logs/stream?${q.toString()}`;
  },

  logs: (
    envId: string,
    ns: string,
    name: string,
    opts: { container?: string; previous?: boolean; tailLines?: number },
  ) => {
    const q = new URLSearchParams();
    if (opts.container) q.set('container', opts.container);
    if (opts.previous) q.set('previous', 'true');
    if (opts.tailLines) q.set('tailLines', String(opts.tailLines));
    return req<{ logs: string }>(
      `/environments/${envId}/pods/${ns}/${name}/logs?${q.toString()}`,
    );
  },
};
