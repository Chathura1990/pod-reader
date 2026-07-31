import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs, NamespaceSelect, useNamespaces } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable, StatusPill, formatAge } from '../components';
import type { PodSummary } from '../types';

export default function EnvironmentView() {
  const { envId = '' } = useParams();
  const [pods, setPods] = useState<PodSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [namespace, setNamespace] = useState('');
  const [unstableOnly, setUnstableOnly] = useState(false);
  const namespaces = useNamespaces(envId);

  async function load() {
    try {
      const r = await api.pods(envId);
      setPods(r.pods);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    setPods(null);
    setError(null);
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId]);

  const nsOptions = useMemo(() => {
    if (namespaces.length) return namespaces.map((n) => ({ name: n.name }));
    if (!pods) return [];
    return Array.from(new Set(pods.map((p) => p.namespace)))
      .sort()
      .map((name) => ({ name }));
  }, [namespaces, pods]);

  const filtered = useMemo(() => {
    if (!pods) return [];
    const f = filter.toLowerCase();
    return pods.filter((p) => {
      if (unstableOnly && !p.unstable) return false;
      if (namespace && p.namespace !== namespace) return false;
      if (f && !`${p.name} ${p.component ?? ''} ${p.status}`.toLowerCase().includes(f))
        return false;
      return true;
    });
  }, [pods, filter, namespace, unstableOnly]);

  const columns: Column<PodSummary>[] = [
    { key: 'status', header: 'Status', render: (p) => <StatusPill health={p.health} label={p.status} /> },
    {
      key: 'name',
      header: 'Name',
      render: (p) => (
        <Link className="mono" to={`/env/${envId}/pods/${p.namespace}/${p.name}`}>
          {p.name}
        </Link>
      ),
    },
    { key: 'ns', header: 'Namespace', render: (p) => <span className="mono">{p.namespace}</span> },
    { key: 'component', header: 'Component', render: (p) => p.component ?? '—' },
    { key: 'ready', header: 'Ready', render: (p) => <span className="mono">{p.ready}</span> },
    {
      key: 'restarts',
      header: 'Restarts',
      render: (p) => (
        <span className="mono" style={{ color: p.restarts > 5 ? 'var(--fn-amber-700)' : undefined }}>
          {p.restarts}
        </span>
      ),
    },
    { key: 'age', header: 'Age', render: (p) => <span className="mono">{formatAge(p.ageSeconds)}</span> },
    { key: 'node', header: 'Node', render: (p) => <span className="mono">{p.node ?? '—'}</span> },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / {envId}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1>{envId}</h1>
      </div>
      <ClusterTabs envId={envId} />

      <div className="toolbar">
        <input
          type="text"
          placeholder="Filter by name, component, status…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ minWidth: 260 }}
        />
        <NamespaceSelect value={namespace} onChange={setNamespace} namespaces={nsOptions} />
        <label className="check">
          <input
            type="checkbox"
            checked={unstableOnly}
            onChange={(e) => setUnstableOnly(e.target.checked)}
          />
          Unstable only
        </label>
        {pods && (
          <span className="tag">
            {filtered.length} / {pods.length} pods
          </span>
        )}
      </div>

      {error && <ErrorNotice message={error} />}
      {!pods && !error && <Loading what="Loading pods" />}
      {pods && (
        <ResourceTable
          columns={columns}
          rows={filtered}
          rowKey={(p) => `${p.namespace}/${p.name}`}
          empty="No pods match."
        />
      )}
    </>
  );
}
