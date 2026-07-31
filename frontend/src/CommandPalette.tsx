import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from './api';
import type { ClusterRef } from './types';

interface Cmd {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

const SUBPAGES: { label: string; suffix: string }[] = [
  { label: 'Pods', suffix: '' },
  { label: 'Workloads', suffix: '/workloads' },
  { label: 'Network', suffix: '/network' },
  { label: 'Nodes', suffix: '/nodes' },
  { label: 'Namespaces', suffix: '/namespaces' },
  { label: 'Events', suffix: '/events' },
  { label: 'Config', suffix: '/config' },
];

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [clusters, setClusters] = useState<ClusterRef[]>([]);
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      api
        .clusters()
        .then((r) => setClusters(r.clusters))
        .catch(() => setClusters([]));
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const commands = useMemo<Cmd[]>(() => {
    const go = (to: string) => {
      navigate(to);
      setOpen(false);
    };
    const list: Cmd[] = [{ id: 'home', label: 'All clusters', hint: 'overview', run: () => go('/') }];

    const m = location.pathname.match(/^\/env\/([^/]+)/);
    if (m) {
      const id = decodeURIComponent(m[1]);
      for (const p of SUBPAGES) {
        list.push({
          id: `cur-${p.suffix}`,
          label: `${p.label}`,
          hint: `this cluster · ${id}`,
          run: () => go(`/env/${id}${p.suffix}`),
        });
      }
    }

    for (const c of clusters) {
      list.push({
        id: `c-${c.id}`,
        label: `Open ${c.name}`,
        hint: `${c.region} · ${c.tier}`,
        run: () => go(`/env/${c.id}`),
      });
    }
    return list;
  }, [clusters, location.pathname, navigate]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => `${c.label} ${c.hint ?? ''}`.toLowerCase().includes(q));
  }, [commands, query]);

  if (!open) return null;

  function onInputKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      filtered[active]?.run();
    }
  }

  return (
    <div className="cmdk-overlay" onClick={() => setOpen(false)}>
      <div className="cmdk" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="cmdk-input"
          placeholder="Jump to a cluster or page…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onInputKey}
        />
        <div className="cmdk-list">
          {filtered.map((c, i) => (
            <div
              key={c.id}
              className={`cmdk-item${i === active ? ' active' : ''}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => c.run()}
            >
              <span>{c.label}</span>
              {c.hint && <span className="cmdk-hint">{c.hint}</span>}
            </div>
          ))}
          {filtered.length === 0 && <div className="cmdk-item">No matches</div>}
        </div>
        <div className="cmdk-foot">↑↓ navigate · ↵ open · esc close</div>
      </div>
    </div>
  );
}
