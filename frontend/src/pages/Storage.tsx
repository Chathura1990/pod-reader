import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs, NamespaceSelect, useNamespaces } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable, formatAge } from '../components';
import type { PVCView, PVView, StorageClassView, StorageResponse } from '../types';

export default function Storage() {
  const { envId = '' } = useParams();
  const [data, setData] = useState<StorageResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [namespace, setNamespace] = useState('');
  const namespaces = useNamespaces(envId);

  useEffect(() => {
    setData(null);
    setError(null);
    api
      .storage(envId, namespace || undefined)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [envId, namespace]);

  const pvcCols: Column<PVCView>[] = [
    { key: 'name', header: 'Name', render: (p) => <span className="mono">{p.name}</span> },
    { key: 'ns', header: 'Namespace', render: (p) => <span className="mono">{p.namespace}</span> },
    { key: 'status', header: 'Status', render: (p) => p.status },
    { key: 'cap', header: 'Capacity', render: (p) => <span className="mono">{p.capacity}</span> },
    { key: 'sc', header: 'StorageClass', render: (p) => <span className="mono">{p.storageClass}</span> },
    { key: 'age', header: 'Age', width: '80px', render: (p) => <span className="mono">{formatAge(p.ageSeconds)}</span> },
  ];
  const pvCols: Column<PVView>[] = [
    { key: 'name', header: 'Name', render: (v) => <span className="mono">{v.name}</span> },
    { key: 'status', header: 'Status', render: (v) => v.status },
    { key: 'cap', header: 'Capacity', render: (v) => <span className="mono">{v.capacity}</span> },
    { key: 'claim', header: 'Claim', render: (v) => <span className="mono">{v.claim}</span> },
    { key: 'reclaim', header: 'Reclaim', render: (v) => v.reclaimPolicy },
  ];
  const scCols: Column<StorageClassView>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (s) => (
        <span className="mono">
          {s.name}
          {s.isDefault ? ' (default)' : ''}
        </span>
      ),
    },
    { key: 'prov', header: 'Provisioner', render: (s) => <span className="mono">{s.provisioner}</span> },
    { key: 'binding', header: 'Binding', render: (s) => s.volumeBindingMode },
    { key: 'reclaim', header: 'Reclaim', render: (s) => s.reclaimPolicy },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / storage
      </div>
      <ClusterTabs envId={envId} />
      <h1>Storage</h1>
      <div className="toolbar">
        <NamespaceSelect value={namespace} onChange={setNamespace} namespaces={namespaces.map((n) => ({ name: n.name }))} />
      </div>
      {error && <ErrorNotice message={error} />}
      {!data && !error && <Loading what="Loading storage" />}
      {data?.errors?.length ? (
        <div className="notice info">Some sections could not be read: {data.errors.join(' · ')}</div>
      ) : null}
      {data && (
        <>
          <h2>Persistent Volume Claims ({data.pvcs.length})</h2>
          <ResourceTable columns={pvcCols} rows={data.pvcs} rowKey={(p) => `${p.namespace}/${p.name}`} empty="No PVCs." />
          <h2>Persistent Volumes ({data.pvs.length})</h2>
          <ResourceTable columns={pvCols} rows={data.pvs} rowKey={(v) => v.name} empty="No PVs." />
          <h2>Storage Classes ({data.storageClasses.length})</h2>
          <ResourceTable columns={scCols} rows={data.storageClasses} rowKey={(s) => s.name} empty="No storage classes." />
        </>
      )}
    </>
  );
}
