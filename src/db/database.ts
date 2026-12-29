import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  CachedFxRate,
  CurrencyCode,
  EnrichmentJob,
  ExpenseRecord,
} from '../types/schema';
import { CURRENCIES } from '../types/schema';

export class TravelLedgerDB extends Dexie {
  expenses!: Table<ExpenseRecord, string>;
  enrichmentJobs!: Table<EnrichmentJob, number>;
  fxRates!: Table<CachedFxRate, CurrencyCode>;
  settings!: Table<AppSettings, 'singleton'>;

  constructor() {
    super('TravelQuickLedgerDB');
    this.version(1).stores({
      expenses: 'id, status, currency, createdAt, updatedAt, mergedIntoId, enrichmentStatus',
      enrichmentJobs: '++id, expenseId, type, status, [expenseId+type], createdAt',
      fxRates: 'currency, fetchedAt',
      settings: 'id',
    });
  }
}

export const db = new TravelLedgerDB();

const DEFAULT_SETTINGS: AppSettings = {
  id: 'singleton',
  lastCurrency: 'JPY',
  activeTripId: 'default-trip',
  activeTripStopTitle: '',
  updatedAt: Date.now(),
};

/** Ensure default settings & fallback FX rates exist in IndexedDB */
export async function initializeDatabase(): Promise<AppSettings> {
  const existing = await db.settings.get('singleton');
  const settings = existing ?? DEFAULT_SETTINGS;
  if (!existing) {
    await db.settings.put(DEFAULT_SETTINGS);
  }

  const rateCount = await db.fxRates.count();
  if (rateCount === 0) {
    const now = Date.now();
    await db.fxRates.bulkPut(
      CURRENCIES.map((c) => ({
        currency: c.code,
        rateToTwd: c.defaultRateToTwd,
        fetchedAt: now,
        source: 'fallback' as const,
      }))
    );
  }

  return settings;
}

export async function updateAppSettings(
  patch: Partial<Omit<AppSettings, 'id'>>
): Promise<AppSettings> {
  const current = (await db.settings.get('singleton')) ?? DEFAULT_SETTINGS;
  const next: AppSettings = {
    ...current,
    ...patch,
    id: 'singleton',
    updatedAt: Date.now(),
  };
  await db.settings.put(next);
  return next;
}
