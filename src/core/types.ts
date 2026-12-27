/** Gemeinsame Datentypen. Diese Datei beschreibt, WAS LagerPilot kennt. */

export type Unit = 'l' | 'ml' | 'cl' | 'kg' | 'g' | 'Stück';

export interface Article {
  id: string;
  brand: string;
  name: string;
  manufacturer?: string;
  ean?: string;
  size?: number | null;
  unit?: Unit | null;
  packaging?: string;
  /** Art der Verpackungseinheit, z. B. "Karton" */
  packType?: string;
  /** Stück pro Karton. null = unbekannt -> die App fragt nach. */
  unitsPerPack?: number | null;
  group?: string;
  block?: string;
  aisle?: string;
  shelfPos?: string;
  shelfOrder?: number | null;
  maxShelf?: number | null;
  aliases: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export type RolliKind = 'regular' | 'promo' | 'reserve' | 'season' | 'other';
export const ROLLI_KINDS: Record<RolliKind, string> = {
  regular: 'Reguläre Restanten',
  promo: 'Werbewarenreste',
  reserve: 'Bewusste Reserve',
  season: 'Saisonware',
  other: 'Sonstige Ware',
};

export interface Rolli {
  id: string;
  number: number;
  label: string;
  group: string;
  location: string;
  kind: RolliKind;
  notes: string;
  status: 'open' | 'progress' | 'done';
  /** Artikel-ID -> Stückzahl */
  items: Record<string, number>;
  /** Zeitpunkt der letzten VOLLSTÄNDIGEN Aufnahme */
  countedAt: string | null;
  countedBy: string | null;
  updatedAt: string;
  version: number;
  deletedAt: string | null;
}

export type RecordingMode = 'full' | 'add' | 'correct' | 'move' | 'clear' | 'restore';
export const MODE_LABEL: Record<RecordingMode, string> = {
  full: 'Neu aufgenommen',
  add: 'Ergänzt',
  correct: 'Korrigiert',
  move: 'Verschoben',
  clear: 'Geleert',
  restore: 'Wiederhergestellt',
};

export interface Recording {
  id: string;
  rolliId: string;
  rolliNumber: number;
  mode: RecordingMode;
  /** genannte Mengen dieser Aufnahme */
  lines: Record<string, number>;
  /** kompletter Rolli-Inhalt danach */
  after: Record<string, number>;
  transcript: string;
  durationSec: number;
  createdAt: string;
  by: string;
}

export interface OpenPosition {
  id: string;
  rolliId: string;
  mode: 'full' | 'add' | 'correct';
  raw: string;
  qty: number | null;
  /** true: qty zählt Verpackungen, deren Inhalt unbekannt ist */
  packs: boolean;
  /** lose Stücke zusätzlich zu den Verpackungen */
  extra: number;
  candidates: string[];
  createdAt: string;
  by: string;
}

export interface RunSnapshot {
  rollis: number;
  units: number;
  articles: number;
  byArticle: Record<string, number>;
  byGroup: Record<string, number>;
}

/** Vollständiger Zähldurchgang: nur diese werden miteinander verglichen. */
export interface CountRun {
  id: string;
  /** '' = alle Rollis, sonst Warengruppe */
  scope: string;
  startedAt: string;
  startedBy: string;
  completedAt: string | null;
  snapshot: RunSnapshot | null;
}

export interface CheckLine {
  articleId: string;
  stock: number;
  /** null = noch nicht gezählt (ist NICHT 0) */
  shelf: number | null;
  extra: number | null;
  system: number | null;
  done: boolean;
}

export interface StockCheck {
  id: string;
  title: string;
  startedAt: string;
  by: string;
  completedAt: string | null;
  lines: Record<string, CheckLine>;
}

export interface Settings {
  freshDays: number;
  staleDays: number;
  startRollis: number;
  targetRollis: number;
  startUnits: number | null;
  targetUnits: number | null;
  /** bekannte Hörfehler, z. B. "alwi" -> "albi" */
  corrections: { from: string; to: string }[];
}

export interface AppData {
  articles: Record<string, Article>;
  rollis: Record<string, Rolli>;
  recordings: Recording[];
  open: Record<string, OpenPosition>;
  runs: Record<string, CountRun>;
  checks: Record<string, StockCheck>;
  settings: Settings;
}

export const DEFAULT_SETTINGS: Settings = {
  freshDays: 3,
  staleDays: 7,
  startRollis: 20,
  targetRollis: 10,
  startUnits: null,
  targetUnits: null,
  corrections: [
    { from: 'alwi', to: 'albi' },
    { from: 'albio', to: 'albi' },
    { from: 'kronbacher', to: 'krombacher' },
  ],
};

export const emptyData = (): AppData => ({
  articles: {},
  rollis: {},
  recordings: [],
  open: {},
  runs: {},
  checks: {},
  settings: structuredClone(DEFAULT_SETTINGS),
});

export const uid = (): string => crypto.randomUUID();
export const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);
