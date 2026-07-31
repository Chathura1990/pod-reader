import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import pinoHttp from 'pino-http';
import { config } from './config';
import { logger } from './logger';
import { apiRouter } from './routes/api';
import { authRouter } from './routes/auth';

const app = express();
app.set('trust proxy', true);
app.use(pinoHttp({ logger }));
app.use(
  cors({
    origin: config.corsOrigin,
    credentials: true,
  }),
);
app.use(express.json());
app.use(cookieParser());

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    authMode: config.authMode,
    discovery: config.manualEnvironments.length > 0 ? 'manual' : 'auto',
    regions: config.eksRegions,
  });
});

app.use('/api/auth', authRouter);
app.use('/api', apiRouter);

// Central error handler — never leak stack traces or credentials, but surface
// the Kubernetes/AWS status and reason so the UI can explain what went wrong.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const e = err as {
    statusCode?: number;
    code?: number;
    body?: { message?: string; reason?: string };
    response?: { statusCode?: number; body?: { message?: string } };
    message?: string;
  };
  const k8sStatus = e?.statusCode ?? e?.code ?? e?.response?.statusCode;
  const k8sMessage = e?.body?.message ?? e?.response?.body?.message;
  const message = k8sMessage || (err instanceof Error ? err.message : 'Internal error');
  logger.error({ err }, 'Request failed');

  // Map cluster-side auth failures to a clear message.
  if (k8sStatus === 403) {
    res.status(403).json({
      error: 'Kubernetes RBAC denied this read',
      detail: message,
    });
    return;
  }
  if (k8sStatus === 401) {
    res.status(401).json({ error: 'Cluster authentication failed', detail: message });
    return;
  }
  res.status(502).json({ error: 'Upstream/cluster error', detail: message });
});

app.listen(config.port, () => {
  logger.info(
    {
      port: config.port,
      authMode: config.authMode,
      discovery: config.manualEnvironments.length > 0 ? 'manual' : 'auto',
      regions: config.eksRegions,
    },
    'Pod Reader backend listening',
  );
});
