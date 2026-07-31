import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs, NamespaceSelect, useNamespaces } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable } from '../components';
import type { HPAView, LimitRangeView, PDBView, PolicyResponse, QuotaView } from '../types';

export default function Policies() {
  const { envId = '' } = useParams();
  const [data, setData] = useState<PolicyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [namespace, setNamespace] = useState('');
  const namespaces = useNamespaces(envId);

  useEffect(() => {
    setData(null);
    setError(null);
    api
      .policies(envId, namespace || undefined)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [envId, namespace]);

  const hpaCols: Column<HPAView>[] = [
    { key: 'name', header: 'Name', render: (h) => <span className="mono">{h.name}</span> },
    { key: 'ns', header: 'Namespace', render: (h) => <span className="mono">{h.namespace}</span> },
    { key: 'ref', header: 'Target', render: (h) => <span className="mono">{h.reference}</span> },
    {
      key: 'rep',
      header: 'Replicas',
      render: (h) => (
        <span className="mono">
          {h.currentReplicas} (min {h.minReplicas} / max {h.maxReplicas})
        </span>
      ),
    },
  ];
  const quotaCols: Column<QuotaView>[] = [
    { key: 'name', header: 'Name', render: (q) => <span className="mono">{q.name}</span> },
    { key: 'ns', header: 'Namespace', render: (q) => <span className="mono">{q.namespace}</span> },
    {
      key: 'usage',
      header: 'Used / Hard',
      render: (q) => (
        <span className="mono" style={{ color: 'var(--fn-text-muted)' }}>
          {Object.keys(q.hard).slice(0, 4).map((k) => `${k}: ${q.used[k] ?? 0}/${q.hard[k]}`).join('  ') || '—'}
        </span>
      ),
    },
  ];
  const lrCols: Column<LimitRangeView>[] = [
    { key: 'name', header: 'Name', render: (l) => <span className="mono">{l.name}</span> },
    { key: 'ns', header: 'Namespace', render: (l) => <span className="mono">{l.namespace}</span> },
    { key: 'limits', header: 'Limits', render: (l) => <span className="mono">{l.limits}</span> },
  ];
  const pdbCols: Column<PDBView>[] = [
    { key: 'name', header: 'Name', render: (p) => <span className="mono">{p.name}</span> },
    { key: 'ns', header: 'Namespace', render: (p) => <span className="mono">{p.namespace}</span> },
    {
      key: 'policy',
      header: 'Policy',
      render: (p) => (p.minAvailable ? `min ${p.minAvailable}` : p.maxUnavailable ? `maxUnavail ${p.maxUnavailable}` : '—'),
    },
    { key: 'healthy', header: 'Healthy', render: (p) => <span className="mono">{p.currentHealthy}/{p.desiredHealthy}</span> },
    { key: 'allowed', header: 'Disruptions', render: (p) => <span className="mono">{p.disruptionsAllowed}</span> },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / policies
      </div>
      <ClusterTabs envId={envId} />
      <h1>Autoscaling &amp; policies</h1>
      <div className="toolbar">
        <NamespaceSelect value={namespace} onChange={setNamespace} namespaces={namespaces.map((n) => ({ name: n.name }))} />
      </div>
      {error && <ErrorNotice message={error} />}
      {!data && !error && <Loading what="Loading policies" />}
      {data?.errors?.length ? (
        <div className="notice info">Some sections could not be read: {data.errors.join(' · ')}</div>
      ) : null}
      {data && (
        <>
          <h2>Horizontal Pod Autoscalers ({data.hpas.length})</h2>
          <ResourceTable columns={hpaCols} rows={data.hpas} rowKey={(h) => `${h.namespace}/${h.name}`} empty="No HPAs." />
          <h2>Resource Quotas ({data.quotas.length})</h2>
          <ResourceTable columns={quotaCols} rows={data.quotas} rowKey={(q) => `${q.namespace}/${q.name}`} empty="No quotas." />
          <h2>Limit Ranges ({data.limitRanges.length})</h2>
          <ResourceTable columns={lrCols} rows={data.limitRanges} rowKey={(l) => `${l.namespace}/${l.name}`} empty="No limit ranges." />
          <h2>Pod Disruption Budgets ({data.pdbs.length})</h2>
          <ResourceTable columns={pdbCols} rows={data.pdbs} rowKey={(p) => `${p.namespace}/${p.name}`} empty="No PDBs." />
        </>
      )}
    </>
  );
}
