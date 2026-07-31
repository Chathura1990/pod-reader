import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { Column, ErrorNotice, Loading, ResourceTable, StatusPill, formatAge } from '../components';
import { MetricsPanel } from '../MetricsPanel';
import type { NodeDetailView, PodSummary } from '../types';

export default function NodeDetail() {
  const { envId = '', name = '' } = useParams();
  const [node, setNode] = useState<NodeDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNode(null);
    setError(null);
    api
      .node(envId, name)
      .then(setNode)
      .catch((e) => setError((e as Error).message));
  }, [envId, name]);

  if (error) return <ErrorNotice message={error} />;
  if (!node) return <Loading what="Loading node" />;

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
    { key: 'ns', header: 'Namespace', render: (p) => <span className="mono">{p.namespace}</span> },
    { key: 'ready', header: 'Ready', render: (p) => <span className="mono">{p.ready}</span> },
    { key: 'restarts', header: 'Restarts', render: (p) => <span className="mono">{p.restarts}</span> },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> /{' '}
        <Link to={`/env/${envId}/nodes`}>nodes</Link> / {name}
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <h1 className="mono" style={{ fontSize: 18 }}>
          {node.name}
        </h1>
        <StatusPill health={node.health} label={node.ready ? 'Ready' : 'NotReady'} />
      </div>

      <div className="panel">
        <div className="kv">
          <div className="k">Roles</div>
          <div>{node.roles.join(', ')}</div>
          <div className="k">Version</div>
          <div className="mono">{node.version}</div>
          <div className="k">Instance type</div>
          <div className="mono">{node.instanceType ?? '—'}</div>
          <div className="k">Internal IP</div>
          <div className="mono">{node.internalIP ?? '—'}</div>
          <div className="k">Capacity</div>
          <div className="mono">
            {node.capacity['cpu'] ?? '—'} CPU · {node.capacity['memory'] ?? '—'} · pods{' '}
            {node.capacity['pods'] ?? '—'}
          </div>
          <div className="k">Pressure</div>
          <div className={node.pressure.length ? 'msg-warn' : undefined}>
            {node.pressure.length ? node.pressure.join(', ') : 'none'}
          </div>
          <div className="k">Age</div>
          <div className="mono">{formatAge(node.ageSeconds)}</div>
        </div>
      </div>

      <h2>Conditions</h2>
      <div className="panel flush" style={{ overflow: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Type</th>
              <th>Status</th>
              <th>Reason</th>
              <th>Message</th>
            </tr>
          </thead>
          <tbody>
            {node.conditions.map((c) => (
              <tr key={c.type}>
                <td>{c.type}</td>
                <td className="mono">{c.status}</td>
                <td>{c.reason ?? '—'}</td>
                <td>{c.message ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <MetricsPanel envId={envId} scope="node" name={node.name} />

      <h2>Pods on this node ({node.pods.length})</h2>
      <ResourceTable
        columns={podColumns}
        rows={node.pods}
        rowKey={(p) => `${p.namespace}/${p.name}`}
        empty="No pods scheduled here."
      />
    </>
  );
}
