import { db, updateAppSettings } from '../db/database';
import type { CurrencyCode, EnrichmentJob, ExpenseRecord } from '../types/schema';
import { CURRENCIES } from '../types/schema';

const FX_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
let isQueueRunning = false;

export interface EnrichmentSummary {
  processed: number;
  succeeded: number;
  failed: number;
}

/** Fetch latest FX rates relative to TWD using free keyless open.er-api.com */
export async function refreshFxRatesOnline(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;

  const existingJpy = await db.fxRates.get('JPY');
  if (
    existingJpy &&
    existingJpy.source === 'live' &&
    Date.now() - existingJpy.fetchedAt < FX_CACHE_TTL_MS
  ) {
    return true;
  }

  try {
    const res = await fetch('https://open.er-api.com/v6/latest/TWD');
    if (!res.ok) return false;
    const data = (await res.json()) as {
      result?: string;
      rates?: Record<string, number>;
    };
    if (data.result !== 'success' || !data.rates) return false;

    const now = Date.now();
    const updates = CURRENCIES.map((meta) => {
      if (meta.code === 'TWD') {
        return {
          currency: 'TWD' as CurrencyCode,
          rateToTwd: 1,
          fetchedAt: now,
          source: 'live' as const,
        };
      }
      const perOneTwd = data.rates?.[meta.code];
      const rateToTwd =
        perOneTwd && perOneTwd > 0
          ? Number((1 / perOneTwd).toFixed(5))
          : meta.defaultRateToTwd;
      return {
        currency: meta.code,
        rateToTwd,
        fetchedAt: now,
        source: perOneTwd ? ('live' as const) : ('fallback' as const),
      };
    });

    await db.fxRates.bulkPut(updates);
    return true;
  } catch {
    return false;
  }
}

