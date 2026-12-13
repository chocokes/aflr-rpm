import type { Config, Context } from '@netlify/functions';
import { handleTtsRequest } from './lib/tts.ts';

export default async (request: Request, context: Context) =>
  handleTtsRequest(request, { env: process.env, clientIp: context.ip });

export const config: Config = {
  path: ['/api/kyle-tts', '/api/kyle-tts/status'],
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
