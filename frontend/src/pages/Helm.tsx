import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs, NamespaceSelect, useNamespaces } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable } from '../components';
import type { HelmReleaseView } from '../types';

export default function Helm() {
  const { envId = '' } = useParams();
  const [releases, setReleases] = useState<HelmReleaseView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [namespace, setNamespace] = useState('');
  const namespaces = useNamespaces(envId);

  useEffect(() => {
    setReleases(null);
    setError(null);
    api
      .helm(envId, namespace || undefined)
      .then((r) => setReleases(r.releases))
      .catch((e) => setError((e as Error).message));
  }, [envId, namespace]);

  const columns: Column<HelmReleaseView>[] = [
    { key: 'name', header: 'Release', render: (r) => <span className="mono">{r.name}</span> },
    { key: 'ns', header: 'Namespace', render: (r) => <span className="mono">{r.namespace}</span> },
    { key: 'rev', header: 'Rev', width: '60px', render: (r) => <span className="mono">{r.revision}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span className={r.status === 'deployed' ? 'msg-warn' : undefined} style={r.status === 'deployed' ? { color: 'var(--fn-mint-700)' } : undefined}>
          {r.status}
        </span>
      ),
    },
    { key: 'chart', header: 'Chart', render: (r) => <span className="mono">{r.chart}</span> },
    { key: 'app', header: 'App version', render: (r) => <span className="mono">{r.appVersion || '—'}</span> },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / helm
      </div>
      <ClusterTabs envId={envId} />
      <h1>Helm releases</h1>
      <p className="sub">Read-only view decoded from Helm's release secrets. No install, upgrade, or rollback.</p>
      <div className="toolbar">
        <NamespaceSelect value={namespace} onChange={setNamespace} namespaces={namespaces.map((n) => ({ name: n.name }))} />
      </div>
      {error && <ErrorNotice message={error} />}
      {!releases && !error && <Loading what="Loading Helm releases" />}
      {releases && (
        <ResourceTable columns={columns} rows={releases} rowKey={(r) => `${r.namespace}/${r.name}`} empty="No Helm releases found." />
      )}
    </>
  );
}
