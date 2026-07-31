import dotenv from 'dotenv';
import { z } from 'zod';
import type { EnvironmentConfig, Role } from './types';

dotenv.config();

const tierSchema = z.enum(['dev', 'staging', 'prod']);

const environmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  tier: tierSchema,
  accountId: z.string(),
  region: z.string(),
  clusterName: z.string(),
  roleArn: z.string().optional().default(''),
  assumeRole: z.boolean().optional().default(true),
});

function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(`Failed to parse JSON env value: ${raw.slice(0, 60)}...`);
  }
}

const rawEnvironments = parseJson<unknown[]>(process.env.ENVIRONMENTS, []);
const environments: EnvironmentConfig[] = rawEnvironments.map((e) =>
  environmentSchema.parse(e),
);

const roleMappings = parseJson<Record<string, Role>>(process.env.ROLE_MAPPINGS, {});

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',

  sessionSecret: process.env.SESSION_SECRET || 'insecure-dev-secret',
  sessionTtlMinutes: Number(process.env.SESSION_TTL_MINUTES || 60),

  authMode: (process.env.AUTH_MODE || 'creds') as 'dev' | 'oidc' | 'creds',
  devUserRole: (process.env.DEV_USER_ROLE || 'devops') as Role,
  devUserEmail: process.env.DEV_USER_EMAIL || 'dev@example.com',

  // In creds mode the pasted AWS identity is the real authz boundary; the
  // app-level role is configurable and defaults to the fullest read view.
  credsUserRole: (process.env.CREDS_USER_ROLE || 'devops') as Role,

  oidc: {
    issuerUrl: process.env.OIDC_ISSUER_URL || '',
    clientId: process.env.OIDC_CLIENT_ID || '',
    clientSecret: process.env.OIDC_CLIENT_SECRET || '',
    redirectUri: process.env.OIDC_REDIRECT_URI || 'http://localhost:4000/api/auth/callback',
  },
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',

  roleMappings,

  // ── EKS discovery ──────────────────────────────────────────────
  // Environments are NOT hardcoded. They are discovered from the pasted
  // credentials by listing clusters across regions. `manualEnvironments`
  // is an optional override (leave ENVIRONMENTS unset for pure discovery).
  manualEnvironments: environments,

  // Regions to scan. "all" => enumerate the account's enabled regions via
  // EC2 DescribeRegions. Or a comma-separated list, e.g. "eu-west-1,eu-west-2".
  eksRegions: (process.env.EKS_REGIONS || 'all').trim(),

  // Role assumed for cluster access, mirroring your
  // `update-kubeconfig --role-arn ...:role/<name>`. Empty => use pasted creds
  // directly against the cluster.
  eksAdminRoleName: process.env.EKS_ADMIN_ROLE_NAME ?? 'PlatformEKSAdminRole',
  eksAssumeAdminRole: (process.env.EKS_ASSUME_ADMIN_ROLE ?? 'true') === 'true',

  statusCacheTtlSeconds: Number(process.env.STATUS_CACHE_TTL_SECONDS || 15),

  // ── Metrics (optional) ─────────────────────────────────────────
  // Prometheus base URL used for metrics charts. Empty => metrics disabled
  // and the UI shows a "metrics not configured" note. Optional bearer token.
  prometheusUrl: (process.env.PROMETHEUS_URL || '').replace(/\/$/, ''),
  prometheusBearer: process.env.PROMETHEUS_BEARER || '',
};
