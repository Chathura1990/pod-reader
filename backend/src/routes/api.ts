import { Router } from 'express';
import { z } from 'zod';
import { audit, recentAudit } from '../audit';
import { can, canAccessTier } from '../auth/rbac';
import { requireAuth } from '../auth/session';
import { config } from '../config';
import {
  environmentHealth,
  listConfigMaps,
  listPods,
  listSecretKeys,
  podDetail,
  podLogs,
  streamPodLogs,
  workloadSpecs,
} from '../services/clusterService';
import { listCRDs, listCustomResources } from '../services/crdService';
import { listEvents, recentActivity } from '../services/eventsService';
import { listHelmReleases } from '../services/helmService';
import { scopeMetrics } from '../services/metricsService';
import { listNamespaces } from '../services/namespaceService';
import { listNetwork } from '../services/networkService';
import { listNodes, nodeDetail } from '../services/nodesService';
import { listPolicies } from '../services/policyService';
import { listRbac } from '../services/rbacService';
import { listStorage } from '../services/storageService';
import { listWorkloads, workloadDetail } from '../services/workloadsService';
import type { AuthenticatedUser } from '../types';
import { resolveEnv } from './_env';

export const apiRouter = Router();
apiRouter.use(requireAuth);

// List the clusters discovered for this session (with live health).
apiRouter.get('/environments', async (req, res) => {
  const user = req.user as AuthenticatedUser;
  const visible = (req.session?.environments ?? []).filter((e) =>
    canAccessTier(user, e.tier),
  );
  const creds = req.session?.creds;
  const health = await Promise.all(
    visible.map((e) => environmentHealth(e, config.statusCacheTtlSeconds, creds)),
  );
  res.json({ environments: health });
});

apiRouter.get('/environments/:envId/health', async (req, res) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  res.json(await environmentHealth(env, config.statusCacheTtlSeconds, req.session?.creds));
});

