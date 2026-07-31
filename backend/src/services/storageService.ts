import { getClients } from '../k8s/clusterClient';
import type { EnvironmentConfig, SessionCredentials } from '../types';

export interface PVCView {
  name: string;
  namespace: string;
  status: string;
  volume: string;
  capacity: string;
  storageClass: string;
  accessModes: string[];
  ageSeconds: number;
}

export interface PVView {
  name: string;
  status: string;
  capacity: string;
  storageClass: string;
  claim: string;
  reclaimPolicy: string;
  ageSeconds: number;
}

export interface StorageClassView {
  name: string;
  provisioner: string;
  reclaimPolicy: string;
  volumeBindingMode: string;
  isDefault: boolean;
  ageSeconds: number;
}

export interface StorageResponse {
  pvcs: PVCView[];
  pvs: PVView[];
  storageClasses: StorageClassView[];
  errors: string[];
}

function age(ts?: unknown): number {
  if (!ts) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(ts as string).getTime()) / 1000));
}

function allNs(ns?: string): boolean {
  return !ns || ns === 'all' || ns === '*';
}

export async function listStorage(
  env: EnvironmentConfig,
  namespace: string | undefined,
  creds?: SessionCredentials,
): Promise<StorageResponse> {
  const { core, storage } = await getClients(env, creds);
  const all = allNs(namespace);
  const errors: string[] = [];

  const [pvcR, pvR, scR] = await Promise.allSettled([
    all
      ? core.listPersistentVolumeClaimForAllNamespaces()
      : core.listNamespacedPersistentVolumeClaim(namespace!),
    core.listPersistentVolume(),
    storage.listStorageClass(),
  ]);

  let pvcs: PVCView[] = [];
  if (pvcR.status === 'fulfilled') {
    pvcs = pvcR.value.body.items.map((p) => ({
      name: p.metadata?.name ?? '',
      namespace: p.metadata?.namespace ?? namespace ?? '',
      status: p.status?.phase ?? 'Unknown',
      volume: p.spec?.volumeName ?? '',
      capacity: p.status?.capacity?.['storage'] ?? p.spec?.resources?.requests?.['storage'] ?? '—',
      storageClass: p.spec?.storageClassName ?? '—',
      accessModes: p.spec?.accessModes ?? [],
      ageSeconds: age(p.metadata?.creationTimestamp),
    }));
  } else errors.push(`PVCs: ${(pvcR.reason as Error)?.message ?? 'failed'}`);

  let pvs: PVView[] = [];
  if (pvR.status === 'fulfilled') {
    pvs = pvR.value.body.items.map((v) => ({
      name: v.metadata?.name ?? '',
      status: v.status?.phase ?? 'Unknown',
      capacity: v.spec?.capacity?.['storage'] ?? '—',
      storageClass: v.spec?.storageClassName ?? '—',
      claim: v.spec?.claimRef ? `${v.spec.claimRef.namespace}/${v.spec.claimRef.name}` : '—',
      reclaimPolicy: v.spec?.persistentVolumeReclaimPolicy ?? '—',
      ageSeconds: age(v.metadata?.creationTimestamp),
    }));
  } else errors.push(`PVs: ${(pvR.reason as Error)?.message ?? 'failed'}`);

  let storageClasses: StorageClassView[] = [];
  if (scR.status === 'fulfilled') {
    storageClasses = scR.value.body.items.map((s) => ({
      name: s.metadata?.name ?? '',
      provisioner: s.provisioner ?? '',
      reclaimPolicy: s.reclaimPolicy ?? '—',
      volumeBindingMode: s.volumeBindingMode ?? '—',
      isDefault:
        s.metadata?.annotations?.['storageclass.kubernetes.io/is-default-class'] === 'true',
      ageSeconds: age(s.metadata?.creationTimestamp),
    }));
  } else errors.push(`StorageClasses: ${(scR.reason as Error)?.message ?? 'failed'}`);

  return { pvcs, pvs, storageClasses, errors };
}
