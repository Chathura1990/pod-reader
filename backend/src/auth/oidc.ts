import { Client, Issuer, generators } from 'openid-client';
import { config } from '../config';
import { logger } from '../logger';

let clientPromise: Promise<Client> | null = null;

export async function getOidcClient(): Promise<Client> {
  if (!clientPromise) {
    clientPromise = (async () => {
      if (!config.oidc.issuerUrl) {
        throw new Error('OIDC_ISSUER_URL is not configured');
      }
      const issuer = await Issuer.discover(config.oidc.issuerUrl);
      logger.info({ issuer: issuer.metadata.issuer }, 'OIDC issuer discovered');
      return new issuer.Client({
        client_id: config.oidc.clientId,
        client_secret: config.oidc.clientSecret,
        redirect_uris: [config.oidc.redirectUri],
        response_types: ['code'],
      });
    })();
  }
  return clientPromise;
}

export function newAuthState(): { state: string; nonce: string; codeVerifier: string } {
  return {
    state: generators.state(),
    nonce: generators.nonce(),
    codeVerifier: generators.codeVerifier(),
  };
}

/**
 * Extract group claims from an IdP userinfo/id_token payload.
 * IAM Identity Center commonly exposes groups under `groups`; adjust if your
 * attribute mapping differs.
 */
export function extractGroups(claims: Record<string, unknown>): string[] {
  const raw = claims['groups'] ?? claims['cognito:groups'] ?? [];
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') return raw.split(',').map((s) => s.trim());
  return [];
}
