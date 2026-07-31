export type Role = 'qa' | 'dev' | 'devops';
export type Tier = 'dev' | 'staging' | 'prod';
export type PodHealth = 'healthy' | 'warning' | 'critical' | 'unknown';

export interface User {
  email: string;
  name?: string;
  role: Role;
  groups: string[];
}

export interface IamRole {
  name: string;
  arn: string;
}

export interface SessionInfo {
  user: User;
  accountId?: string;
  callerArn?: string;
  clusterCount?: number;
  expiresAt: string;
  authMode: 'creds' | 'dev' | 'oidc';
}

export interface EnvironmentHealth {
  id: string;
  name: string;
  tier: Tier;
  region: string;
  accountId: string;
  clusterName: string;
  reachable: boolean;
  error?: string;
  health: PodHealth;
  pods: { total: number; running: number; pending: number; failed: number; unstable: number };
  nodes?: { total: number; ready: number };
  lastRefreshed: string;
}

export interface PodSummary {
  name: string;
  namespace: string;
  component?: string;
  phase: string;
  status: string;
  health: PodHealth;
  ready: string;
  restarts: number;
  ageSeconds: number;
  node?: string;
  primaryImage?: string;
  unstable: boolean;
}

export interface ContainerInfo {
  name: string;
  image: string;
  ready: boolean;
  restartCount: number;
  lastTerminationReason?: string;
  lastTerminationExitCode?: number;
  requests?: { cpu?: string; memory?: string };
  limits?: { cpu?: string; memory?: string };
}

export interface PodDetail extends PodSummary {
  containers: ContainerInfo[];
  ownerKind?: string;
  ownerName?: string;
  conditions: { type: string; status: string; reason?: string; message?: string }[];
  events: { type: string; reason: string; message: string; count: number; lastSeen?: string }[];
}

export interface ConfigMapView {
  name: string;
  namespace: string;
  data: Record<string, string>;
}

export interface WorkloadSpecView {
  kind: string;
  name: string;
  namespace: string;
  desiredReplicas?: number;
  availableReplicas?: number;
  images: string[];
  spec: unknown;
}

export interface NamespaceView {
  name: string;
  status: string;
  ageSeconds: number;
}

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

export interface WorkloadSummary {
  kind: string;
  name: string;
  namespace: string;
  ageSeconds: number;
  desired: number;
  ready: number;
  images: string[];
  health: PodHealth;
  info?: string;
}

export interface WorkloadDetailView extends WorkloadSummary {
  labels: Record<string, string>;
  selector: Record<string, string>;
  spec: unknown;
  pods: PodSummary[];
}

export interface ClusterRef {
  id: string;
  name: string;
  region: string;
  tier: Tier;
}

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
  pressure: string[];
  taints: number;
}

export interface NodeDetailView extends NodeView {
  conditions: { type: string; status: string; reason?: string; message?: string }[];
  capacity: Record<string, string>;
  allocatable: Record<string, string>;
  labels: Record<string, string>;
  pods: PodSummary[];
}

export interface ServiceView {
  name: string;
  namespace: string;
  type: string;
  clusterIP: string;
  externalIPs: string[];
  ports: string[];
  selector: Record<string, string>;
  ageSeconds: number;
}

export interface IngressView {
  name: string;
  namespace: string;
  className?: string;
  hosts: string[];
  rules: { host: string; path: string; service: string }[];
  tls: boolean;
  ageSeconds: number;
}

export interface NetworkResponse {
  services: ServiceView[];
  ingresses: IngressView[];
  errors: string[];
}

export interface PVCView {
  name: string; namespace: string; status: string; volume: string;
  capacity: string; storageClass: string; accessModes: string[]; ageSeconds: number;
}
export interface PVView {
  name: string; status: string; capacity: string; storageClass: string;
  claim: string; reclaimPolicy: string; ageSeconds: number;
}
export interface StorageClassView {
  name: string; provisioner: string; reclaimPolicy: string;
  volumeBindingMode: string; isDefault: boolean; ageSeconds: number;
}
export interface StorageResponse {
  pvcs: PVCView[]; pvs: PVView[]; storageClasses: StorageClassView[]; errors: string[];
}

export interface HPAView {
  name: string; namespace: string; reference: string;
  minReplicas: number; maxReplicas: number; currentReplicas: number; ageSeconds: number;
}
export interface QuotaView { name: string; namespace: string; hard: Record<string, string>; used: Record<string, string>; }
export interface LimitRangeView { name: string; namespace: string; limits: number; }
export interface PDBView {
  name: string; namespace: string; minAvailable?: string; maxUnavailable?: string;
  currentHealthy: number; desiredHealthy: number; disruptionsAllowed: number;
}
export interface PolicyResponse {
  hpas: HPAView[]; quotas: QuotaView[]; limitRanges: LimitRangeView[]; pdbs: PDBView[]; errors: string[];
}

export interface RoleView { kind: 'Role' | 'ClusterRole'; name: string; namespace?: string; rules: number; ageSeconds: number; }
export interface BindingView {
  kind: 'RoleBinding' | 'ClusterRoleBinding'; name: string; namespace?: string;
  roleRef: string; subjects: string[]; ageSeconds: number;
}
export interface RbacResponse {
  roles: RoleView[]; clusterRoles: RoleView[];
  roleBindings: BindingView[]; clusterRoleBindings: BindingView[]; errors: string[];
}

export interface HelmReleaseView {
  name: string; namespace: string; revision: number; status: string;
  chart: string; appVersion: string; updated?: string;
}

export interface CRDView {
  name: string; group: string; version: string; kind: string; plural: string; scope: string; ageSeconds: number;
}
export interface CRInstance { name: string; namespace?: string; ageSeconds: number; object: unknown; }

export interface MetricSeries { name: string; unit: string; points: { t: number; v: number }[]; }
export interface MetricsResponse {
  available: boolean;
  reason?: string;
  rangeSeconds: number;
  series: MetricSeries[];
}

export interface ConfigResponse {
  namespace: string;
  configMaps: ConfigMapView[];
  secrets: { name: string; namespace?: string; keys: string[] }[];
  workloads: WorkloadSpecView[];
  errors?: string[];
}
