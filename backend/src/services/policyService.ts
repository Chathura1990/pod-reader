import { getClients } from '../k8s/clusterClient';
import type { EnvironmentConfig, SessionCredentials } from '../types';

export interface HPAView {
  name: string;
  namespace: string;
  reference: string;
  minReplicas: number;
  maxReplicas: number;
  currentReplicas: number;
  ageSeconds: number;
}

export interface QuotaView {
  name: string;
  namespace: string;
  hard: Record<string, string>;
  used: Record<string, string>;
}

export interface LimitRangeView {
  name: string;
  namespace: string;
  limits: number;
}

export interface PDBView {
  name: string;
  namespace: string;
  minAvailable?: string;
  maxUnavailable?: string;
  currentHealthy: number;
  desiredHealthy: number;
  disruptionsAllowed: number;
}

export interface PolicyResponse {
  hpas: HPAView[];
  quotas: QuotaView[];
  limitRanges: LimitRangeView[];
  pdbs: PDBView[];
  errors: string[];
}

function allNs(ns?: string): boolean {
  return !ns || ns === 'all' || ns === '*';
}

export async function listPolicies(
  env: EnvironmentConfig,
  namespace: string | undefined,
  creds?: SessionCredentials,
): Promise<PolicyResponse> {
  const { core, autoscaling, policy } = await getClients(env, creds);
  const all = allNs(namespace);
  const errors: string[] = [];

  const [hpaR, quotaR, lrR, pdbR] = await Promise.allSettled([
    all
      ? autoscaling.listHorizontalPodAutoscalerForAllNamespaces()
      : autoscaling.listNamespacedHorizontalPodAutoscaler(namespace!),
    all ? core.listResourceQuotaForAllNamespaces() : core.listNamespacedResourceQuota(namespace!),
    all ? core.listLimitRangeForAllNamespaces() : core.listNamespacedLimitRange(namespace!),
    all
      ? policy.listPodDisruptionBudgetForAllNamespaces()
      : policy.listNamespacedPodDisruptionBudget(namespace!),
  ]);

  let hpas: HPAView[] = [];
  if (hpaR.status === 'fulfilled') {
    hpas = hpaR.value.body.items.map((h) => ({
      name: h.metadata?.name ?? '',
      namespace: h.metadata?.namespace ?? namespace ?? '',
      reference: `${h.spec?.scaleTargetRef.kind}/${h.spec?.scaleTargetRef.name}`,
      minReplicas: h.spec?.minReplicas ?? 1,
      maxReplicas: h.spec?.maxReplicas ?? 0,
      currentReplicas: h.status?.currentReplicas ?? 0,
      ageSeconds: 0,
    }));
  } else errors.push(`HPAs: ${(hpaR.reason as Error)?.message ?? 'failed'}`);

  let quotas: QuotaView[] = [];
  if (quotaR.status === 'fulfilled') {
    quotas = quotaR.value.body.items.map((q) => ({
      name: q.metadata?.name ?? '',
      namespace: q.metadata?.namespace ?? namespace ?? '',
      hard: (q.status?.hard ?? q.spec?.hard ?? {}) as Record<string, string>,
      used: (q.status?.used ?? {}) as Record<string, string>,
    }));
  } else errors.push(`ResourceQuotas: ${(quotaR.reason as Error)?.message ?? 'failed'}`);

  let limitRanges: LimitRangeView[] = [];
  if (lrR.status === 'fulfilled') {
    limitRanges = lrR.value.body.items.map((l) => ({
      name: l.metadata?.name ?? '',
      namespace: l.metadata?.namespace ?? namespace ?? '',
      limits: l.spec?.limits?.length ?? 0,
    }));
  } else errors.push(`LimitRanges: ${(lrR.reason as Error)?.message ?? 'failed'}`);

  let pdbs: PDBView[] = [];
  if (pdbR.status === 'fulfilled') {
    pdbs = pdbR.value.body.items.map((p) => ({
      name: p.metadata?.name ?? '',
      namespace: p.metadata?.namespace ?? namespace ?? '',
      minAvailable: p.spec?.minAvailable != null ? String(p.spec.minAvailable) : undefined,
      maxUnavailable: p.spec?.maxUnavailable != null ? String(p.spec.maxUnavailable) : undefined,
      currentHealthy: p.status?.currentHealthy ?? 0,
      desiredHealthy: p.status?.desiredHealthy ?? 0,
      disruptionsAllowed: p.status?.disruptionsAllowed ?? 0,
    }));
  } else errors.push(`PodDisruptionBudgets: ${(pdbR.reason as Error)?.message ?? 'failed'}`);

  return { hpas, quotas, limitRanges, pdbs, errors };
}
