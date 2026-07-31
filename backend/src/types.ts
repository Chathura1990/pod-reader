export type Role = 'qa' | 'dev' | 'devops';
export type Tier = 'dev' | 'staging' | 'prod';

export interface EnvironmentConfig {
  id: string;
  name: string;
  tier: Tier;
  accountId: string;
  region: string;
  clusterName: string;
  roleArn: string;
  /** If false, use the session's pasted credentials directly (no assume-role). Default true. */
  assumeRole?: boolean;
}

export interface AuthenticatedUser {
  email: string;
  name?: string;
  role: Role;
  groups: string[];
}

/** Short-term AWS credentials pasted from the AWS access portal. */
export interface SessionCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

/** Server-side session data — held in memory only, never persisted. */
export interface SessionData {
  user: AuthenticatedUser;
  creds?: SessionCredentials;
  accountId?: string;
  callerArn?: string;
  /** EKS clusters discovered for this session's credentials. */
  environments: EnvironmentConfig[];
  createdAt: number;
  expiresAt: number;
}

/** Domain models returned to the SPA (never raw k8s objects). */

export type PodHealth = 'healthy' | 'warning' | 'critical' | 'unknown';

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

export interface PodSummary {
  name: string;
  namespace: string;
  component?: string;
  phase: string;
  status: string; // human status e.g. Running, CrashLoopBackOff
  health: PodHealth;
  ready: string; // "1/1"
  restarts: number;
  ageSeconds: number;
  node?: string;
  primaryImage?: string;
  unstable: boolean;
}

export interface PodDetail extends PodSummary {
  containers: ContainerInfo[];
  ownerKind?: string;
  ownerName?: string;
  conditions: { type: string; status: string; reason?: string; message?: string }[];
  events: { type: string; reason: string; message: string; count: number; lastSeen?: string }[];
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
  spec: unknown; // sanitized spec
}
