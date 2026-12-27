/** Gemeinsamer Zustand der Oberfläche. */
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { AppData } from '../core/types.ts';
import type { Index } from '../core/matcher.ts';
import type { NewOp } from '../core/ops.ts';
import type { Sheet } from '../core/xlsx.ts';
import type { Store, StoreState } from '../data/store.ts';
import { recorder, type Purpose } from '../speech/recorder.ts';

export type Page = 'dashboard' | 'artikel' | 'aufnahme' | 'rollis' | 'suche' | 'kontrolle' | 'auswertungen' | 'einstellungen' | 'mehr';

/** Nur mit Supabase vorhanden */
export interface CloudInfo {
  market: string;
  role: 'admin' | 'deputy' | 'viewer';
  members(): Promise<{ id: string; name: string; role: string; self: boolean }[]>;
  setRole(id: string, role: string): Promise<void>;
  remove(id: string): Promise<void>;
  invites(): Promise<{ email: string; name: string; role: string }[]>;
  invite(email: string, name: string, role: string): Promise<void>;
  uninvite(email: string): Promise<void>;
  log(): Promise<{ at: string; by: string; kind: string }[]>;
  signOut(): Promise<void>;
}
export interface Prefs {
  theme: 'auto' | 'light' | 'dark';
  voiceReplies: boolean;
  voiceDialog: boolean;
  engine: 'auto' | 'browser' | 'keyboard';
}
export interface Ctx {
  store: Store;
  st: StoreState;
  d: AppData;
  ix: Index;
  canWrite: boolean;
  isAdmin: boolean;
  cloud: CloudInfo | null;
  prefs: Prefs;
  setPrefs(p: Partial<Prefs>): void;
  page: Page;
  param: string | null;
  go(p: Page, param?: string | null): void;
  toast(msg: string, tone?: 'ok' | 'bad', undo?: () => void): void;
  /** Änderung ausführen; zeigt Fehler verständlich an. true = auf dem Gerät gesichert */
  run(op: NewOp, done?: string): Promise<boolean>;
  save(sheets: Sheet[], name: string): Promise<void>;
  saveJson(data: unknown, name: string): Promise<void>;
  record(p: Purpose, meta?: Record<string, unknown>, first?: string): void;
  exitDemo: (() => void) | null;
}
export const C = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(C);
export const useRec = () => useSyncExternalStore(recorder.subscribe, recorder.get);
