import { getClients } from '../k8s/clusterClient';
import type { EnvironmentConfig, SessionCredentials } from '../types';

export interface RoleView {
  kind: 'Role' | 'ClusterRole';
  name: string;
  namespace?: string;
  rules: number;
  ageSeconds: number;
}

export interface BindingView {
  kind: 'RoleBinding' | 'ClusterRoleBinding';
  name: string;
  namespace?: string;
  roleRef: string;
  subjects: string[];
  ageSeconds: number;
}

export interface RbacResponse {
  roles: RoleView[];
  clusterRoles: RoleView[];
  roleBindings: BindingView[];
  clusterRoleBindings: BindingView[];
  errors: string[];
}

function age(ts?: unknown): number {
  if (!ts) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(ts as string).getTime()) / 1000));
}

function subjectStrings(
  subjects?: { kind?: string; name?: string; namespace?: string }[],
): string[] {
  return (subjects ?? []).map(
    (s) => `${s.kind}:${s.namespace ? `${s.namespace}/` : ''}${s.name}`,
  );
}

export async function listRbac(
  env: EnvironmentConfig,
  creds?: SessionCredentials,
): Promise<RbacResponse> {
  const { rbac } = await getClients(env, creds);
  const errors: string[] = [];

  const [rR, crR, rbR, crbR] = await Promise.allSettled([
    rbac.listRoleForAllNamespaces(),
    rbac.listClusterRole(),
    rbac.listRoleBindingForAllNamespaces(),
    rbac.listClusterRoleBinding(),
  ]);

  let roles: RoleView[] = [];
  if (rR.status === 'fulfilled') {
    roles = rR.value.body.items.map((r) => ({
      kind: 'Role' as const,
      name: r.metadata?.name ?? '',
      namespace: r.metadata?.namespace,
      rules: r.rules?.length ?? 0,
      ageSeconds: age(r.metadata?.creationTimestamp),
    }));
  } else errors.push(`Roles: ${(rR.reason as Error)?.message ?? 'failed'}`);

  let clusterRoles: RoleView[] = [];
  if (crR.status === 'fulfilled') {
    clusterRoles = crR.value.body.items.map((r) => ({
      kind: 'ClusterRole' as const,
      name: r.metadata?.name ?? '',
      rules: r.rules?.length ?? 0,
      ageSeconds: age(r.metadata?.creationTimestamp),
    }));
  } else errors.push(`ClusterRoles: ${(crR.reason as Error)?.message ?? 'failed'}`);

  let roleBindings: BindingView[] = [];
  if (rbR.status === 'fulfilled') {
    roleBindings = rbR.value.body.items.map((b) => ({
      kind: 'RoleBinding' as const,
      name: b.metadata?.name ?? '',
      namespace: b.metadata?.namespace,
      roleRef: `${b.roleRef.kind}/${b.roleRef.name}`,
      subjects: subjectStrings(b.subjects),
      ageSeconds: age(b.metadata?.creationTimestamp),
    }));
  } else errors.push(`RoleBindings: ${(rbR.reason as Error)?.message ?? 'failed'}`);

  let clusterRoleBindings: BindingView[] = [];
  if (crbR.status === 'fulfilled') {
    clusterRoleBindings = crbR.value.body.items.map((b) => ({
      kind: 'ClusterRoleBinding' as const,
      name: b.metadata?.name ?? '',
      roleRef: `${b.roleRef.kind}/${b.roleRef.name}`,
      subjects: subjectStrings(b.subjects),
      ageSeconds: age(b.metadata?.creationTimestamp),
    }));
  } else errors.push(`ClusterRoleBindings: ${(crbR.reason as Error)?.message ?? 'failed'}`);

  return { roles, clusterRoles, roleBindings, clusterRoleBindings, errors };
}
