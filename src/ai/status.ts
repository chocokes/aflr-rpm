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

export const TUTOR_MODE_LABEL: Record<KyleMode, string> = {
  idle: 'HIMMEL Ready',
  'online-groq': 'HIMMEL Online — Groq',
  'online-gemini': 'HIMMEL Online — Gemini',
  'online-other': 'HIMMEL Online — Other Provider',
  'offline-local': 'HIMMEL Offline — Local AI',
  switching: 'HIMMEL Switching Provider',
  'download-required': 'HIMMEL Model Download Required',
  unavailable: 'HIMMEL AI Temporarily Unavailable',
};

/** Who wrote an AI answer, for the labels beside it. */
export const PROVIDER_NAME: Record<string, string> = { groq: 'Groq', gemini: 'Gemini', other: 'other online provider', local: 'on-device AI' };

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
