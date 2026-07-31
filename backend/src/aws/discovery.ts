import { DescribeRegionsCommand, EC2Client } from '@aws-sdk/client-ec2';
import { EKSClient, paginateListClusters } from '@aws-sdk/client-eks';
import { config } from '../config';
import { logger } from '../logger';
import type { EnvironmentConfig, SessionCredentials, Tier } from '../types';
import { staticProvider } from './credentials';

// Fallback list used if EC2 DescribeRegions is not permitted.
const DEFAULT_REGIONS = [
  'us-east-1', 'us-east-2', 'us-west-1', 'us-west-2',
  'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-central-1', 'eu-north-1', 'eu-south-1',
  'ca-central-1', 'ap-south-1', 'ap-southeast-1', 'ap-southeast-2',
  'ap-northeast-1', 'ap-northeast-2', 'ap-northeast-3', 'sa-east-1',
];

/** Infer a display tier from the cluster name (badge/colour only). */
export function inferTier(name: string): Tier {
  const n = name.toLowerCase();
  if (/(^|[^a-z])(prod|prd)([^a-z]|$)/.test(n)) return 'prod';
  if (/(stag|staging|stg|uat|sit|test|tst|qa|preprod|pre-prod)/.test(n)) return 'staging';
  return 'dev';
}

function slug(region: string, cluster: string): string {
  return `${region}__${cluster}`;
}

/** Resolve which regions to scan. */
export async function resolveRegions(creds: SessionCredentials): Promise<string[]> {
  if (config.eksRegions.toLowerCase() !== 'all') {
    return config.eksRegions
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
  }
  try {
    const ec2 = new EC2Client({
      region: 'us-east-1',
      credentials: staticProvider(creds),
      maxAttempts: 2,
    });
    const out = await ec2.send(new DescribeRegionsCommand({ AllRegions: false }));
    const regions = (out.Regions ?? [])
      .map((r) => r.RegionName)
      .filter((r): r is string => !!r);
    return regions.length ? regions : DEFAULT_REGIONS;
  } catch (err) {
    logger.warn({ err }, 'DescribeRegions denied; using default region list');
    return DEFAULT_REGIONS;
  }
}

async function listClustersInRegion(
  creds: SessionCredentials,
  region: string,
): Promise<string[]> {
  const client = new EKSClient({
    region,
    credentials: staticProvider(creds),
    maxAttempts: 2,
  });
  const names: string[] = [];
  try {
    for await (const page of paginateListClusters({ client }, {})) {
      for (const name of page.clusters ?? []) names.push(name);
    }
  } catch (err) {
    // Region not opted-in / no EKS permission — skip quietly.
    logger.debug({ region, err }, 'ListClusters skipped for region');
  }
  return names;
}

/**
 * Discover all EKS clusters reachable with the given credentials, across the
 * resolved regions. Each cluster is turned into a selectable environment.
 */
export async function discoverEnvironments(
  creds: SessionCredentials,
  accountId: string,
  roleArnOverride?: string,
): Promise<EnvironmentConfig[]> {
  // Optional manual override (ENVIRONMENTS set) short-circuits discovery.
  if (config.manualEnvironments.length > 0) {
    return config.manualEnvironments;
  }

  const regions = await resolveRegions(creds);
  // Precedence: role ARN pasted at login > configured admin role > none (direct).
  const roleArn = roleArnOverride
    ? roleArnOverride
    : config.eksAdminRoleName && config.eksAssumeAdminRole
      ? `arn:aws:iam::${accountId}:role/${config.eksAdminRoleName}`
      : '';

  const perRegion = await Promise.all(
    regions.map(async (region) => {
      const clusters = await listClustersInRegion(creds, region);
      return clusters.map<EnvironmentConfig>((clusterName) => ({
        id: slug(region, clusterName),
        name: clusterName,
        tier: inferTier(clusterName),
        accountId,
        region,
        clusterName,
        roleArn,
        assumeRole: !!roleArn,
      }));
    }),
  );

  const all = perRegion.flat();
  all.sort((a, b) =>
    a.region === b.region
      ? a.name.localeCompare(b.name)
      : a.region.localeCompare(b.region),
  );
  logger.info({ count: all.length, regions: regions.length }, 'Discovered EKS clusters');
  return all;
}
