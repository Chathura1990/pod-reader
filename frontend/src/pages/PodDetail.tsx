import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ErrorNotice, Loading, StatusPill, formatAge } from '../components';
import { MetricsPanel } from '../MetricsPanel';
import type { PodDetail } from '../types';

export default function PodDetailView() {
  const { envId = '', namespace = '', name = '' } = useParams();
  const [pod, setPod] = useState<PodDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPod(null);
    setError(null);
    api
      .pod(envId, namespace, name)
      .then(setPod)
      .catch((e) => setError((e as Error).message));
  }, [envId, namespace, name]);

  if (error) return <ErrorNotice message={error} />;
  if (!pod) return <Loading what="Loading pod" />;

  return (
    <>
      <div className="crumbs">
        <Link to="/">Environments</Link> / <Link to={`/env/${envId}`}>{envId}</Link> /{' '}
        {name}
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <h1 className="mono" style={{ fontSize: 18 }}>
          {name}
        </h1>
        <StatusPill health={pod.health} label={pod.status} />
      </div>

      <div className="panel">
        <div className="kv">
          <div className="k">Namespace</div>
          <div className="mono">{pod.namespace}</div>
          <div className="k">Component</div>
          <div>{pod.component ?? '—'}</div>
          <div className="k">Owner</div>
          <div className="mono">
            {pod.ownerKind ? `${pod.ownerKind}/${pod.ownerName}` : '—'}
          </div>
          <div className="k">Ready</div>
          <div className="mono">{pod.ready}</div>
          <div className="k">Restarts</div>
          <div className="mono">{pod.restarts}</div>
          <div className="k">Node</div>
          <div className="mono">{pod.node ?? '—'}</div>
          <div className="k">Age</div>
          <div className="mono">{formatAge(pod.ageSeconds)}</div>
        </div>
      </div>

      <h2>Containers</h2>
      <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Image</th>
              <th>Ready</th>
              <th>Restarts</th>
              <th>Requests</th>
              <th>Limits</th>
              <th>Last exit</th>
            </tr>
          </thead>
          <tbody>
            {pod.containers.map((c) => (
              <tr key={c.name}>
                <td className="mono">{c.name}</td>
                <td className="mono">{c.image}</td>
                <td>{c.ready ? '✓' : '✗'}</td>
                <td className="mono">{c.restartCount}</td>
                <td className="mono">
                  {c.requests?.cpu ?? '—'} / {c.requests?.memory ?? '—'}
                </td>
                <td className="mono">
                  {c.limits?.cpu ?? '—'} / {c.limits?.memory ?? '—'}
                </td>
                <td className="mono">
                  {c.lastTerminationReason
                    ? `${c.lastTerminationReason} (${c.lastTerminationExitCode ?? '?'})`
                    : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pod.events.length > 0 && (
        <>
          <h2>Recent events</h2>
          <div className="panel" style={{ padding: 0, overflow: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Reason</th>
                  <th>Message</th>
                  <th>Count</th>
                </tr>
              </thead>
              <tbody>
                {pod.events.map((ev, i) => (
                  <tr key={i}>
                    <td style={{ color: ev.type === 'Warning' ? 'var(--amber)' : undefined }}>
                      {ev.type}
                    </td>
                    <td>{ev.reason}</td>
                    <td>{ev.message}</td>
                    <td className="mono">{ev.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <MetricsPanel envId={envId} scope="pod" namespace={namespace} name={name} />

      <LogPanel envId={envId} namespace={namespace} name={name} containers={pod.containers.map((c) => c.name)} />
    </>
  );
}

function LogPanel({
  envId,
  namespace,
  name,
  containers,
}: {
  envId: string;
  namespace: string;
  name: string;
  containers: string[];
}) {
  const [container, setContainer] = useState(containers[0] ?? '');
  const [previous, setPrevious] = useState(false);
  const [tail, setTail] = useState(1000);
  const [logs, setLogs] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [following, setFollowing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);

  const MAX_CHARS = 400_000; // cap the live buffer

  function stopFollow() {
    abortRef.current?.abort();
    abortRef.current = null;
    setFollowing(false);
  }

  // Stop the stream on unmount / when the target changes.
  useEffect(() => stopFollow, [envId, namespace, name]);

  async function fetchLogs() {
    stopFollow();
    setLoading(true);
    setError(null);
    try {
      const r = await api.logs(envId, namespace, name, {
        container: container || undefined,
        previous,
        tailLines: tail,
      });
      setLogs(r.logs || '(no output)');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function startFollow() {
    stopFollow();
    setError(null);
    setLogs('');
    setFollowing(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch(
        api.logsStreamUrl(envId, namespace, name, {
          container: container || undefined,
          tailLines: tail,
        }),
        { credentials: 'include', signal: controller.signal },
      );
      if (!res.ok || !res.body) {
        throw new Error(`Stream failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        setLogs((prev) => {
          const next = prev + chunk;
          const trimmed = next.length > MAX_CHARS ? next.slice(next.length - MAX_CHARS) : next;
          return trimmed;
        });
        const el = preRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setFollowing(false);
      }
    }
  }

  const downloadHref = api.logsUrl(envId, namespace, name, {
    container: container || undefined,
    previous,
    tailLines: tail,
    download: true,
  });

  return (
    <>
      <h2>Logs</h2>
      <div className="toolbar">
        <select value={container} onChange={(e) => setContainer(e.target.value)} disabled={following}>
          {containers.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={tail} onChange={(e) => setTail(Number(e.target.value))} disabled={following}>
          <option value={200}>Last 200 lines</option>
          <option value={1000}>Last 1000 lines</option>
          <option value={5000}>Last 5000 lines</option>
        </select>
        <label className="check">
          <input
            type="checkbox"
            checked={previous}
            onChange={(e) => setPrevious(e.target.checked)}
            disabled={following}
          />
          Previous instance
        </label>
        <button onClick={fetchLogs} disabled={loading || following}>
          {loading ? 'Fetching…' : 'Fetch logs'}
        </button>
        {following ? (
          <button className="secondary" onClick={stopFollow}>
            ■ Stop
          </button>
        ) : (
          <button className="secondary" onClick={startFollow} disabled={previous}>
            ▶ Follow
          </button>
        )}
        <a className="btn secondary" href={downloadHref}>
          Download .log
        </a>
        {following && <span className="tag" style={{ color: 'var(--fn-mint-700)' }}>● live</span>}
      </div>
      {error && <ErrorNotice message={error} />}
      {logs && (
        <pre className="logs" ref={preRef}>
          {logs}
        </pre>
      )}
    </>
  );
}
