import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs } from '../cluster';
import { ErrorNotice, Loading } from '../components';
import type { ConfigResponse } from '../types';

export default function ConfigView() {
  const { envId = '' } = useParams();
  const [pending, setPending] = useState('');
  const [data, setData] = useState<ConfigResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load(ns: string) {
    setLoading(true);
    setError(null);
    try {
      const r = await api.config(envId, ns.trim() || 'all');
      setData(r);
    } catch (e) {
      setError((e as Error).message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load('all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId]);

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / config
      </div>
      <ClusterTabs envId={envId} />
      <h1>Component configuration</h1>
      <p className="sub">
        ConfigMaps and workload specs. Secret values are never shown — only key names.
      </p>

      <div className="toolbar">
        <input
          type="text"
          value={pending}
          onChange={(e) => setPending(e.target.value)}
          placeholder="all namespaces (or type one, e.g. kube-system)"
          style={{ minWidth: 280 }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') load(pending);
          }}
        />
        <button onClick={() => load(pending)}>Load</button>
        {data && <span className="tag">namespace: {data.namespace}</span>}
      </div>

      {error && <ErrorNotice message={error} />}
      {loading && <Loading what="Loading config" />}

      {data?.errors && data.errors.length > 0 && (
        <div className="notice info">
          Some sections could not be read (shown as empty): {data.errors.join(' · ')}
        </div>
      )}

      {data && !loading && (
        <>
          {data.workloads.length === 0 &&
            data.configMaps.length === 0 &&
            data.secrets.length === 0 &&
            (!data.errors || data.errors.length === 0) && (
              <div className="notice info">
                Nothing found in <span className="mono">{data.namespace}</span>. Try a
                specific namespace above.
              </div>
            )}

          <h2>Workloads ({data.workloads.length})</h2>
          {data.workloads.map((w) => (
            <div className="panel" key={`${w.namespace}/${w.kind}/${w.name}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <strong className="mono">
                  {w.kind}/{w.name}
                </strong>
                <span className="tag">
                  {w.availableReplicas ?? 0}/{w.desiredReplicas ?? 0} replicas
                </span>
              </div>
              <div className="region" style={{ margin: '6px 0' }}>
                <span className="mono">ns: {w.namespace}</span> · Images:{' '}
                {w.images.join(', ') || '—'}
              </div>
              <pre className="config">{JSON.stringify(w.spec, null, 2)}</pre>
            </div>
          ))}

          <h2>ConfigMaps ({data.configMaps.length})</h2>
          {data.configMaps.map((cm) => (
            <div className="panel" key={`${cm.namespace}/${cm.name}`}>
              <strong className="mono">{cm.name}</strong>{' '}
              <span className="tag">ns: {cm.namespace}</span>
              <pre className="config">
                {Object.entries(cm.data)
                  .map(([k, v]) => `# ${k}\n${v}`)
                  .join('\n\n') || '(empty)'}
              </pre>
            </div>
          ))}

          <h2>Secrets ({data.secrets.length}) — key names only</h2>
          <div className="panel">
            {data.secrets.length === 0 && <span className="region">None.</span>}
            {data.secrets.map((s) => (
              <div key={`${s.namespace}/${s.name}`} style={{ marginBottom: 8 }}>
                <strong className="mono">{s.name}</strong>{' '}
                <span className="tag">ns: {s.namespace}</span>
                <div className="region mono" style={{ marginTop: 4 }}>
                  {s.keys.map((k) => (
                    <span key={k} className="tag" style={{ marginRight: 6 }}>
                      {k}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
