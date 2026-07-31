import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable, formatAge } from '../components';
import type { CRDView, CRInstance } from '../types';

export default function CustomResources() {
  const { envId = '' } = useParams();
  const [crds, setCrds] = useState<CRDView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<CRDView | null>(null);
  const [instances, setInstances] = useState<CRInstance[] | null>(null);
  const [instErr, setInstErr] = useState<string | null>(null);
  const [detail, setDetail] = useState<CRInstance | null>(null);

  useEffect(() => {
    setCrds(null);
    setError(null);
    api
      .crds(envId)
      .then((r) => setCrds(r.crds))
      .catch((e) => setError((e as Error).message));
  }, [envId]);

  useEffect(() => {
    if (!selected) return;
    setInstances(null);
    setInstErr(null);
    setDetail(null);
    api
      .customResources(envId, selected)
      .then((r) => setInstances(r.items))
      .catch((e) => setInstErr((e as Error).message));
  }, [envId, selected]);

  const filtered = useMemo(() => {
    if (!crds) return [];
    const f = filter.toLowerCase();
    return crds.filter((c) => !f || `${c.name} ${c.group} ${c.kind}`.toLowerCase().includes(f));
  }, [crds, filter]);

  const crdCols: Column<CRDView>[] = [
    {
      key: 'kind',
      header: 'Kind',
      render: (c) => (
        <a className="mono" onClick={() => setSelected(c)} style={{ cursor: 'pointer' }}>
          {c.kind}
        </a>
      ),
    },
    { key: 'group', header: 'Group', render: (c) => <span className="mono">{c.group || '(core)'}</span> },
    { key: 'version', header: 'Version', render: (c) => <span className="mono">{c.version}</span> },
    { key: 'scope', header: 'Scope', render: (c) => c.scope },
  ];

  const instCols: Column<CRInstance>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (i) => (
        <a className="mono" onClick={() => setDetail(i)} style={{ cursor: 'pointer' }}>
          {i.name}
        </a>
      ),
    },
    { key: 'ns', header: 'Namespace', render: (i) => <span className="mono">{i.namespace ?? '—'}</span> },
    { key: 'age', header: 'Age', width: '80px', render: (i) => <span className="mono">{formatAge(i.ageSeconds)}</span> },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / custom resources
      </div>
      <ClusterTabs envId={envId} />
      <h1>Custom resources</h1>

      {error && <ErrorNotice message={error} />}
      {!crds && !error && <Loading what="Loading CRDs" />}

      {crds && !selected && (
        <>
          <div className="toolbar">
            <input
              type="text"
              placeholder="Filter CRDs by kind, group…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              style={{ minWidth: 260 }}
            />
            <span className="tag">{filtered.length} definitions</span>
          </div>
          <ResourceTable columns={crdCols} rows={filtered} rowKey={(c) => c.name} empty="No CRDs." />
        </>
      )}

      {selected && (
        <>
          <div className="toolbar">
            <button className="secondary" onClick={() => setSelected(null)}>
              ← All CRDs
            </button>
            <span className="tag">
              {selected.kind} · {selected.group || 'core'}/{selected.version}
            </span>
          </div>
          {instErr && <ErrorNotice message={instErr} />}
          {!instances && !instErr && <Loading what="Loading instances" />}
          {instances && (
            <ResourceTable
              columns={instCols}
              rows={instances}
              rowKey={(i) => `${i.namespace ?? ''}/${i.name}`}
              empty="No instances."
            />
          )}
          {detail && (
            <>
              <h2>{detail.name}</h2>
              <pre className="config">{JSON.stringify(detail.object, null, 2)}</pre>
            </>
          )}
        </>
      )}
    </>
  );
}
