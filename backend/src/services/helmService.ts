import { gunzipSync } from 'zlib';
import { getClients } from '../k8s/clusterClient';
import { logger } from '../logger';
import type { EnvironmentConfig, SessionCredentials } from '../types';

export interface HelmReleaseView {
  name: string;
  namespace: string;
  revision: number;
  status: string;
  chart: string;
  appVersion: string;
  updated?: string;
}

function allNs(ns?: string): boolean {
  return !ns || ns === 'all' || ns === '*';
}

/**
 * Decode a Helm 3 release payload stored in a Secret's `release` key.
 * Layers: k8s base64 → helm base64 → gzip → JSON.
 */
function decodeRelease(value: string): Record<string, unknown> | null {
  try {
    const helmLayer = Buffer.from(value, 'base64').toString('utf8'); // base64(gzip(json))
    const gz = Buffer.from(helmLayer, 'base64');
    let jsonBuf: Buffer;
    try {
      jsonBuf = gunzipSync(gz);
    } catch {
      jsonBuf = gz; // not gzipped (older Helm)
    }
    return JSON.parse(jsonBuf.toString('utf8'));
  } catch (err) {
    logger.debug({ err }, 'Failed to decode helm release');
    return null;
  }
}

export async function listHelmReleases(
  env: EnvironmentConfig,
  namespace: string | undefined,
  creds?: SessionCredentials,
): Promise<HelmReleaseView[]> {
  const { core } = await getClients(env, creds);
  const res = allNs(namespace)
    ? await core.listSecretForAllNamespaces(undefined, undefined, 'type=helm.sh/release.v1')
    : await core.listNamespacedSecret(
        namespace!,
        undefined,
        undefined,
        undefined,
        'type=helm.sh/release.v1',
      );

  const releases: HelmReleaseView[] = [];
  for (const s of res.body.items) {
    const value = (s.data ?? {})['release'];
    if (!value) continue;
    const rel = decodeRelease(value);
    if (!rel) continue;
    const info = (rel['info'] ?? {}) as Record<string, unknown>;
    const chart = (rel['chart'] ?? {}) as Record<string, unknown>;
    const meta = (chart['metadata'] ?? {}) as Record<string, unknown>;
    releases.push({
      name: String(rel['name'] ?? s.metadata?.labels?.['name'] ?? ''),
      namespace: String(rel['namespace'] ?? s.metadata?.namespace ?? ''),
      revision: Number(rel['version'] ?? s.metadata?.labels?.['version'] ?? 0),
      status: String(info['status'] ?? s.metadata?.labels?.['status'] ?? 'unknown'),
      chart: `${meta['name'] ?? ''}-${meta['version'] ?? ''}`,
      appVersion: String(meta['appVersion'] ?? ''),
      updated: info['last_deployed'] ? String(info['last_deployed']) : undefined,
    });
  }

  // Keep only the latest revision per release.
  const latest = new Map<string, HelmReleaseView>();
  for (const r of releases) {
    const key = `${r.namespace}/${r.name}`;
    const cur = latest.get(key);
    if (!cur || r.revision > cur.revision) latest.set(key, r);
  }
  return Array.from(latest.values()).sort((a, b) => a.name.localeCompare(b.name));
}
