import { config } from '../config';
import { logger } from '../logger';

export interface Series {
  name: string;
  unit: string;
  points: { t: number; v: number }[];
}

export interface MetricsResponse {
  available: boolean;
  reason?: string;
  rangeSeconds: number;
  series: Series[];
}

interface PromResult {
  status: string;
  data?: { result?: { metric: Record<string, string>; values: [number, string][] }[] };
}

async function queryRange(
  query: string,
  start: number,
  end: number,
  step: number,
): Promise<{ t: number; v: number }[]> {
  const url = new URL(`${config.prometheusUrl}/api/v1/query_range`);
  url.searchParams.set('query', query);
  url.searchParams.set('start', String(start));
  url.searchParams.set('end', String(end));
  url.searchParams.set('step', String(step));

  const headers: Record<string, string> = {};
  if (config.prometheusBearer) headers.Authorization = `Bearer ${config.prometheusBearer}`;

  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Prometheus ${res.status}`);
  const body = (await res.json()) as PromResult;
  const points: { t: number; v: number }[] = [];
  for (const r of body.data?.result ?? []) {
    for (const [t, v] of r.values) {
      points.push({ t: t * 1000, v: Number(v) });
    }
  }
  // If multiple series returned, sum by timestamp.
  const byT = new Map<number, number>();
  for (const p of points) byT.set(p.t, (byT.get(p.t) ?? 0) + p.v);
  return Array.from(byT.entries())
    .map(([t, v]) => ({ t, v }))
    .sort((a, b) => a.t - b.t);
}

function selectorFor(scope: string, namespace?: string, name?: string): string {
  if (scope === 'pod') return `namespace="${namespace}",pod="${name}",container!="",container!="POD"`;
  if (scope === 'node') return `node="${name}"`;
  return `container!="",container!="POD"`; // cluster
}

/**
 * CPU (cores) and memory (bytes) time-series for a pod / node / cluster scope.
 * Returns { available: false } when Prometheus is not configured.
 */
export async function scopeMetrics(
  scope: 'pod' | 'node' | 'cluster',
  namespace: string | undefined,
  name: string | undefined,
  rangeSeconds: number,
): Promise<MetricsResponse> {
  if (!config.prometheusUrl) {
    return { available: false, reason: 'Prometheus is not configured', rangeSeconds, series: [] };
  }

  const end = Math.floor(Date.now() / 1000);
  const start = end - rangeSeconds;
  const step = Math.max(15, Math.floor(rangeSeconds / 120));
  const sel = selectorFor(scope, namespace, name);

  const cpuQuery =
    scope === 'node'
      ? `sum(rate(node_cpu_seconds_total{mode!="idle",${sel}}[5m]))`
      : `sum(rate(container_cpu_usage_seconds_total{${sel}}[5m]))`;
  const memQuery =
    scope === 'node'
      ? `node_memory_MemTotal_bytes{${sel}} - node_memory_MemAvailable_bytes{${sel}}`
      : `sum(container_memory_working_set_bytes{${sel}})`;

  try {
    const [cpu, mem] = await Promise.all([
      queryRange(cpuQuery, start, end, step),
      queryRange(memQuery, start, end, step),
    ]);
    return {
      available: true,
      rangeSeconds,
      series: [
        { name: 'CPU', unit: 'cores', points: cpu },
        { name: 'Memory', unit: 'bytes', points: mem },
      ],
    };
  } catch (err) {
    logger.warn({ err }, 'Prometheus query failed');
    return {
      available: false,
      reason: `Prometheus query failed: ${(err as Error).message}`,
      rangeSeconds,
      series: [],
    };
  }
}