/** Reverse geocode coordinates via OpenStreetMap Nominatim */
async function reverseGeocode(
  lat: number,
  lng: number
): Promise<{ placeName: string; areaName?: string } | null> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
    lat
  )}&lon=${encodeURIComponent(lng)}&zoom=17&accept-language=zh-TW,zh,en`;

  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
    },
  });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    name?: string;
    display_name?: string;
    address?: {
      amenity?: string;
      shop?: string;
      tourism?: string;
      building?: string;
      road?: string;
      neighbourhood?: string;
      suburb?: string;
      city_district?: string;
      city?: string;
      town?: string;
      county?: string;
      state?: string;
    };
  };

  const addr = data.address ?? {};
  const primary =
    data.name ||
    addr.shop ||
    addr.amenity ||
    addr.tourism ||
    addr.building ||
    addr.road ||
    addr.neighbourhood ||
    addr.suburb;

  const area =
    addr.city_district || addr.suburb || addr.city || addr.town || addr.county || addr.state;

  const placeName = primary
    ? area && !primary.includes(area)
      ? `${primary} · ${area}`
      : primary
    : data.display_name?.split(',').slice(0, 2).join(' · ').trim();

  if (!placeName) return null;
  return { placeName, areaName: area };
}

async function recalculateExpenseEnrichmentStatus(expenseId: string): Promise<void> {
  const jobs = await db.enrichmentJobs.where('expenseId').equals(expenseId).toArray();
  const hasPending = jobs.some((j) => j.status === 'pending' || j.status === 'running');
  const hasDone = jobs.some((j) => j.status === 'done');

  const status: ExpenseRecord['enrichmentStatus'] = hasPending
    ? hasDone
      ? 'partial'
      : 'pending'
    : 'complete';

  await db.expenses.update(expenseId, { enrichmentStatus: status });
}

async function processSingleJob(job: EnrichmentJob): Promise<boolean> {
  if (!job.id) return false;
  const expense = await db.expenses.get(job.expenseId);
  if (!expense) {
    await db.enrichmentJobs.update(job.id, { status: 'done', updatedAt: Date.now() });
    return true;
  }

  await db.enrichmentJobs.update(job.id, {
    status: 'running',
    attempts: job.attempts + 1,
    updatedAt: Date.now(),
  });

  try {
    if (job.type === 'fx_rate') {
      const ok = await refreshFxRatesOnline();
      if (!ok) throw new Error('FX rate API unavailable');
      const rateRow = await db.fxRates.get(expense.currency);
      if (rateRow) {
        await db.expenses.update(expense.id, {
          fxRateToTwd: rateRow.rateToTwd,
          twdEstimate: Math.round(expense.amount * rateRow.rateToTwd),
          fxRateSource: rateRow.source,
          updatedAt: Date.now(),
        });
      }
      await db.enrichmentJobs.update(job.id, {
        status: 'done',
        lastError: undefined,
        updatedAt: Date.now(),
      });
      await recalculateExpenseEnrichmentStatus(expense.id);
      return true;
    }

    if (job.type === 'reverse_geocode') {
      const { lat, lng, source } = expense.context.location;
      if (lat === undefined || lng === undefined || source === 'manual') {
        await db.enrichmentJobs.update(job.id, { status: 'done', updatedAt: Date.now() });
        await recalculateExpenseEnrichmentStatus(expense.id);
        return true;
      }

      const geo = await reverseGeocode(lat, lng);
      if (!geo) throw new Error('No place label returned');

      // Re-read to avoid race condition with user edits; NEVER overwrite userEditedTitle!
      const fresh = await db.expenses.get(expense.id);
      if (fresh && fresh.context.location.source !== 'manual') {
        const nextLocation = {
          ...fresh.context.location,
          resolvedPlaceName: geo.placeName,
          areaName: geo.areaName,
        };
        const patch: Partial<ExpenseRecord> = {
          context: {
            ...fresh.context,
            location: nextLocation,
          },
          updatedAt: Date.now(),
        };
        // Respect invariant: NEVER overwrite user-edited finalTitle
        await db.expenses.update(expense.id, patch);
        await updateAppSettings({ lastKnownPlaceName: geo.placeName });
      }

      await db.enrichmentJobs.update(job.id, {
        status: 'done',
        lastError: undefined,
        updatedAt: Date.now(),
      });
      await recalculateExpenseEnrichmentStatus(expense.id);
      return true;
    }

    return false;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const nextStatus = job.attempts + 1 >= 3 ? 'failed' : 'pending';
    await db.enrichmentJobs.update(job.id, {
      status: nextStatus,
      lastError: message,
      updatedAt: Date.now(),
    });
    await recalculateExpenseEnrichmentStatus(expense.id);
    return false;
  }
}

/**
 * Process all pending enrichment jobs sequentially when online.
 * Adds a polite delay between Nominatim calls to respect rate limits.
 */
export async function runEnrichmentQueue(): Promise<EnrichmentSummary> {
  if (isQueueRunning) return { processed: 0, succeeded: 0, failed: 0 };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { processed: 0, succeeded: 0, failed: 0 };
  }

  isQueueRunning = true;
  const summary: EnrichmentSummary = { processed: 0, succeeded: 0, failed: 0 };

  try {
    // Opportunistically refresh FX cache in background
    void refreshFxRatesOnline();

    const pendingJobs = await db.enrichmentJobs
      .where('status')
      .equals('pending')
      .sortBy('createdAt');

    for (const job of pendingJobs) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) break;
      summary.processed += 1;
      const ok = await processSingleJob(job);
      if (ok) summary.succeeded += 1;
      else summary.failed += 1;

      if (job.type === 'reverse_geocode') {
        await new Promise((r) => window.setTimeout(r, 1100));
      }
    }
  } finally {
    isQueueRunning = false;
  }

  return summary;
}

/** Retry previously failed jobs when user taps manual sync */
export async function retryFailedEnrichmentJobs(): Promise<EnrichmentSummary> {
  const failed = await db.enrichmentJobs.where('status').equals('failed').toArray();
  const now = Date.now();
  for (const job of failed) {
    if (job.id) {
      await db.enrichmentJobs.update(job.id, {
        status: 'pending',
        attempts: 0,
        updatedAt: now,
      });
    }
  }
  return runEnrichmentQueue();
}
