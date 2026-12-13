import type { Config, Context } from '@netlify/functions';
import { handleAiRequest } from './lib/gateway.ts';

export default async (request: Request, context: Context) =>
  handleAiRequest(request, { env: process.env, clientIp: context.ip });

export const config: Config = {
  path: ['/api/ai', '/api/ai/status'],
  // Netlify edge rate limit (in addition to the in-function limiter).
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
