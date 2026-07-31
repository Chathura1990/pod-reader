import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs, NamespaceSelect, useNamespaces } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable, StatusPill, formatAge } from '../components';
import type { WorkloadSummary } from '../types';

export default function Workloads() {
  const { envId = '' } = useParams();
  const [items, setItems] = useState<WorkloadSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [namespace, setNamespace] = useState('');
  const [filter, setFilter] = useState('');
  const namespaces = useNamespaces(envId);

  async function load() {
    try {
      const r = await api.workloads(envId, namespace || undefined);
      setItems(r.workloads);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    setItems(null);
    setError(null);
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, namespace]);

  const rows = useMemo(() => {
    if (!items) return [];
    const f = filter.toLowerCase();
    return items.filter(
      (w) => !f || `${w.kind} ${w.name} ${w.namespace} ${w.images.join(' ')}`.toLowerCase().includes(f),
    );
  }, [items, filter]);

  const columns: Column<WorkloadSummary>[] = [
    {
      key: 'health',
      header: 'Health',
      width: '90px',
      render: (w) => <StatusPill health={w.health} label={w.health === 'unknown' ? '—' : w.health} />,
    },
    { key: 'kind', header: 'Kind', width: '110px', render: (w) => w.kind },
    {
      key: 'name',
      header: 'Name',
      render: (w) => (
        <Link className="mono" to={`/env/${envId}/workloads/${w.kind}/${w.namespace}/${w.name}`}>
          {w.name}
        </Link>
      ),
    },
    { key: 'ns', header: 'Namespace', render: (w) => <span className="mono">{w.namespace}</span> },
    {
      key: 'ready',
      header: 'Ready',
      width: '90px',
      render: (w) => (
        <span className="mono">{w.desired < 0 ? `${w.ready} active` : `${w.ready} / ${w.desired}`}</span>
      ),
    },
    {
      key: 'info',
      header: 'Detail',
      render: (w) => (
        <span className="mono" style={{ color: 'var(--fn-text-muted)' }}>
          {w.info || w.images[0] || '—'}
        </span>
      ),
    },
    { key: 'age', header: 'Age', width: '80px', render: (w) => <span className="mono">{formatAge(w.ageSeconds)}</span> },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / workloads
      </div>
      <ClusterTabs envId={envId} />
      <h1>Workloads</h1>

      <div className="toolbar">
        <input
          type="text"
          placeholder="Filter by kind, name, image…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ minWidth: 260 }}
        />
        <NamespaceSelect
          value={namespace}
          onChange={setNamespace}
          namespaces={namespaces.map((n) => ({ name: n.name }))}
        />
        {items && (
          <span className="tag">
            {rows.length} / {items.length} workloads
          </span>
        )}
      </div>

      {error && <ErrorNotice message={error} />}
      {!items && !error && <Loading what="Loading workloads" />}
      {items && (
        <ResourceTable
          columns={columns}
          rows={rows}
          rowKey={(w) => `${w.kind}/${w.namespace}/${w.name}`}
          empty="No workloads match."
        />
      )}
    </>
  );
}
