import { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from './api';
import type { MetricsResponse } from './types';

const RANGES = [
  { label: '1h', v: 3600 },
  { label: '6h', v: 21600 },
  { label: '24h', v: 86400 },
];

function fmtTime(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function MetricsPanel({
  envId,
  scope,
  namespace,
  name,
}: {
  envId: string;
  scope: 'pod' | 'node' | 'cluster';
  namespace?: string;
  name?: string;
}) {
  const [data, setData] = useState<MetricsResponse | null>(null);
  const [range, setRange] = useState(3600);

  useEffect(() => {
    let cancelled = false;
    api
      .metrics(envId, scope, { namespace, name, range })
      .then((r) => !cancelled && setData(r))
      .catch(() => !cancelled && setData({ available: false, reason: 'Failed to load metrics', rangeSeconds: range, series: [] }));
    return () => {
      cancelled = true;
    };
  }, [envId, scope, namespace, name, range]);

  if (data && !data.available) {
    return (
      <>
        <h2>Metrics</h2>
        <div className="notice info">{data.reason || 'Metrics not available.'} Set PROMETHEUS_URL to enable charts.</div>
      </>
    );
  }

  const cpu = data?.series.find((s) => s.name === 'CPU');
  const mem = data?.series.find((s) => s.name === 'Memory');

  return (
    <>
      <h2>Metrics</h2>
      <div className="toolbar">
        {RANGES.map((r) => (
          <button
            key={r.v}
            className={r.v === range ? '' : 'secondary'}
            onClick={() => setRange(r.v)}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div className="panel">
          <div className="ec-metric-label">CPU (cores)</div>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={(cpu?.points ?? []).map((p) => ({ t: p.t, v: p.v }))}>
              <CartesianGrid stroke="var(--fn-stroke)" vertical={false} />
              <XAxis dataKey="t" tickFormatter={fmtTime} tick={{ fontSize: 11 }} minTickGap={40} />
              <YAxis tick={{ fontSize: 11 }} width={40} />
              <Tooltip labelFormatter={(t) => fmtTime(Number(t))} formatter={(v: number) => v.toFixed(3)} />
              <Line type="monotone" dataKey="v" stroke="var(--fn-blue-500)" dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="panel">
          <div className="ec-metric-label">Memory (MiB)</div>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={(mem?.points ?? []).map((p) => ({ t: p.t, v: p.v / (1024 * 1024) }))}>
              <CartesianGrid stroke="var(--fn-stroke)" vertical={false} />
              <XAxis dataKey="t" tickFormatter={fmtTime} tick={{ fontSize: 11 }} minTickGap={40} />
              <YAxis tick={{ fontSize: 11 }} width={48} />
              <Tooltip labelFormatter={(t) => fmtTime(Number(t))} formatter={(v: number) => `${v.toFixed(0)} MiB`} />
              <Line type="monotone" dataKey="v" stroke="var(--fn-mint-500)" dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </>
  );
}
