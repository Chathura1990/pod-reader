import { getClients } from '../k8s/clusterClient';
import type { EnvironmentConfig, SessionCredentials } from '../types';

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

function age(ts?: unknown): number {
  if (!ts) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(ts as string).getTime()) / 1000));
}

function allNs(namespace?: string): boolean {
  return !namespace || namespace === 'all' || namespace === '*';
}

export async function listNetwork(
  env: EnvironmentConfig,
  namespace: string | undefined,
  creds?: SessionCredentials,
): Promise<NetworkResponse> {
  const { core, networking } = await getClients(env, creds);
  const all = allNs(namespace);
  const errors: string[] = [];

  const [svcR, ingR] = await Promise.allSettled([
    all ? core.listServiceForAllNamespaces() : core.listNamespacedService(namespace!),
    all ? networking.listIngressForAllNamespaces() : networking.listNamespacedIngress(namespace!),
  ]);

  let services: ServiceView[] = [];
  if (svcR.status === 'fulfilled') {
    services = svcR.value.body.items.map((s) => ({
      name: s.metadata?.name ?? '',
      namespace: s.metadata?.namespace ?? namespace ?? '',
      type: s.spec?.type ?? 'ClusterIP',
      clusterIP: s.spec?.clusterIP ?? '',
      externalIPs: [
        ...(s.spec?.externalIPs ?? []),
        ...((s.status?.loadBalancer?.ingress ?? [])
          .map((i) => i.ip || i.hostname || '')
          .filter(Boolean) as string[]),
      ],
      ports: (s.spec?.ports ?? []).map(
        (p) => `${p.port}${p.nodePort ? `:${p.nodePort}` : ''}/${p.protocol ?? 'TCP'}`,
      ),
      selector: s.spec?.selector ?? {},
      ageSeconds: age(s.metadata?.creationTimestamp),
    }));
  } else {
    errors.push(`Services: ${(svcR.reason as Error)?.message ?? 'failed'}`);
  }

  let ingresses: IngressView[] = [];
  if (ingR.status === 'fulfilled') {
    ingresses = ingR.value.body.items.map((ing) => {
      const rules: IngressView['rules'] = [];
      for (const r of ing.spec?.rules ?? []) {
        const host = r.host ?? '*';
        for (const p of r.http?.paths ?? []) {
          rules.push({
            host,
            path: p.path ?? '/',
            service: p.backend?.service?.name ?? '',
          });
        }
      }
      return {
        name: ing.metadata?.name ?? '',
        namespace: ing.metadata?.namespace ?? namespace ?? '',
        className: ing.spec?.ingressClassName,
        hosts: Array.from(new Set(rules.map((r) => r.host))),
        rules,
        tls: (ing.spec?.tls?.length ?? 0) > 0,
        ageSeconds: age(ing.metadata?.creationTimestamp),
      };
    });
  } else {
    errors.push(`Ingresses: ${(ingR.reason as Error)?.message ?? 'failed'}`);
  }

  return { services, ingresses, errors };
}
