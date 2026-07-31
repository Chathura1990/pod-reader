import { IAMClient, paginateListRoles } from '@aws-sdk/client-iam';
import { AssumeRoleCommand, STSClient } from '@aws-sdk/client-sts';
import type { SessionCredentials } from '../types';
import { staticProvider } from './credentials';

export interface IamRole {
  name: string;
  arn: string;
}

/**
 * List IAM roles visible to the given credentials (IAM is global). Requires
 * iam:ListRoles — if denied, the caller should fall back to manual entry.
 * Relevant roles (name contains eks/read/admin/platform) are surfaced first.
 */
export async function listIamRoles(creds: SessionCredentials): Promise<IamRole[]> {
  const client = new IAMClient({
    region: 'us-east-1',
    credentials: staticProvider(creds),
    maxAttempts: 2,
  });

  const roles: IamRole[] = [];
  for await (const page of paginateListRoles({ client, pageSize: 100 }, {})) {
    for (const r of page.Roles ?? []) {
      if (r.Arn && r.RoleName) roles.push({ name: r.RoleName, arn: r.Arn });
    }
    if (roles.length >= 1000) break; // safety cap
  }

  const relevant = /eks|read|admin|platform/i;
  return roles.sort((a, b) => {
    const ar = relevant.test(a.name) ? 0 : 1;
    const br = relevant.test(b.name) ? 0 : 1;
    if (ar !== br) return ar - br;
    return a.name.localeCompare(b.name);
  });
}

/** Attempt to assume a single role; true if the credentials are allowed. */
async function canAssume(creds: SessionCredentials, roleArn: string): Promise<boolean> {
  const sts = new STSClient({
    region: 'us-east-1',
    credentials: staticProvider(creds),
    maxAttempts: 1,
  });
  try {
    await sts.send(
      new AssumeRoleCommand({
        RoleArn: roleArn,
        RoleSessionName: 'pod-reader-probe',
        DurationSeconds: 900,
      }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Return only the roles the given credentials can actually assume, by probing
 * `sts:AssumeRole` on a bounded set of candidates (relevant names first).
 * `checked` = how many were tested; `total` = how many roles exist.
 */
export async function listAssumableRoles(
  creds: SessionCredentials,
  candidateCap = 60,
  concurrency = 8,
): Promise<{ roles: IamRole[]; checked: number; total: number }> {
  const all = await listIamRoles(creds);
  const candidates = all.slice(0, candidateCap);

  const assumable: IamRole[] = [];
  let idx = 0;
  async function worker() {
    while (idx < candidates.length) {
      const role = candidates[idx++];
      if (await canAssume(creds, role.arn)) assumable.push(role);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, candidates.length) }, worker));

  assumable.sort((a, b) => a.name.localeCompare(b.name));
  return { roles: assumable, checked: candidates.length, total: all.length };
}
