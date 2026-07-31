import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { Column, ErrorNotice, Loading, ResourceTable, StatusPill, formatAge } from '../components';
import type { PodSummary, WorkloadDetailView } from '../types';

export default function WorkloadDetail() {
  const { envId = '', kind = '', namespace = '', name = '' } = useParams();
  const [wl, setWl] = useState<WorkloadDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setWl(null);
    setError(null);
    api
      .workload(envId, kind, namespace, name)
      .then(setWl)
      .catch((e) => setError((e as Error).message));
  }, [envId, kind, namespace, name]);

  if (error) return <ErrorNotice message={error} />;
  if (!wl) return <Loading what="Loading workload" />;

  const podColumns: Column<PodSummary>[] = [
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
    { key: 'ready', header: 'Ready', render: (p) => <span className="mono">{p.ready}</span> },
    { key: 'restarts', header: 'Restarts', render: (p) => <span className="mono">{p.restarts}</span> },
    { key: 'age', header: 'Age', render: (p) => <span className="mono">{formatAge(p.ageSeconds)}</span> },
    { key: 'node', header: 'Node', render: (p) => <span className="mono">{p.node ?? '—'}</span> },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> /{' '}
        <Link to={`/env/${envId}/workloads`}>workloads</Link> / {name}
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <h1 className="mono" style={{ fontSize: 18 }}>
          {wl.kind}/{wl.name}
        </h1>
        <StatusPill health={wl.health} label={wl.health === 'unknown' ? '—' : wl.health} />
      </div>

      <div className="panel">
        <div className="kv">
          <div className="k">Namespace</div>
          <div className="mono">{wl.namespace}</div>
          <div className="k">Ready</div>
          <div className="mono">{wl.desired < 0 ? `${wl.ready} active` : `${wl.ready} / ${wl.desired}`}</div>
          {wl.info && (
            <>
              <div className="k">Detail</div>
              <div className="mono">{wl.info}</div>
            </>
          )}
          <div className="k">Images</div>
          <div className="mono">{wl.images.join(', ') || '—'}</div>
          <div className="k">Age</div>
          <div className="mono">{formatAge(wl.ageSeconds)}</div>
          <div className="k">Selector</div>
          <div className="mono">
            {Object.entries(wl.selector)
              .map(([k, v]) => `${k}=${v}`)
              .join(', ') || '—'}
          </div>
        </div>
      </div>

      <h2>Pods ({wl.pods.length})</h2>
      <ResourceTable
        columns={podColumns}
        rows={wl.pods}
        rowKey={(p) => `${p.namespace}/${p.name}`}
        empty={wl.kind === 'CronJob' ? 'CronJobs schedule Jobs; no pods directly.' : 'No pods found.'}
      />

      <h2>Pod spec</h2>
      <pre className="config">{JSON.stringify(wl.spec, null, 2)}</pre>
    </>
  );
}
