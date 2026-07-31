import { Sha256 } from '@aws-crypto/sha256-js';
import { HttpRequest } from '@smithy/protocol-http';
import { SignatureV4 } from '@smithy/signature-v4';
import type { AwsCredentialIdentityProvider } from '@smithy/types';

const TOKEN_PREFIX = 'k8s-aws-v1.';
const EXPIRES_SECONDS = 60;

function base64url(input: string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Generates a short-lived EKS bearer token equivalent to
 * `aws eks get-token` — a presigned STS GetCallerIdentity URL bound to the
 * cluster via the `x-k8s-aws-id` header, base64url-encoded with the
 * `k8s-aws-v1.` prefix. The EKS API server validates it against the caller's
 * IAM identity and its access entry / aws-auth mapping.
 */
export async function getEksBearerToken(
  credentials: AwsCredentialIdentityProvider,
  region: string,
  clusterName: string,
): Promise<string> {
  const host = `sts.${region}.amazonaws.com`;

  const request = new HttpRequest({
    method: 'GET',
    protocol: 'https:',
    hostname: host,
    path: '/',
    query: {
      Action: 'GetCallerIdentity',
      Version: '2011-06-15',
    },
    headers: {
      host,
      'x-k8s-aws-id': clusterName,
    },
  });

  const signer = new SignatureV4({
    credentials,
    region,
    service: 'sts',
    sha256: Sha256,
    applyChecksum: false,
  });

  const signed = await signer.presign(request, { expiresIn: EXPIRES_SECONDS });

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(signed.query ?? {})) {
    if (Array.isArray(value)) {
      value.forEach((v) => params.append(key, v));
    } else if (value != null) {
      params.append(key, value);
    }
  }

  const url = `https://${host}/?${params.toString()}`;
  return TOKEN_PREFIX + base64url(url);
}
