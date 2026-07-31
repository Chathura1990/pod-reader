import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../audit';
import {
  parseCredentialsBlock,
  validateCredentials,
} from '../aws/credentials';
import { discoverEnvironments } from '../aws/discovery';
import { listAssumableRoles, listIamRoles } from '../aws/iam';
import { extractGroups, getOidcClient, newAuthState } from '../auth/oidc';
import { resolveRole } from '../auth/rbac';
import { createSession, destroySession, getSession } from '../auth/session';
import { config } from '../config';
import { logger } from '../logger';
import type { AuthenticatedUser, EnvironmentConfig, SessionData } from '../types';

export const authRouter = Router();

// Transient store for OIDC login state (use Redis/signed cookie in prod).
const pending = new Map<string, { nonce: string; codeVerifier: string }>();

/** Shape returned to the client for a session. */
function formatSession(s: SessionData) {
  return {
    user: s.user,
    accountId: s.accountId,
    callerArn: s.callerArn,
    clusterCount: s.environments.length,
    expiresAt: new Date(s.expiresAt).toISOString(),
    authMode: config.authMode,
  };
}

function sessionInfo(req: import('express').Request) {
  const s = getSession(req);
  return s ? formatSession(s) : null;
}

authRouter.get('/me', (req, res) => {
  const info = sessionInfo(req);
  if (!info) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  res.json(info);
});

authRouter.post('/logout', (req, res) => {
  const s = getSession(req);
  audit(s?.user, 'logout', 'allow');
  destroySession(req, res);
  res.json({ ok: true });
});

// List IAM roles for the pasted credentials (to populate the login dropdown).
// verify=true (default) probes sts:AssumeRole and returns only roles the
// credentials can actually assume. verify=false returns all roles (faster).
authRouter.post('/list-roles', async (req, res) => {
  const parsed = z
    .object({ credentials: z.string().min(1), verify: z.boolean().optional() })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Paste your credentials first.' });
    return;
  }
  const creds = parseCredentialsBlock(parsed.data.credentials);
  if (!creds) {
    res.status(400).json({ error: 'Missing aws_access_key_id or aws_secret_access_key.' });
    return;
  }
  const verify = parsed.data.verify !== false;
  try {
    if (verify) {
      const { roles, checked, total } = await listAssumableRoles(creds);
      let note: string | undefined;
      if (roles.length === 0) {
        note =
          'None of your roles could be assumed with these credentials. You may not need a role — leave it blank to use your identity directly, or enter an ARN manually.';
      } else {
        note = `Showing ${roles.length} role(s) your credentials can assume (checked ${checked} of ${total}).`;
      }
      res.json({ roles, note });
      return;
    }
    const roles = await listIamRoles(creds);
    res.json({ roles });
  } catch (err) {
    // iam:ListRoles often denied for read-only identities — degrade gracefully.
    logger.info({ err }, 'ListRoles unavailable');
    res.json({
      roles: [],
      error:
        'Could not list IAM roles with these credentials (iam:ListRoles denied). Enter the role ARN manually.',
    });
  }
});

// ── Credential-paste connect (AUTH_MODE=creds) ──────────────────────
const connectSchema = z.object({
  credentials: z.string().min(1),
  roleArn: z.string().trim().optional(),
});

