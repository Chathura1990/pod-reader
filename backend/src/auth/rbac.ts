import type { AuthenticatedUser, Role, Tier } from '../types';

/**
 * Role capabilities. Read-only throughout — Pod Reader never mutates clusters.
 * Prod visibility is reserved for devops by default.
 */
const ROLE_TIERS: Record<Role, Tier[]> = {
  qa: ['dev', 'staging'],
  dev: ['dev', 'staging'],
  devops: ['dev', 'staging', 'prod'],
};

export type Action =
  | 'view_environment'
  | 'view_pod'
  | 'read_config'
  | 'download_logs'
  | 'reveal_secret'
  | 'admin';

const ROLE_ACTIONS: Record<Role, Action[]> = {
  qa: ['view_environment', 'view_pod', 'read_config', 'download_logs'],
  dev: ['view_environment', 'view_pod', 'read_config', 'download_logs'],
  devops: [
    'view_environment',
    'view_pod',
    'read_config',
    'download_logs',
    'reveal_secret',
    'admin',
  ],
};

export function allowedTiers(role: Role): Tier[] {
  return ROLE_TIERS[role] ?? [];
}

export function canAccessTier(user: AuthenticatedUser, tier: Tier): boolean {
  return allowedTiers(user.role).includes(tier);
}

export function can(user: AuthenticatedUser, action: Action): boolean {
  return (ROLE_ACTIONS[user.role] ?? []).includes(action);
}

/** Map IdP groups to an app role using the configured mappings. */
export function resolveRole(
  groups: string[],
  mappings: Record<string, Role>,
): Role | undefined {
  // Prefer the most privileged matching role.
  const order: Role[] = ['devops', 'dev', 'qa'];
  const matched = new Set<Role>();
  for (const g of groups) {
    const r = mappings[g];
    if (r) matched.add(r);
  }
  return order.find((r) => matched.has(r));
}
