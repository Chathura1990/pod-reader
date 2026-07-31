import { getClients } from '../k8s/clusterClient';
import type { EnvironmentConfig, SessionCredentials } from '../types';

export interface CRDView {
  name: string;
  group: string;
  version: string;
  kind: string;
  plural: string;
  scope: string; // Namespaced | Cluster
  ageSeconds: number;
}

export interface CRInstance {
  name: string;
  namespace?: string;
  ageSeconds: number;
  object: unknown;
}

function age(ts?: unknown): number {
  if (!ts) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(ts as string).getTime()) / 1000));
}

export async function listCRDs(
  env: EnvironmentConfig,
  creds?: SessionCredentials,
): Promise<CRDView[]> {
  const { apiext } = await getClients(env, creds);
  const res = await apiext.listCustomResourceDefinition();
  return res.body.items
    .map((c) => {
      const served = c.spec.versions.find((v) => v.served) ?? c.spec.versions[0];
      return {
        name: c.metadata?.name ?? '',
        group: c.spec.group,
        version: served?.name ?? '',
        kind: c.spec.names.kind,
        plural: c.spec.names.plural,
        scope: c.spec.scope,
        ageSeconds: age(c.metadata?.creationTimestamp),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listCustomResources(
  env: EnvironmentConfig,
  group: string,
  version: string,
  plural: string,
  namespaced: boolean,
  namespace: string | undefined,
  creds?: SessionCredentials,
): Promise<CRInstance[]> {
  const { custom } = await getClients(env, creds);
  const res =
    namespaced && namespace
      ? await custom.listNamespacedCustomObject(group, version, namespace, plural)
      : await custom.listClusterCustomObject(group, version, plural);
  const body = res.body as { items?: unknown[] };
  const items = Array.isArray(body.items) ? body.items : [];
  return items.map((raw) => {
    const o = raw as { metadata?: { name?: string; namespace?: string; creationTimestamp?: unknown } };
    return {
      name: o.metadata?.name ?? '',
      namespace: o.metadata?.namespace,
      ageSeconds: age(o.metadata?.creationTimestamp),
      object: raw,
    };
  });
}