authRouter.post('/connect', async (req, res) => {
  if (config.authMode !== 'creds') {
    res.status(400).json({ error: 'Credential connect is disabled on this server' });
    return;
  }
  const parsed = connectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Paste the [profile] block from your AWS access portal.' });
    return;
  }
  const creds = parseCredentialsBlock(parsed.data.credentials);
  if (!creds) {
    res
      .status(400)
      .json({ error: 'Missing aws_access_key_id or aws_secret_access_key.' });
    return;
  }

  // Accept a bare ARN, a quoted ARN, or a full update-kubeconfig command.
  const roleRaw = parsed.data.roleArn?.trim();
  const roleArn = roleRaw?.match(/arn:aws[\w-]*:iam::\d+:role\/[^\s"']+/)?.[0];
  if (roleRaw && !roleArn) {
    res.status(400).json({
      error: 'Could not find an IAM role ARN. Expected arn:aws:iam::<account>:role/<name>.',
    });
    return;
  }

  // Validate against AWS before granting a session (STS is global; region
  // only selects the endpoint).
  const region = config.manualEnvironments[0]?.region || 'us-east-1';
  // Step 1: validate the credentials with STS. Use 400 (not 401) on failure so
  // the real reason reaches the UI instead of being shown as "Not authenticated".
  let identity;
  try {
    identity = await validateCredentials(creds, region);
  } catch (err) {
    logger.warn({ err }, 'Credential validation failed');
    audit(undefined, 'connect', 'deny', { sourceIp: req.ip });
    const detail = (err as Error)?.message ?? '';
    res.status(400).json({
      error: 'AWS rejected these credentials. Check they are current and not expired.',
      detail,
    });
    return;
  }

  const user: AuthenticatedUser = {
    email: identity.arn || 'aws-session',
    name: identity.arn.split('/').pop(),
    role: config.credsUserRole,
    groups: ['aws-session'],
  };

  // Step 2: discover clusters. A discovery hiccup must NOT block login — the
  // session is granted regardless; clusters can be refreshed later.
  let environments: EnvironmentConfig[];
  try {
    environments = await discoverEnvironments(creds, identity.accountId, roleArn);
  } catch (err) {
    logger.warn({ err }, 'Cluster discovery failed during connect');
    environments = [];
  }

  const data = createSession(res, user, {
    creds,
    accountId: identity.accountId,
    callerArn: identity.arn,
    environments,
  });
  audit(user, 'connect', 'allow', {
    target: `${identity.accountId} (${environments.length} clusters)`,
    sourceIp: req.ip,
  });
  res.json(formatSession(data));
});

// ── Dev-mode instant login (AUTH_MODE=dev) ──────────────────────────
authRouter.get('/login', async (req, res) => {
  if (config.authMode === 'dev') {
    const user: AuthenticatedUser = {
      email: config.devUserEmail,
      name: 'Dev User',
      role: config.devUserRole,
      groups: ['dev-mode'],
    };
    createSession(res, user, { environments: config.manualEnvironments });
    audit(user, 'login', 'allow');
    res.redirect(config.frontendUrl);
    return;
  }

  if (config.authMode !== 'oidc') {
    res.status(400).json({ error: 'Interactive login is disabled; use /connect' });
    return;
  }

  try {
    const client = await getOidcClient();
    const { state, nonce, codeVerifier } = newAuthState();
    pending.set(state, { nonce, codeVerifier });
    const codeChallenge = require('openid-client').generators.codeChallenge(codeVerifier);
    const url = client.authorizationUrl({
      scope: 'openid email profile groups',
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    res.redirect(url);
  } catch (err) {
    logger.error({ err }, 'OIDC login failed');
    res.status(500).json({ error: 'Login unavailable' });
  }
});

authRouter.get('/callback', async (req, res) => {
  try {
    const client = await getOidcClient();
    const params = client.callbackParams(req);
    const state = params.state as string;
    const saved = state ? pending.get(state) : undefined;
    if (!saved) {
      res.status(400).json({ error: 'Invalid or expired login state' });
      return;
    }
    pending.delete(state);

    const tokenSet = await client.callback(config.oidc.redirectUri, params, {
      state,
      nonce: saved.nonce,
      code_verifier: saved.codeVerifier,
    });
    const claims = tokenSet.claims();
    const groups = extractGroups(claims as Record<string, unknown>);
    const role = resolveRole(groups, config.roleMappings);
    if (!role) {
      audit(undefined, 'login', 'deny', { target: claims.email as string });
      res.status(403).json({ error: 'No Pod Reader role mapped to your groups' });
      return;
    }
    const user: AuthenticatedUser = {
      email: (claims.email as string) ?? (claims.sub as string),
      name: claims.name as string | undefined,
      role,
      groups,
    };
    createSession(res, user, { environments: config.manualEnvironments });
    audit(user, 'login', 'allow');
    res.redirect(config.frontendUrl);
  } catch (err) {
    logger.error({ err }, 'OIDC callback failed');
    res.status(500).json({ error: 'Login failed' });
  }
});
