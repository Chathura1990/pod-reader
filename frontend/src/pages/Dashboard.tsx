import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { ErrorNotice, Loading } from '../components';
import type { EnvironmentHealth, PodHealth, RecentActivityItem } from '../types';

const STATUS_LABEL: Record<PodHealth, string> = {
  healthy: 'Healthy',
  warning: 'Degraded',
  critical: 'Down',
  unknown: 'Unknown',
};

function timeAgo(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [envs, setEnvs] = useState<EnvironmentHealth[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [activity, setActivity] = useState<RecentActivityItem[] | null>(null);

  async function load() {
    setRefreshing(true);
    try {
      const r = await api.environments();
      setEnvs(r.environments);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadActivity = () =>
      api
        .recentActivity()
        .then((r) => {
          if (!cancelled) setActivity(r.events);
        })
        .catch(() => {
          if (!cancelled) setActivity([]);
        });
    loadActivity();
    const t = setInterval(loadActivity, 30000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  if (error && !envs) return <ErrorNotice message={error} />;
  if (!envs) return <Loading what="Discovering clusters" />;

  const totals = envs.reduce(
    (a, e) => ({
      total: a.total + e.pods.total,
      running: a.running + e.pods.running,
      unstable: a.unstable + e.pods.unstable,
      degraded: a.degraded + (e.health === 'warning' ? 1 : 0),
      down: a.down + (e.health === 'critical' || !e.reachable ? 1 : 0),
    }),
    { total: 0, running: 0, unstable: 0, degraded: 0, down: 0 },
  );
  const availability =
    totals.total > 0 ? Math.round((totals.running / totals.total) * 100) : 0;
  const regions = new Set(envs.map((e) => e.region)).size;

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Overview</div>
          <h1>Select a cluster</h1>
          <p className="sub" style={{ margin: 0 }}>
            EKS clusters discovered for your credentials — read status at a glance, then
            open one.
          </p>
        </div>
        <div className="head-actions">
          <button className="secondary" onClick={load} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : '↻ Refresh'}
          </button>
        </div>
      </div>

      <div className="kpis" style={{ marginTop: 20 }}>
        <div className="kpi">
          <div className="l">Clusters</div>
          <div className="n">{envs.length}</div>
          <div className="s">
            across {regions} region{regions === 1 ? '' : 's'}
          </div>
        </div>
        <div className="kpi">
          <div className="l">Pods running</div>
          <div className="n">
            {totals.running} <span style={{ color: 'var(--fn-text-muted)' }}>/ {totals.total}</span>
          </div>
          <div className="s">{availability}% availability</div>
        </div>
        <div className="kpi">
          <div className="l">Unstable pods</div>
          <div className="n" style={{ color: totals.unstable ? 'var(--fn-red-700)' : undefined }}>
            {totals.unstable}
          </div>
          <div className="s">{totals.unstable ? 'attention needed' : 'all steady'}</div>
        </div>
        <div className="kpi">
          <div className="l">Degraded</div>
          <div className="n" style={{ color: totals.degraded ? 'var(--fn-amber-700)' : undefined }}>
            {totals.degraded}
          </div>
          <div className="s">{totals.degraded ? 'partial capacity' : 'none'}</div>
        </div>
        <div className="kpi">
          <div className="l">Down / unreachable</div>
          <div className="n" style={{ color: totals.down ? 'var(--fn-red-700)' : undefined }}>
            {totals.down}
          </div>
          <div className="s">{totals.down ? 'needs action' : 'none'}</div>
        </div>
      </div>

      {envs.length === 0 && (
        <div className="notice info">
          No EKS clusters were found for these credentials. Check the credentials have
          <span className="mono"> eks:ListClusters</span> permission in the regions you
          expect, or widen <span className="mono">EKS_REGIONS</span> on the server.
        </div>
      )}

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {envs.map((e) => {
          const pct = e.pods.total > 0 ? Math.round((e.pods.running / e.pods.total) * 100) : 0;
          const statusLabel = !e.reachable ? 'Unreachable' : STATUS_LABEL[e.health];
          return (
            <Link key={e.id} to={`/env/${e.id}`} className={`card env-card top-${e.health}`}>
              <div className="ec-body">
                <div className="ec-head">
                  <div>
                    <div className="ec-name">{e.name}</div>
                    <div className="ec-meta">
                      {e.region} · {e.tier}
                    </div>
                  </div>
                  <span className={`status-badge ${e.health}`}>
                    <span className="sdot" />
                    {statusLabel}
                  </span>
                </div>

                {e.reachable ? (
                  <>
                    <div>
                      <div className="ec-running">
                        <span className="ec-metric-label">Pods running</span>
                        <span className="val">
                          {e.pods.running} / {e.pods.total}
                        </span>
                      </div>
                      <div className={`bar${e.pods.total === 0 ? ' empty' : ''}`}>
                        <div className="fill" style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    <div className="ec-grid">
                      <div className="cell">
                        <div className="ec-metric-label">Nodes ready</div>
                        <div className="v mono">
                          {e.nodes ? `${e.nodes.ready} / ${e.nodes.total}` : '—'}
                        </div>
                      </div>
                      <div className="cell">
                        <div className="ec-metric-label">Unstable pods</div>
                        <div
                          className="v mono"
                          style={{ color: e.pods.unstable ? 'var(--fn-red-700)' : undefined }}
                        >
                          {e.pods.unstable}
                        </div>
                      </div>
                      <div className="cell">
                        <div className="ec-metric-label">AWS account</div>
                        <div className="v mono">{e.accountId || '—'}</div>
                      </div>
                      <div className="cell">
                        <div className="ec-metric-label">Updated</div>
                        <div className="v">{timeAgo(e.lastRefreshed)}</div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="notice error" style={{ margin: 0 }}>
                    {e.error || 'Cluster unreachable'}
                  </div>
                )}
              </div>

              <div className="ec-foot">
                <span className="mono">{e.clusterName}</span>
                <span className="open">Open →</span>
              </div>
            </Link>
          );
        })}
      </div>

      {activity && activity.length > 0 && (
        <div className="activity">
          <div className="activity-head">
            <span className="t">Recent activity across environments</span>
            <span className="tag">last events</span>
          </div>
          {activity.map((a, i) => (
            <div
              key={`${a.envId}/${a.objectName}/${a.reason}/${a.lastSeen}/${i}`}
              className="activity-row"
              style={{ cursor: 'pointer' }}
              onClick={() => navigate(`/env/${a.envId}/events`)}
            >
              <span className="when">{a.lastSeen ? ago(a.lastSeen) : '—'}</span>
              <span className="env-tag">{a.envName}</span>
              <span>
                <span
                  className={
                    a.level === 'error' ? 'msg-error' : a.level === 'warn' ? 'msg-warn' : undefined
                  }
                >
                  {a.reason ? `${a.reason}: ` : ''}
                  {a.message}
                </span>
                <span className="obj mono">
                  {' '}
                  · {a.objectKind}/{a.objectName}
                </span>
              </span>
              <span className={`lvl ${a.level}`}>{a.level.toUpperCase()}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function ago(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
