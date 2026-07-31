import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ClusterTabs, NamespaceSelect, useNamespaces } from '../cluster';
import { Column, ErrorNotice, Loading, ResourceTable } from '../components';
import type { EventView } from '../types';

function ago(iso?: string): string {
  if (!iso) return '—';
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function Events() {
  const { envId = '' } = useParams();
  const [events, setEvents] = useState<EventView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [namespace, setNamespace] = useState('');
  const [warningsOnly, setWarningsOnly] = useState(false);
  const [filter, setFilter] = useState('');
  const namespaces = useNamespaces(envId);

  async function load() {
    try {
      const r = await api.events(envId, namespace || undefined);
      setEvents(r.events);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    setEvents(null);
    setError(null);
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, namespace]);

  const rows = useMemo(() => {
    if (!events) return [];
    const f = filter.toLowerCase();
    return events.filter((e) => {
      if (warningsOnly && e.level === 'info') return false;
      if (f && !`${e.reason} ${e.objectKind} ${e.objectName} ${e.message}`.toLowerCase().includes(f))
        return false;
      return true;
    });
  }, [events, warningsOnly, filter]);

  const columns: Column<EventView>[] = [
    {
      key: 'level',
      header: 'Level',
      width: '70px',
      render: (e) => <span className={`lvl ${e.level}`}>{e.level.toUpperCase()}</span>,
    },
    { key: 'reason', header: 'Reason', render: (e) => e.reason || '—' },
    {
      key: 'object',
      header: 'Object',
      render: (e) => (
        <span className="mono">
          {e.objectKind}/{e.objectName}
          {e.namespace ? ` · ${e.namespace}` : ''}
        </span>
      ),
    },
    {
      key: 'message',
      header: 'Message',
      render: (e) => (
        <span className={e.level === 'error' ? 'msg-error' : e.level === 'warn' ? 'msg-warn' : undefined}>
          {e.message}
        </span>
      ),
    },
    { key: 'count', header: 'Count', width: '60px', render: (e) => <span className="mono">{e.count}</span> },
    { key: 'age', header: 'Last seen', width: '90px', render: (e) => <span className="mono">{ago(e.lastSeen)}</span> },
  ];

  return (
    <>
      <div className="crumbs">
        <Link to="/">Clusters</Link> / <Link to={`/env/${envId}`}>{envId}</Link> / events
      </div>
      <ClusterTabs envId={envId} />
      <h1>Events</h1>

      <div className="toolbar">
        <input
          type="text"
          placeholder="Filter by reason, object, message…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ minWidth: 260 }}
        />
        <NamespaceSelect
          value={namespace}
          onChange={setNamespace}
          namespaces={namespaces.map((n) => ({ name: n.name }))}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={warningsOnly}
            onChange={(e) => setWarningsOnly(e.target.checked)}
          />
          Warnings only
        </label>
        {events && (
          <span className="tag">
            {rows.length} / {events.length} events
          </span>
        )}
      </div>

      {error && <ErrorNotice message={error} />}
      {!events && !error && <Loading what="Loading events" />}
      {events && (
        <ResourceTable
          columns={columns}
          rows={rows}
          rowKey={(e) => `${e.namespace}/${e.objectName}/${e.reason}/${e.lastSeen}`}
          empty="No events match."
        />
      )}
    </>
  );
}
