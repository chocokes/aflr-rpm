import { useSyncExternalStore } from 'react';

export type KyleMode =
  | 'idle'
  | 'online-groq'
  | 'online-gemini'
  | 'online-other'
  | 'offline-local'
  | 'switching'
  | 'download-required'
  | 'unavailable';

export interface KyleStatus {
  mode: KyleMode;
  detail?: string;
  provider?: string;
  model?: string;
  updatedAt: number;
}

export const KYLE_MODE_LABEL: Record<KyleMode, string> = {
  idle: 'KYLE Ready',
  'online-groq': 'KYLE Online — Groq',
  'online-gemini': 'KYLE Online — Gemini',
  'online-other': 'KYLE Online — Other Provider',
  'offline-local': 'KYLE Offline — Local AI',
  switching: 'KYLE Switching Provider',
  'download-required': 'KYLE Model Download Required',
  unavailable: 'KYLE AI Temporarily Unavailable',
};

let status: KyleStatus = { mode: 'idle', updatedAt: Date.now() };
const listeners = new Set<() => void>();

export function setKyleStatus(next: Omit<KyleStatus, 'updatedAt'>) {
  status = { ...next, updatedAt: Date.now() };
  listeners.forEach((l) => l());
}

export function getKyleStatus(): KyleStatus {
  return status;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useKyleStatus(): KyleStatus {
  return useSyncExternalStore(subscribe, getKyleStatus, getKyleStatus);
}
