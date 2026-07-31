import { useState } from 'react';
import { api } from '../api';
import { Logo } from '../components';
import type { IamRole, SessionInfo } from '../types';

export default function Login({ onConnected }: { onConnected: (s: SessionInfo) => void }) {
  const [text, setText] = useState('');
  const [roleArn, setRoleArn] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [roles, setRoles] = useState<IamRole[] | null>(null);
  const [rolesMsg, setRolesMsg] = useState('');
  const [loadingRoles, setLoadingRoles] = useState(false);

  async function loadRoles() {
    const t = text.trim();
    if (!t || !/aws_access_key_id/i.test(t) || !/aws_secret_access_key/i.test(t)) {
      setRolesMsg('Paste valid credentials above first.');
      return;
    }
    setLoadingRoles(true);
    setRolesMsg('Checking which roles your credentials can assume…');
    try {
      const r = await api.listRoles(t);
      setRoles(r.roles);
      setRolesMsg(r.note || r.error || `${r.roles.length} role(s) available.`);
    } catch (e) {
      setRolesMsg((e as Error).message);
    } finally {
      setLoadingRoles(false);
    }
  }

  async function connect() {
    const t = text.trim();
    if (!t) {
      setError('Paste the [profile] block from your AWS access portal.');
      return;
    }
    if (!/aws_access_key_id/i.test(t) || !/aws_secret_access_key/i.test(t)) {
      setError('Missing aws_access_key_id or aws_secret_access_key.');
      return;
    }
    // Accept a bare ARN, a quoted ARN, or a full
    // `aws eks update-kubeconfig --role-arn "..."` command — extract the ARN.
    const raw = roleArn.trim();
    const match = raw.match(/arn:aws[\w-]*:iam::\d+:role\/[^\s"']+/);
    const role = match ? match[0] : '';
    if (raw && !role) {
      setError('Could not find an IAM role ARN. Expected arn:aws:iam::<account>:role/<name>.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const session = await api.connect(t, role || undefined);
      onConnected(session);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="login-left">
        <div className="logo">
          <Logo size={32} />
          <div className="name">POD READER</div>
        </div>
        <div>
          <div className="login-hero">
            Environment
            <br />
            Console.
          </div>
          <div className="login-desc">
            A single pane over your EKS estate. Paste your AWS credentials and Pod Reader
            discovers every cluster they can reach — then read pod status, inspect
            component config, and pull logs without leaving the console.
          </div>
          <div className="login-stats">
            <div>
              <div className="n">Discover</div>
              <div className="l">Clusters from your creds</div>
            </div>
            <div>
              <div className="n">Inspect</div>
              <div className="l">Pods · config · logs</div>
            </div>
            <div>
              <div className="n">Read-only</div>
              <div className="l">Never mutates</div>
            </div>
          </div>
        </div>
        <div className="login-foot">read-only · session-scoped · never persisted · C. R v 1.0.0</div>
      </div>

      <div className="login-right">
        <div className="login-step">Step 1 of 1</div>
        <div className="login-title">Paste short-term credentials</div>
        <div className="login-instr">
          From the AWS access portal, click{' '}
          <span style={{ fontWeight: 600, color: 'var(--fn-text)' }}>Access keys</span> on the
          account row and copy options <span className="kbd">1 or 2</span>. Credentials live only
          in this session. 
        </div>

        <label className="creds-label">Credentials block.</label>
        <textarea
          className={`creds-area${error ? ' err' : ''}`}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError('');
          }}
          placeholder={
            '[741852963004_PodReader]\naws_access_key_id=ASIAV3EXAMPLE7QK4\naws_secret_access_key=wJalrXUtnFEMI/K7MDENG/…\naws_session_token=IQoJb3JpZ2luX2VjEK7…'
          }
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') connect();
          }}
        />
        <label className="creds-label" style={{ marginTop: 18 }}>
          IAM role to assume{' '}
        </label>
        <div className="login-instr" style={{ marginTop: 2 }}>
          Assumed for cluster access, like{' '}
          <span className="kbd">update-kubeconfig --role-arn</span>. Leave blank to use your
          pasted identity directly.
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          <select
            value={roles?.some((r) => r.arn === roleArn) ? roleArn : ''}
            onChange={(e) => {
              setRoleArn(e.target.value);
              setError('');
            }}
            style={{ flex: 1, minWidth: 0, maxWidth: '100%' }}
            disabled={!roles || roles.length === 0}
          >
            <option value="">{roles ? '— select a role —' : '— load roles to pick —'}</option>
            {roles?.map((r) => (
              <option key={r.arn} value={r.arn}>
                {r.name}
              </option>
            ))}
          </select>
          <button type="button" className="secondary" onClick={loadRoles} disabled={loadingRoles}>
            {loadingRoles ? 'Loading…' : 'Load roles'}
          </button>
        </div>
        {rolesMsg && (
          <div className="login-instr" style={{ marginTop: 6 }}>
            {rolesMsg}
          </div>
        )}

        <input
          type="text"
          value={roleArn}
          onChange={(e) => {
            setRoleArn(e.target.value);
            setError('');
          }}
          placeholder="or paste a role ARN / update-kubeconfig command"
          style={{ width: '100%', marginTop: 8, fontFamily: 'var(--fn-font-mono)', fontSize: 12 }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') connect();
          }}
        />

        {error && (
          <div className="creds-err">
            <span className="d" />
            {error}
          </div>
        )}

        <div className="creds-actions">
          <button onClick={connect} disabled={busy}>
            {busy ? 'Connecting…' : 'Connect and continue →'}
          </button>
        </div>

        <div className="login-info">
          <b>Read-only session</b>
          On connect, Pod Reader lists the EKS clusters your credentials can reach across
          regions and lets you pick one. It reads pods, config and logs only — restart,
          exec and scale operations are never performed.
        </div>
      </div>
    </div>
  );
}
