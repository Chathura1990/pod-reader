import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers';
import type {
  AwsCredentialIdentity,
  AwsCredentialIdentityProvider,
} from '@smithy/types';
import type { EnvironmentConfig, SessionCredentials } from '../types';

/** Wrap static session credentials as an SDK credential provider. */
export function staticProvider(
  creds: SessionCredentials,
): AwsCredentialIdentityProvider {
  const identity: AwsCredentialIdentity = {
    accessKeyId: creds.accessKeyId,
    secretAccessKey: creds.secretAccessKey,
    sessionToken: creds.sessionToken,
  };
  return async () => identity;
}

/**
 * Credentials to use for a given environment.
 *
 * - If session credentials were pasted, they are the base identity.
 *   Otherwise the SDK's default provider chain is used (task role / profile).
 * - If the environment has a roleArn and assumeRole !== false, that role is
 *   assumed via STS on top of the base identity. Otherwise the base identity
 *   is used directly against EKS.
 */
export function credentialsForEnv(
  env: EnvironmentConfig,
  base?: SessionCredentials,
): AwsCredentialIdentityProvider | undefined {
  const shouldAssume = env.assumeRole !== false && !!env.roleArn;

  if (!shouldAssume) {
    return base ? staticProvider(base) : undefined; // undefined => default chain
  }

  return fromTemporaryCredentials({
    params: {
      RoleArn: env.roleArn,
      RoleSessionName: `pod-reader-${env.id}`,
      DurationSeconds: 3600,
    },
    masterCredentials: base ? staticProvider(base) : undefined,
    clientConfig: { region: env.region },
  });
}

/**
 * Parse the `[profile]` credentials block copied from the AWS access portal
 * ("Option 2"). Tolerant of extra whitespace, quotes and `export KEY=` lines.
 */
export function parseCredentialsBlock(text: string): SessionCredentials | null {
  const grab = (key: string): string | undefined => {
    const re = new RegExp(`${key}\\s*[=:]\\s*"?([^"\\s]+)"?`, 'i');
    const m = text.match(re);
    return m?.[1];
  };
  const accessKeyId = grab('aws_access_key_id') || grab('AWS_ACCESS_KEY_ID');
  const secretAccessKey =
    grab('aws_secret_access_key') || grab('AWS_SECRET_ACCESS_KEY');
  const sessionToken = grab('aws_session_token') || grab('AWS_SESSION_TOKEN');
  if (!accessKeyId || !secretAccessKey) return null;
  return { accessKeyId, secretAccessKey, sessionToken };
}

export interface CallerIdentity {
  accountId: string;
  arn: string;
  userId: string;
}

/** Validate credentials by calling STS GetCallerIdentity. Throws on failure. */
export async function validateCredentials(
  creds: SessionCredentials,
  region: string,
): Promise<CallerIdentity> {
  const sts = new STSClient({ region, credentials: staticProvider(creds) });
  const out = await sts.send(new GetCallerIdentityCommand({}));
  return {
    accountId: out.Account ?? '',
    arn: out.Arn ?? '',
    userId: out.UserId ?? '',
  };
}

export type { AwsCredentialIdentity };
