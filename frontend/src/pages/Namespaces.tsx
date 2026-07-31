import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable, formatAge } from '../components';
import type { NamespaceView } from '../types';

export default function Namespaces() {
  const { envId = '' } = useParams();
  const [items, setItems] = useState<NamespaceView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setItems(null);
    setError(null);
    api
      .namespaces(envId)
      .then((r) => setItems(r.namespaces))
      .catch((e) => setError((e as Error).message));
  }, [envId]);

  const columns: Column<NamespaceView>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (n) => (
        <Link className="mono" to={`/env/${envId}?namespace=${encodeURIComponent(n.name)}`}>
          {n.name}
        </Link>
      ),
    },
    { key: 'status', header: 'Status', render: (n) => n.status },
    { key: 'age', header: 'Age', width: '90px', render: (n) => <span className="mono">{formatAge(n.ageSeconds)}</span> },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / namespaces
      </div>
      <ClusterTabs envId={envId} />
      <h1>Namespaces</h1>
      {error && <ErrorNotice message={error} />}
      {!items && !error && <Loading what="Loading namespaces" />}
      {items && (
        <ResourceTable columns={columns} rows={items} rowKey={(n) => n.name} empty="No namespaces." />
      )}
    </>
  );
}
