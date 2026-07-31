import { randomBytes } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config';
import type { AuthenticatedUser, SessionCredentials, SessionData } from '../types';

const COOKIE_NAME = 'pr_session';

/**
 * In-memory session store. Holds the pasted AWS credentials for the life of
 * the session ONLY — never written to disk, cleared on logout/expiry. In a
 * multi-instance deployment, back this with Redis (still in-memory, TTL'd).
 */
const store = new Map<string, SessionData>();

// Periodic sweep of expired sessions.
setInterval(() => {
  const now = Date.now();
  for (const [sid, s] of store) if (s.expiresAt <= now) store.delete(sid);
}, 60_000).unref?.();

export function createSession(
  res: Response,
  user: AuthenticatedUser,
  extra: {
    creds?: SessionCredentials;
    accountId?: string;
    callerArn?: string;
    environments?: import('../types').EnvironmentConfig[];
  } = {},
): SessionData {
  const sid = randomBytes(32).toString('hex');
  const now = Date.now();
  const data: SessionData = {
    user,
    creds: extra.creds,
    accountId: extra.accountId,
    callerArn: extra.callerArn,
    environments: extra.environments ?? [],
    createdAt: now,
    expiresAt: now + config.sessionTtlMinutes * 60 * 1000,
  };
  store.set(sid, data);
  res.cookie(COOKIE_NAME, sid, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    maxAge: config.sessionTtlMinutes * 60 * 1000,
  });
  return data;
}

export function destroySession(req: Request, res: Response): void {
  const sid = req.cookies?.[COOKIE_NAME];
  if (sid) store.delete(sid);
  res.clearCookie(COOKIE_NAME);
}

export function getSession(req: Request): SessionData | null {
  const sid = req.cookies?.[COOKIE_NAME];
  if (!sid) return null;
  const data = store.get(sid);
  if (!data) return null;
  if (data.expiresAt <= Date.now()) {
    store.delete(sid);
    return null;
  }
  return data;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      session?: SessionData;
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const data = getSession(req);
  if (!data) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  req.user = data.user;
  req.session = data;
  next();
}