// Estate-wide recent activity across all clusters the user can see.
apiRouter.get('/events/recent', async (req, res, next) => {
  const user = req.user as AuthenticatedUser;
  const visible = (req.session?.environments ?? []).filter((e) =>
    canAccessTier(user, e.tier),
  );
  try {
    const events = await recentActivity(visible, req.session?.creds);
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/events', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  const namespace = req.query.namespace as string | undefined;
  try {
    const events = await listEvents(env, namespace, req.session?.creds);
    audit(req.user, 'view_events', 'allow', { environment: env.id, sourceIp: req.ip });
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

// Cheap cluster list (no health) — for the command palette / quick nav.
apiRouter.get('/clusters', (req, res) => {
  const user = req.user as AuthenticatedUser;
  const clusters = (req.session?.environments ?? [])
    .filter((e) => canAccessTier(user, e.tier))
    .map((e) => ({ id: e.id, name: e.name, region: e.region, tier: e.tier }));
  res.json({ clusters });
});

apiRouter.get('/environments/:envId/nodes', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  try {
    const nodes = await listNodes(env, req.session?.creds);
    audit(req.user, 'view_nodes', 'allow', { environment: env.id, sourceIp: req.ip });
    res.json({ nodes });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/nodes/:name', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  try {
    const detail = await nodeDetail(env, req.params.name, req.session?.creds);
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/network', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  const namespace = req.query.namespace as string | undefined;
  try {
    const network = await listNetwork(env, namespace, req.session?.creds);
    audit(req.user, 'view_network', 'allow', { environment: env.id, sourceIp: req.ip });
    res.json(network);
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/metrics', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  const scope = (req.query.scope as 'pod' | 'node' | 'cluster') || 'cluster';
  const rangeSeconds = Math.min(Math.max(Number(req.query.range) || 3600, 300), 86400);
  try {
    const metrics = await scopeMetrics(
      scope,
      req.query.namespace as string | undefined,
      req.query.name as string | undefined,
      rangeSeconds,
    );
    res.json(metrics);
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/storage', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  try {
    const storage = await listStorage(env, req.query.namespace as string | undefined, req.session?.creds);
    audit(req.user, 'view_storage', 'allow', { environment: env.id, sourceIp: req.ip });
    res.json(storage);
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/policies', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  try {
    const policies = await listPolicies(env, req.query.namespace as string | undefined, req.session?.creds);
    audit(req.user, 'view_policies', 'allow', { environment: env.id, sourceIp: req.ip });
    res.json(policies);
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/rbac', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  const user = req.user as AuthenticatedUser;
  if (!can(user, 'admin')) {
    audit(user, 'view_rbac', 'deny', { environment: env.id });
    res.status(403).json({ error: 'RBAC viewer is available to devops only' });
    return;
  }
  try {
    const rbac = await listRbac(env, req.session?.creds);
    audit(user, 'view_rbac', 'allow', { environment: env.id, sourceIp: req.ip });
    res.json(rbac);
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/helm', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  try {
    const releases = await listHelmReleases(env, req.query.namespace as string | undefined, req.session?.creds);
    audit(req.user, 'view_helm', 'allow', { environment: env.id, sourceIp: req.ip });
    res.json({ releases });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/crds', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  try {
    const crds = await listCRDs(env, req.session?.creds);
    audit(req.user, 'view_crds', 'allow', { environment: env.id, sourceIp: req.ip });
    res.json({ crds });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/crds/:group/:version/:plural', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  const namespaced = req.query.namespaced === 'true';
  try {
    const items = await listCustomResources(
      env,
      req.params.group === '_' ? '' : req.params.group,
      req.params.version,
      req.params.plural,
      namespaced,
      req.query.namespace as string | undefined,
      req.session?.creds,
    );
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/workloads', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  const namespace = req.query.namespace as string | undefined;
  try {
    const workloads = await listWorkloads(env, namespace, req.session?.creds);
    audit(req.user, 'view_workloads', 'allow', { environment: env.id, sourceIp: req.ip });
    res.json({ workloads });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/workloads/:kind/:namespace/:name', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  try {
    const detail = await workloadDetail(
      env,
      req.params.kind,
      req.params.namespace,
      req.params.name,
      req.session?.creds,
    );
    audit(req.user, 'view_workloads', 'allow', {
      environment: env.id,
      target: `${req.params.kind}/${req.params.namespace}/${req.params.name}`,
      sourceIp: req.ip,
    });
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/namespaces', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  try {
    const namespaces = await listNamespaces(env, req.session?.creds);
    res.json({ namespaces });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/pods', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  const namespace = req.query.namespace as string | undefined;
  try {
    const pods = await listPods(env, namespace, config.statusCacheTtlSeconds, req.session?.creds);
    audit(req.user, 'view_pod', 'allow', { environment: env.id, sourceIp: req.ip });
    res.json({ pods });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/pods/:namespace/:name', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  try {
    const detail = await podDetail(env, req.params.namespace, req.params.name, req.session?.creds);
    audit(req.user, 'view_pod', 'allow', {
      environment: env.id,
      target: `${req.params.namespace}/${req.params.name}`,
      sourceIp: req.ip,
    });
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/environments/:envId/config', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  const user = req.user as AuthenticatedUser;
  if (!can(user, 'read_config')) {
    audit(user, 'read_config', 'deny', { environment: env.id });
    res.status(403).json({ error: 'Not permitted to read config' });
    return;
  }
  // Blank/all => scan every namespace so the page isn't empty by default.
  const namespace = (req.query.namespace as string) || 'all';
  const creds = req.session?.creds;

  // Tolerate a denied section (e.g. no Secrets permission) — return what we can.
  const [cmR, secR, wlR] = await Promise.allSettled([
    listConfigMaps(env, namespace, creds),
    listSecretKeys(env, namespace, creds),
    workloadSpecs(env, namespace, creds),
  ]);

  const errors: string[] = [];
  const reason = (r: PromiseRejectedResult, what: string) => {
    errors.push(`${what}: ${(r.reason as Error)?.message ?? 'failed'}`);
    return [] as never[];
  };

  const configMaps = cmR.status === 'fulfilled' ? cmR.value : reason(cmR, 'ConfigMaps');
  const secrets = secR.status === 'fulfilled' ? secR.value : reason(secR, 'Secrets');
  const workloads = wlR.status === 'fulfilled' ? wlR.value : reason(wlR, 'Workloads');

  // If everything failed it's a real access/connectivity problem — surface it.
  if (cmR.status === 'rejected' && secR.status === 'rejected' && wlR.status === 'rejected') {
    next(cmR.reason);
    return;
  }

  audit(user, 'read_config', 'allow', {
    environment: env.id,
    target: namespace,
    sourceIp: req.ip,
  });
  // Secrets: KEY NAMES ONLY, values never included.
  res.json({ namespace, configMaps, secrets, workloads, errors });
});

const logsQuery = z.object({
  container: z.string().optional(),
  previous: z.coerce.boolean().optional(),
  tailLines: z.coerce.number().int().positive().max(100000).optional(),
  sinceSeconds: z.coerce.number().int().positive().optional(),
  download: z.coerce.boolean().optional(),
});

apiRouter.get('/environments/:envId/pods/:namespace/:name/logs', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  const user = req.user as AuthenticatedUser;
  if (!can(user, 'download_logs')) {
    audit(user, 'download_logs', 'deny', { environment: env.id });
    res.status(403).json({ error: 'Not permitted to read logs' });
    return;
  }
  const parsed = logsQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid query', details: parsed.error.issues });
    return;
  }
  const { container, previous, tailLines, sinceSeconds, download } = parsed.data;
  try {
    const text = await podLogs(
      env,
      req.params.namespace,
      req.params.name,
      container,
      { previous, tailLines: tailLines ?? 5000, sinceSeconds },
      req.session?.creds,
    );
    audit(user, 'download_logs', 'allow', {
      environment: env.id,
      target: `${req.params.namespace}/${req.params.name}${container ? ':' + container : ''}`,
      sourceIp: req.ip,
    });
    if (download) {
      const fname = `${env.id}_${req.params.namespace}_${req.params.name}${
        container ? '_' + container : ''
      }.log`;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      res.send(text);
    } else {
      res.json({ logs: text });
    }
  } catch (err) {
    next(err);
  }
});

// Live log tailing (follow). Streams raw text until the client disconnects.
apiRouter.get('/environments/:envId/pods/:namespace/:name/logs/stream', async (req, res, next) => {
  const env = resolveEnv(req, res);
  if (!env) return;
  const user = req.user as AuthenticatedUser;
  if (!can(user, 'download_logs')) {
    res.status(403).json({ error: 'Not permitted to read logs' });
    return;
  }
  const container = (req.query.container as string) || undefined;
  const tailLines = Math.min(Number(req.query.tailLines) || 200, 5000);

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let handle: { abort: () => void } | undefined;
  try {
    handle = await streamPodLogs(
      env,
      req.params.namespace,
      req.params.name,
      container,
      res,
      { tailLines },
      req.session?.creds,
    );
    audit(user, 'stream_logs', 'allow', {
      environment: env.id,
      target: `${req.params.namespace}/${req.params.name}${container ? ':' + container : ''}`,
      sourceIp: req.ip,
    });
    req.on('close', () => handle?.abort());
  } catch (err) {
    handle?.abort();
    next(err);
  }
});

// Audit log (devops only).
apiRouter.get('/audit', (req, res) => {
  const user = req.user as AuthenticatedUser;
  if (!can(user, 'admin')) {
    res.status(403).json({ error: 'Admin only' });
    return;
  }
  res.json({ events: recentAudit(300) });
});
