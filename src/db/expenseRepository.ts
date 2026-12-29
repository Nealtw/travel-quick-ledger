import { db, initializeDatabase, updateAppSettings } from './database';
import { buildContextSnapshot } from '../services/contextCapture';
import type {
  CurrencyCode,
  EnrichmentJob,
  ExpenseRecord,
  MergedSubItem,
} from '../types/schema';
import { CURRENCY_MAP, DEFAULT_NOTE_CHIPS } from '../types/schema';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `exp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export interface CreateQuickExpenseInput {
  amount: number;
  currency: CurrencyCode;
  rawNote: string;
  category?: string;
  paymentMethod?: string;
}

/**
 * Immediately saves a draft expense to local IndexedDB without waiting for network or GPS.
 * Also queues background enrichment jobs (reverse geocode / FX rate) and updates ±10 min nearbyRefs.
 */
export async function createQuickExpense(
  input: CreateQuickExpenseInput
): Promise<ExpenseRecord> {
  const settings = await initializeDatabase();
  const now = Date.now();
  const id = generateId();

  const cachedFx = await db.fxRates.get(input.currency);
  const fallbackRate = CURRENCY_MAP[input.currency].defaultRateToTwd;
  const rateToTwd =
    input.currency === 'TWD' ? 1 : cachedFx?.rateToTwd ?? fallbackRate;
  const twdEstimate = Math.round(input.amount * rateToTwd);

  const fxAgeMs = cachedFx ? now - cachedFx.fetchedAt : Infinity;
  const needsFxEnrichment =
    input.currency !== 'TWD' &&
    (!cachedFx || cachedFx.source === 'fallback' || fxAgeMs > 12 * 60 * 60 * 1000);

  const context = await buildContextSnapshot(now, settings, id);

  const needsGeocodeEnrichment =
    context.location.lat !== undefined &&
    context.location.lng !== undefined &&
    !context.location.resolvedPlaceName;

  const jobsToQueue: Omit<EnrichmentJob, 'id'>[] = [];
  if (needsGeocodeEnrichment) {
    jobsToQueue.push({
      expenseId: id,
      type: 'reverse_geocode',
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });
  }
  if (needsFxEnrichment) {
    jobsToQueue.push({
      expenseId: id,
      type: 'fx_rate',
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });
  }

  const record: ExpenseRecord = {
    id,
    status: 'draft',
    amount: input.amount,
    currency: input.currency,
    fxRateToTwd: rateToTwd,
    twdEstimate,
    fxRateSource:
      input.currency === 'TWD'
        ? 'live'
        : cachedFx?.source === 'live'
          ? 'cached'
          : 'fallback',
    rawNote: input.rawNote.trim(),
    category: input.category || undefined,
    paymentMethod: input.paymentMethod || undefined,
    context,
    enrichmentStatus: jobsToQueue.length > 0 ? 'pending' : 'complete',
    createdAt: now,
    updatedAt: now,
  };

  await db.transaction(
    'rw',
    db.expenses,
    db.enrichmentJobs,
    db.settings,
    async () => {
      await db.expenses.put(record);
      if (jobsToQueue.length > 0) {
        await db.enrichmentJobs.bulkAdd(jobsToQueue);
      }

      // Backfill reciprocal nearbyRefs on existing records within ±10 min
      for (const ref of context.nearbyRefs) {
        const neighbor = await db.expenses.get(ref.id);
        if (!neighbor) continue;
        const alreadyLinked = neighbor.context.nearbyRefs.some((r) => r.id === id);
        if (!alreadyLinked) {
          const nextRefs = [
            ...neighbor.context.nearbyRefs,
            {
              id,
              amount: record.amount,
              currency: record.currency,
              note: record.rawNote || '未填備註',
              createdAt: now,
              deltaMinutes: Math.round((now - neighbor.createdAt) / 60000),
            },
          ].slice(0, 6);
          await db.expenses.update(ref.id, {
            'context.nearbyRefs': nextRefs,
          } as Partial<ExpenseRecord>);
        }
      }
    }
  );

  await updateAppSettings({ lastCurrency: input.currency });
  return record;
}

export async function attachPhotoToExpense(
  expenseId: string,
  photoDataUrl: string
): Promise<void> {
  await db.expenses.update(expenseId, {
    photoDataUrl,
    updatedAt: Date.now(),
  });
}

export async function attachAudioToExpense(
  expenseId: string,
  audioDataUrl: string,
  audioDurationMs: number
): Promise<void> {
  await db.expenses.update(expenseId, {
    audioDataUrl,
    audioDurationMs,
    updatedAt: Date.now(),
  });
}

export async function updateExpenseDetails(
  expenseId: string,
  patch: {
    finalTitle?: string;
    rawNote?: string;
    amount?: number;
    currency?: CurrencyCode;
    category?: string;
    paymentMethod?: string;
    manualPlaceName?: string;
    status?: ExpenseRecord['status'];
  }
): Promise<void> {
  const existing = await db.expenses.get(expenseId);
  if (!existing) return;

  const updates: Partial<ExpenseRecord> = {
    updatedAt: Date.now(),
  };

  if (patch.finalTitle !== undefined) {
    updates.finalTitle = patch.finalTitle.trim();
    updates.userEditedTitle = patch.finalTitle.trim().length > 0;
  }
  if (patch.rawNote !== undefined) {
    updates.rawNote = patch.rawNote.trim();
  }
  if (patch.category !== undefined) {
    updates.category = patch.category || undefined;
  }
  if (patch.paymentMethod !== undefined) {
    updates.paymentMethod = patch.paymentMethod || undefined;
  }
  if (patch.status !== undefined) {
    updates.status = patch.status;
  }
  if (patch.amount !== undefined || patch.currency !== undefined) {
    const nextCurrency = patch.currency ?? existing.currency;
    const nextAmount = patch.amount ?? existing.amount;
    const rate =
      nextCurrency === 'TWD'
        ? 1
        : (await db.fxRates.get(nextCurrency))?.rateToTwd ??
          CURRENCY_MAP[nextCurrency].defaultRateToTwd;
    updates.currency = nextCurrency;
    updates.amount = nextAmount;
    updates.fxRateToTwd = rate;
    updates.twdEstimate = Math.round(nextAmount * rate);
  }
  if (patch.manualPlaceName !== undefined) {
    updates.context = {
      ...existing.context,
      location: {
        ...existing.context.location,
        source: 'manual',
        resolvedPlaceName: patch.manualPlaceName.trim() || undefined,
      },
    };
  }

  await db.expenses.update(expenseId, updates);
}

export async function markExpenseReviewed(expenseId: string): Promise<void> {
  await db.expenses.update(expenseId, {
    status: 'reviewed',
    updatedAt: Date.now(),
  });
}

export async function batchMarkReviewed(expenseIds: string[]): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.expenses, async () => {
    for (const id of expenseIds) {
      await db.expenses.update(id, { status: 'reviewed', updatedAt: now });
    }
  });
}

export async function deleteExpense(expenseId: string): Promise<void> {
  await db.transaction('rw', db.expenses, db.enrichmentJobs, async () => {
    await db.expenses.delete(expenseId);
    await db.enrichmentJobs.where('expenseId').equals(expenseId).delete();
  });
}

/**
 * Merge multiple split transactions (e.g., separate card swipes at the same store)
 * into a single consolidated ExpenseRecord while preserving all sub-items.
 */
export async function mergeExpenses(
  expenseIds: string[],
  customTitle?: string
): Promise<ExpenseRecord | null> {
  if (expenseIds.length < 2) return null;

  const records = (await db.expenses.bulkGet(expenseIds)).filter(
    (r): r is ExpenseRecord => Boolean(r && r.status !== 'merged')
  );
  if (records.length < 2) return null;

  records.sort((a, b) => a.createdAt - b.createdAt);
  const anchor = records[0];
  const allSameCurrency = records.every((r) => r.currency === anchor.currency);

  const subItems: MergedSubItem[] = [];
  for (const r of records) {
    if (r.mergedItems && r.mergedItems.length > 0) {
      subItems.push(...r.mergedItems);
    } else {
      subItems.push({
        originalId: r.id,
        amount: r.amount,
        currency: r.currency,
        twdEstimate: r.twdEstimate,
        note: r.finalTitle || r.rawNote || '未填備註',
        createdAt: r.createdAt,
      });
    }
  }

  const totalTwd = records.reduce((sum, r) => sum + (r.twdEstimate ?? 0), 0);
  const mergedCurrency: CurrencyCode = allSameCurrency ? anchor.currency : 'TWD';
  const mergedAmount = allSameCurrency
    ? Number(records.reduce((sum, r) => sum + r.amount, 0).toFixed(2))
    : totalTwd;

  const combinedNotes = Array.from(
    new Set(records.map((r) => r.finalTitle || r.rawNote).filter(Boolean))
  ).join(' + ');

  const now = Date.now();
  const mergedId = generateId();
  const firstPhoto = records.find((r) => r.photoDataUrl)?.photoDataUrl;
  const firstAudio = records.find((r) => r.audioDataUrl);

  const mergedRecord: ExpenseRecord = {
    id: mergedId,
    status: 'reviewed',
    amount: mergedAmount,
    currency: mergedCurrency,
    fxRateToTwd: allSameCurrency ? anchor.fxRateToTwd : 1,
    twdEstimate: totalTwd,
    fxRateSource: anchor.fxRateSource,
    rawNote: combinedNotes || `合併明細 (${subItems.length}筆)`,
    finalTitle: customTitle?.trim() || combinedNotes || `同店合併 (${subItems.length}筆)`,
    userEditedTitle: Boolean(customTitle?.trim()),
    category: records.find((r) => r.category)?.category,
    paymentMethod: records.find((r) => r.paymentMethod)?.paymentMethod,
    context: anchor.context,
    photoDataUrl: firstPhoto,
    audioDataUrl: firstAudio?.audioDataUrl,
    audioDurationMs: firstAudio?.audioDurationMs,
    mergedItems: subItems,
    enrichmentStatus: anchor.enrichmentStatus,
    createdAt: anchor.createdAt,
    updatedAt: now,
  };

  await db.transaction('rw', db.expenses, async () => {
    await db.expenses.put(mergedRecord);
    for (const r of records) {
      await db.expenses.update(r.id, {
        status: 'merged',
        mergedIntoId: mergedId,
        updatedAt: now,
      });
    }
  });

  return mergedRecord;
}

/** Build smart history keyword chips ranked by frequency & recency */
export async function getSuggestedNoteChips(limit = 12): Promise<string[]> {
  const recent = await db.expenses.orderBy('createdAt').reverse().limit(80).toArray();
  const scoreMap = new Map<string, number>();

  recent.forEach((exp, idx) => {
    const label = (exp.finalTitle || exp.rawNote || '').trim();
    if (!label || label.length > 14) return;
    const recencyWeight = Math.max(1, 20 - idx * 0.25);
    scoreMap.set(label, (scoreMap.get(label) ?? 0) + recencyWeight);
  });

  const ranked = Array.from(scoreMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);

  const merged = [...ranked];
  for (const fallback of DEFAULT_NOTE_CHIPS) {
    if (!merged.includes(fallback)) {
      merged.push(fallback);
    }
  }
  return merged.slice(0, limit);
}
