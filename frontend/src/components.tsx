import type { ReactNode } from 'react';
import type { PodHealth, Tier } from './types';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  width?: string;
}

/** Reusable read-only table for resource lists. */
export function ResourceTable<T>({
  columns,
  rows,
  rowKey,
  empty = 'Nothing to show.',
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty?: string;
}) {
  return (
    <div className="panel flush" style={{ overflow: 'auto' }}>
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} style={c.width ? { width: c.width } : undefined}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)}>
              {columns.map((c) => (
                <td key={c.key}>{c.render(r)}</td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length} style={{ color: 'var(--fn-text-muted)', textAlign: 'center' }}>
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M12 2 L21 7 V17 L12 22 L3 17 V7 Z" stroke="#fff" strokeWidth={1.6} />
      <path
        d="M12 7 L17 9.5 V14.5 L12 17 L7 14.5 V9.5 Z"
        stroke="#fff"
        strokeWidth={1.6}
        opacity={0.6}
      />
    </svg>
  );
}

export function HealthDot({ health }: { health: PodHealth }) {
  return <span className={`dot ${health}`} title={health} />;
}

export function StatusPill({ health, label }: { health: PodHealth; label: string }) {
  return (
    <span className={`pill ${health}`}>
      <span className="pdot" />
      {label}
    </span>
  );
}

export function TierBadge({ tier }: { tier: Tier }) {
  return <span className={`badge ${tier}`}>{tier}</span>;
}

export function formatAge(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

export function Loading({ what = 'Loading' }: { what?: string }) {
  return (
    <div className="center">
      <div className="spinner">{what}…</div>
    </div>
  );
}

export function ErrorNotice({ message }: { message: string }) {
  return <div className="notice error">{message}</div>;
}
