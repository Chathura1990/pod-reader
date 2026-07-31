import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs, NamespaceSelect, useNamespaces } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable } from '../components';
import type { IngressView, NetworkResponse, ServiceView } from '../types';

export default function Network() {
  const { envId = '' } = useParams();
  const [data, setData] = useState<NetworkResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [namespace, setNamespace] = useState('');
  const namespaces = useNamespaces(envId);

  useEffect(() => {
    setData(null);
    setError(null);
    const load = () =>
      api
        .network(envId, namespace || undefined)
        .then(setData)
        .catch((e) => setError((e as Error).message));
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [envId, namespace]);

  const svcCols: Column<ServiceView>[] = [
    { key: 'name', header: 'Name', render: (s) => <span className="mono">{s.name}</span> },
    { key: 'ns', header: 'Namespace', render: (s) => <span className="mono">{s.namespace}</span> },
    { key: 'type', header: 'Type', render: (s) => s.type },
    { key: 'clusterIP', header: 'Cluster IP', render: (s) => <span className="mono">{s.clusterIP}</span> },
    {
      key: 'ext',
      header: 'External',
      render: (s) => <span className="mono">{s.externalIPs.join(', ') || '—'}</span>,
    },
    { key: 'ports', header: 'Ports', render: (s) => <span className="mono">{s.ports.join(', ') || '—'}</span> },
  ];

  const ingCols: Column<IngressView>[] = [
    { key: 'name', header: 'Name', render: (i) => <span className="mono">{i.name}</span> },
    { key: 'ns', header: 'Namespace', render: (i) => <span className="mono">{i.namespace}</span> },
    { key: 'class', header: 'Class', render: (i) => i.className ?? '—' },
    { key: 'hosts', header: 'Hosts', render: (i) => <span className="mono">{i.hosts.join(', ') || '*'}</span> },
    {
      key: 'routes',
      header: 'Routes',
      render: (i) => (
        <span className="mono" style={{ color: 'var(--fn-text-muted)' }}>
          {i.rules.map((r) => `${r.host}${r.path}→${r.service}`).join('  ') || '—'}
        </span>
      ),
    },
    { key: 'tls', header: 'TLS', width: '60px', render: (i) => (i.tls ? '✓' : '—') },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / network
      </div>
      <ClusterTabs envId={envId} />
      <h1>Network</h1>

      <div className="toolbar">
        <NamespaceSelect
          value={namespace}
          onChange={setNamespace}
          namespaces={namespaces.map((n) => ({ name: n.name }))}
        />
      </div>

      {error && <ErrorNotice message={error} />}
      {!data && !error && <Loading what="Loading network" />}
      {data?.errors && data.errors.length > 0 && (
        <div className="notice info">Some sections could not be read: {data.errors.join(' · ')}</div>
      )}

      {data && (
        <>
          <h2>Services ({data.services.length})</h2>
          <ResourceTable
            columns={svcCols}
            rows={data.services}
            rowKey={(s) => `${s.namespace}/${s.name}`}
            empty="No services."
          />
          <h2>Ingresses ({data.ingresses.length})</h2>
          <ResourceTable
            columns={ingCols}
            rows={data.ingresses}
            rowKey={(i) => `${i.namespace}/${i.name}`}
            empty="No ingresses."
          />
        </>
      )}
    </>
  );
}
