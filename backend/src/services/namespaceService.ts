import { getClients } from '../k8s/clusterClient';
import type { EnvironmentConfig, SessionCredentials } from '../types';

export interface NamespaceView {
  name: string;
  status: string;
  ageSeconds: number;
}

export async function listNamespaces(
  env: EnvironmentConfig,
  creds?: SessionCredentials,
): Promise<NamespaceView[]> {
  const { core } = await getClients(env, creds);
  const res = await core.listNamespace();
  return res.body.items
    .map((ns) => {
      const created = ns.metadata?.creationTimestamp;
      return {
        name: ns.metadata?.name ?? '',
        status: ns.status?.phase ?? 'Unknown',
        ageSeconds: created
          ? Math.max(0, Math.floor((Date.now() - new Date(created).getTime()) / 1000))
          : 0,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
