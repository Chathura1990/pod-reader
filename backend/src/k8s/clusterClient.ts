import { DescribeClusterCommand, EKSClient } from '@aws-sdk/client-eks';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';
import {
  ApiextensionsV1Api,
  AppsV1Api,
  AutoscalingV2Api,
  BatchV1Api,
  CoreV1Api,
  CustomObjectsApi,
  KubeConfig,
  NetworkingV1Api,
  PolicyV1Api,
  RbacAuthorizationV1Api,
  StorageV1Api,
} from '@kubernetes/client-node';
import type { AwsCredentialIdentityProvider } from '@smithy/types';
import { credentialsForEnv, staticProvider } from '../aws/credentials';
import { getEksBearerToken } from '../aws/eksToken';
import { logger } from '../logger';
import type { EnvironmentConfig, SessionCredentials } from '../types';

/**
 * Per-cluster access strategy. We prefer assuming the admin role, but if the
 * caller is not allowed to assume it (common when the SSO role already has a
 * direct EKS access entry), we fall back to the pasted credentials and
 * remember that decision so we don't retry the failing assume-role each time.
 */
const accessModeCache = new Map<string, 'direct'>();

/**
 * Access-mode cache key. Includes the role ARN and a credential fingerprint so
 * that changing the ARN (or re-logging with different creds) re-evaluates the
 * assume-role path instead of reusing a stale "direct" decision from a prior,
 * possibly wrong, ARN. Keying only by cluster id caused a bug where a bad ARN
 * pinned the cluster to "direct" until the server restarted.
 */
function modeKey(env: EnvironmentConfig, base?: SessionCredentials): string {
  const cred = base?.accessKeyId ? base.accessKeyId.slice(-6) : 'default';
  return `${env.id}|${env.roleArn ?? ''}|${cred}`;
}

function directProvider(base?: SessionCredentials): AwsCredentialIdentityProvider {
  return base ? staticProvider(base) : fromNodeProviderChain();
}

function providerFor(
  env: EnvironmentConfig,
  base: SessionCredentials | undefined,
  forceDirect: boolean,
): AwsCredentialIdentityProvider {
  if (forceDirect) return directProvider(base);
  return credentialsForEnv(env, base) ?? fromNodeProviderChain();
}

/** True if the failure is an "is not authorized ... sts:AssumeRole" denial. */
function isAssumeRoleDenied(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /AssumeRole/i.test(msg) && /not authorized|AccessDenied|denied/i.test(msg);
}

interface ClusterEndpoint {
  server: string;
  caData: string; // base64
}

// describe-cluster output rarely changes; cache it per env for 10 minutes.
const endpointCache = new Map<string, { value: ClusterEndpoint; expires: number }>();
const ENDPOINT_TTL_MS = 10 * 60 * 1000;

async function fetchClusterEndpoint(
  env: EnvironmentConfig,
  base: SessionCredentials | undefined,
  forceDirect: boolean,
): Promise<ClusterEndpoint> {
  const cached = endpointCache.get(env.id);
  if (cached && cached.expires > Date.now()) return cached.value;

  const eks = new EKSClient({
    region: env.region,
    credentials: providerFor(env, base, forceDirect),
  });
  const out = await eks.send(new DescribeClusterCommand({ name: env.clusterName }));
  const cluster = out.cluster;
  if (!cluster?.endpoint || !cluster.certificateAuthority?.data) {
    throw new Error(`EKS cluster ${env.clusterName} missing endpoint or CA data`);
  }
  const value: ClusterEndpoint = {
    server: cluster.endpoint,
    caData: cluster.certificateAuthority.data,
  };
  endpointCache.set(env.id, { value, expires: Date.now() + ENDPOINT_TTL_MS });
  return value;
}

export interface EnvClients {
  core: CoreV1Api;
  apps: AppsV1Api;
  batch: BatchV1Api;
  networking: NetworkingV1Api;
  storage: StorageV1Api;
  autoscaling: AutoscalingV2Api;
  policy: PolicyV1Api;
  rbac: RbacAuthorizationV1Api;
  apiext: ApiextensionsV1Api;
  custom: CustomObjectsApi;
  kc: KubeConfig;
}

async function build(
  env: EnvironmentConfig,
  base: SessionCredentials | undefined,
  forceDirect: boolean,
): Promise<EnvClients> {
  const endpoint = await fetchClusterEndpoint(env, base, forceDirect);
  const creds = providerFor(env, base, forceDirect);
  const token = await getEksBearerToken(creds, env.region, env.clusterName);

  const kc = new KubeConfig();
  kc.loadFromOptions({
    clusters: [
      {
        name: env.clusterName,
        server: endpoint.server,
        caData: endpoint.caData,
        skipTLSVerify: false,
      },
    ],
    users: [{ name: 'pod-reader', token }],
    contexts: [{ name: env.id, cluster: env.clusterName, user: 'pod-reader' }],
    currentContext: env.id,
  });

  return {
    core: kc.makeApiClient(CoreV1Api),
    apps: kc.makeApiClient(AppsV1Api),
    batch: kc.makeApiClient(BatchV1Api),
    networking: kc.makeApiClient(NetworkingV1Api),
    storage: kc.makeApiClient(StorageV1Api),
    autoscaling: kc.makeApiClient(AutoscalingV2Api),
    policy: kc.makeApiClient(PolicyV1Api),
    rbac: kc.makeApiClient(RbacAuthorizationV1Api),
    apiext: kc.makeApiClient(ApiextensionsV1Api),
    custom: kc.makeApiClient(CustomObjectsApi),
    kc,
  };
}

/**
 * Build Kubernetes API clients for an environment, minting a fresh short-lived
 * EKS bearer token each call. Automatically falls back from assume-role to the
 * pasted credentials if the role cannot be assumed.
 */
export async function getClients(
  env: EnvironmentConfig,
  base?: SessionCredentials,
): Promise<EnvClients> {
  const wantsAssume = env.assumeRole !== false && !!env.roleArn;
  const key = modeKey(env, base);
  const forceDirect = !wantsAssume || accessModeCache.get(key) === 'direct';

  try {
    return await build(env, base, forceDirect);
  } catch (err) {
    if (!forceDirect && isAssumeRoleDenied(err)) {
      logger.warn(
        { env: env.id, roleArn: env.roleArn },
        'AssumeRole denied — falling back to direct credentials for this cluster',
      );
      endpointCache.delete(env.id);
      // Only remember "direct" if it actually succeeds — otherwise a later
      // attempt (e.g. after fixing the ARN) can still try assume-role.
      const clients = await build(env, base, true);
      accessModeCache.set(key, 'direct');
      return clients;
    }
    throw err;
  }
}
