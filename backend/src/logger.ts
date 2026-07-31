import pino from 'pino';

let transport: pino.TransportSingleOptions | undefined;
if (process.env.NODE_ENV !== 'production') {
  try {
    require.resolve('pino-pretty');
    transport = { target: 'pino-pretty', options: { colorize: true } };
  } catch {
    // pino-pretty not installed; fall back to JSON logs.
    transport = undefined;
  }
}

export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport,
});
