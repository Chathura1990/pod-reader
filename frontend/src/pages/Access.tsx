import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable } from '../components';
import type { BindingView, RbacResponse, RoleView } from '../types';

export default function Access() {
  const { envId = '' } = useParams();
  const [data, setData] = useState<RbacResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    api
      .rbac(envId)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [envId]);

  const roleCols: Column<RoleView>[] = [
    { key: 'name', header: 'Name', render: (r) => <span className="mono">{r.name}</span> },
    { key: 'ns', header: 'Namespace', render: (r) => <span className="mono">{r.namespace ?? '—'}</span> },
    { key: 'rules', header: 'Rules', width: '80px', render: (r) => <span className="mono">{r.rules}</span> },
  ];
  const bindingCols: Column<BindingView>[] = [
    { key: 'name', header: 'Name', render: (b) => <span className="mono">{b.name}</span> },
    { key: 'ns', header: 'Namespace', render: (b) => <span className="mono">{b.namespace ?? '—'}</span> },
    { key: 'ref', header: 'Role', render: (b) => <span className="mono">{b.roleRef}</span> },
    {
      key: 'subjects',
      header: 'Subjects',
      render: (b) => <span className="mono" style={{ color: 'var(--fn-text-muted)' }}>{b.subjects.join(', ') || '—'}</span>,
    },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / access
      </div>
      <ClusterTabs envId={envId} />
      <h1>Access (RBAC)</h1>
      {error && <ErrorNotice message={error} />}
      {!data && !error && <Loading what="Loading RBAC" />}
      {data?.errors?.length ? (
        <div className="notice info">Some sections could not be read: {data.errors.join(' · ')}</div>
      ) : null}
      {data && (
        <>
          <h2>Cluster Role Bindings ({data.clusterRoleBindings.length})</h2>
          <ResourceTable columns={bindingCols} rows={data.clusterRoleBindings} rowKey={(b) => b.name} empty="None." />
          <h2>Role Bindings ({data.roleBindings.length})</h2>
          <ResourceTable columns={bindingCols} rows={data.roleBindings} rowKey={(b) => `${b.namespace}/${b.name}`} empty="None." />
          <h2>Cluster Roles ({data.clusterRoles.length})</h2>
          <ResourceTable columns={roleCols} rows={data.clusterRoles} rowKey={(r) => r.name} empty="None." />
          <h2>Roles ({data.roles.length})</h2>
          <ResourceTable columns={roleCols} rows={data.roles} rowKey={(r) => `${r.namespace}/${r.name}`} empty="None." />
        </>
      )}
    </>
  );
}
