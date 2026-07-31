import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { api } from './api';
import type { NamespaceView } from './types';

/** Consistent sub-navigation across a cluster's pages. */
export function ClusterTabs({ envId }: { envId: string }) {
  const tabs: { to: string; label: string; end?: boolean }[] = [
    { to: `/env/${envId}`, label: 'Pods', end: true },
    { to: `/env/${envId}/workloads`, label: 'Workloads' },
    { to: `/env/${envId}/network`, label: 'Network' },
    { to: `/env/${envId}/storage`, label: 'Storage' },
    { to: `/env/${envId}/nodes`, label: 'Nodes' },
    { to: `/env/${envId}/namespaces`, label: 'Namespaces' },
    { to: `/env/${envId}/policies`, label: 'Policies' },
    { to: `/env/${envId}/config`, label: 'Config' },
    { to: `/env/${envId}/events`, label: 'Events' },
    { to: `/env/${envId}/crds`, label: 'CRDs' },
    { to: `/env/${envId}/helm`, label: 'Helm' },
    { to: `/env/${envId}/access`, label: 'Access' },
  ];
  return (
    <div className="cluster-tabs">
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end} className="ctab">
          {t.label}
        </NavLink>
      ))}
    </div>
  );
}

/** Fetch namespace names once for a cluster, to populate selectors. */
export function useNamespaces(envId: string): NamespaceView[] {
  const [namespaces, setNamespaces] = useState<NamespaceView[]>([]);
  useEffect(() => {
    let cancelled = false;
    api
      .namespaces(envId)
      .then((r) => {
        if (!cancelled) setNamespaces(r.namespaces);
      })
      .catch(() => {
        /* namespace listing optional; selectors fall back to derived values */
      });
    return () => {
      cancelled = true;
    };
  }, [envId]);
  return namespaces;
}

/** A namespace <select>. Empty value = all namespaces. */
export function NamespaceSelect({
  value,
  onChange,
  namespaces,
}: {
  value: string;
  onChange: (ns: string) => void;
  namespaces: { name: string }[];
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">All namespaces</option>
      {namespaces.map((ns) => (
        <option key={ns.name} value={ns.name}>
          {ns.name}
        </option>
      ))}
    </select>
  );
}
