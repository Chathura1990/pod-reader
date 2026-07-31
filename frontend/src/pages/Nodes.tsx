import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable, StatusPill, formatAge } from '../components';
import type { NodeView } from '../types';

export default function Nodes() {
  const { envId = '' } = useParams();
  const [nodes, setNodes] = useState<NodeView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNodes(null);
    setError(null);
    const load = () =>
      api
        .nodes(envId)
        .then((r) => setNodes(r.nodes))
        .catch((e) => setError((e as Error).message));
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [envId]);

  const columns: Column<NodeView>[] = [
    {
      key: 'health',
      header: 'Status',
      width: '110px',
      render: (n) => <StatusPill health={n.health} label={n.ready ? 'Ready' : 'NotReady'} />,
    },
    {
      key: 'name',
      header: 'Name',
      render: (n) => (
        <Link className="mono" to={`/env/${envId}/nodes/${n.name}`}>
          {n.name}
        </Link>
      ),
    },
    { key: 'roles', header: 'Roles', render: (n) => n.roles.join(', ') },
    { key: 'version', header: 'Version', render: (n) => <span className="mono">{n.version}</span> },
    { key: 'cpu', header: 'CPU', width: '70px', render: (n) => <span className="mono">{n.cpu ?? '—'}</span> },
    { key: 'mem', header: 'Memory', render: (n) => <span className="mono">{n.memory ?? '—'}</span> },
    {
      key: 'pressure',
      header: 'Pressure',
      render: (n) =>
        n.pressure.length ? (
          <span className="msg-warn">{n.pressure.join(', ')}</span>
        ) : (
          <span style={{ color: 'var(--fn-text-muted)' }}>none</span>
        ),
    },
    { key: 'age', header: 'Age', width: '80px', render: (n) => <span className="mono">{formatAge(n.ageSeconds)}</span> },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / nodes
      </div>
      <ClusterTabs envId={envId} />
      <h1>Nodes</h1>
      {error && <ErrorNotice message={error} />}
      {!nodes && !error && <Loading what="Loading nodes" />}
      {nodes && (
        <ResourceTable columns={columns} rows={nodes} rowKey={(n) => n.name} empty="No nodes." />
      )}
    </>
  );
}
