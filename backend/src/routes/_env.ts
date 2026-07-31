import type { Request, Response } from 'express';
import { audit } from '../audit';
import { canAccessTier } from '../auth/rbac';
import type { AuthenticatedUser, EnvironmentConfig, SessionCredentials } from '../types';

/**
 * Resolve the environment for :envId from the caller's session and enforce
 * tier access. Sends the appropriate error response and returns null on
 * failure, so route handlers can `if (!env) return;`.
 */
export function resolveEnv(req: Request, res: Response): EnvironmentConfig | null {
  const user = req.user as AuthenticatedUser;
  const env = (req.session?.environments ?? []).find((e) => e.id === req.params.envId);
  if (!env) {
    res.status(404).json({ error: 'Unknown or undiscovered cluster' });
    return null;
  }
  if (!canAccessTier(user, env.tier)) {
    audit(user, 'view_environment', 'deny', { environment: env.id, sourceIp: req.ip });
    res.status(403).json({ error: `Your role cannot access ${env.tier} environments` });
    return null;
  }
  return env;
}

/** Session AWS credentials for the current request, if any. */
export function credsOf(req: Request): SessionCredentials | undefined {
  return req.session?.creds;
}
