import { db, updateAppSettings } from '../db/database';
import type {
  AppSettings,
  ContextSnapshot,
  LocationSnapshot,
  NearbyExpenseRef,
  TimeOfDayLabel,
} from '../types/schema';

const TEN_MINUTES_MS = 10 * 60 * 1000;
const GPS_CACHE_MAX_AGE_MS = 5 * 60 * 1000;

interface CachedPosition {
  lat: number;
  lng: number;
  accuracy?: number;
  capturedAt: number;
}

let memoryPositionCache: CachedPosition | null = null;
let inflightGeoPromise: Promise<CachedPosition | null> | null = null;

/** Semantic time-of-day label for easier travel memory recall */
export function getTimeOfDayLabel(date: Date): TimeOfDayLabel {
  const hour = date.getHours();
  if (hour < 5) return '深夜時段';
  if (hour < 7) return '清晨出發';
  if (hour < 10) return '早餐時段';
  if (hour < 12) return '上午行程';
  if (hour < 14) return '午餐時段';
  if (hour < 18) return '下午逛街';
  if (hour < 21) return '晚餐時段';
  return '夜間宵夜';
}

/**
 * Warm up low-power GPS in the background so quick-entry save never waits on geolocation.
 * Safe to call on app mount or when entering the quick-entry tab.
 */
export function warmUpLocationCache(): Promise<CachedPosition | null> {
  if (
    memoryPositionCache &&
    Date.now() - memoryPositionCache.capturedAt < GPS_CACHE_MAX_AGE_MS
  ) {
    return Promise.resolve(memoryPositionCache);
  }

  if (inflightGeoPromise) return inflightGeoPromise;

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return Promise.resolve(null);
  }

  inflightGeoPromise = new Promise<CachedPosition | null>((resolve) => {
    let settled = false;
    const hardTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(memoryPositionCache);
      }
    }, 2500);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        window.clearTimeout(hardTimer);
        const cached: CachedPosition = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy),
          capturedAt: Date.now(),
        };
        memoryPositionCache = cached;
        void updateAppSettings({
          lastKnownLat: cached.lat,
          lastKnownLng: cached.lng,
          lastKnownLocAt: cached.capturedAt,
        });
        if (!settled) {
          settled = true;
          resolve(cached);
        }
      },
      () => {
        window.clearTimeout(hardTimer);
        if (!settled) {
          settled = true;
          resolve(memoryPositionCache);
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 2200,
        maximumAge: GPS_CACHE_MAX_AGE_MS,
      }
    );
  }).finally(() => {
    inflightGeoPromise = null;
  });

  return inflightGeoPromise;
}

export function getCurrentCachedPosition(): CachedPosition | null {
  return memoryPositionCache;
}

/**
 * Non-blocking location resolution:
 * 1. Fresh in-memory GPS cache (< 5 min)
 * 2. Recent previous expense location (< 3 hours)
 * 3. Active trip stop title (行程節點)
 * 4. Persisted lastKnownLat/Lng from settings
 * 5. 'none' (never blocks saving!)
 */
export async function resolveLocationNonBlocking(
  settings: AppSettings
): Promise<LocationSnapshot> {
  const now = Date.now();

  // Trigger background refresh for the *next* entry without blocking current save
  void warmUpLocationCache();

  if (memoryPositionCache && now - memoryPositionCache.capturedAt < GPS_CACHE_MAX_AGE_MS) {
    return {
      lat: memoryPositionCache.lat,
      lng: memoryPositionCache.lng,
      accuracy: memoryPositionCache.accuracy,
      source: now - memoryPositionCache.capturedAt < 30_000 ? 'gps' : 'cached_gps',
      fallbackLabel: settings.activeTripStopTitle || undefined,
      capturedAt: memoryPositionCache.capturedAt,
    };
  }

  // Fallback 1: reuse previous expense location if within 3 hours
  const latestExpense = await db.expenses.orderBy('createdAt').reverse().first();
  if (
    latestExpense &&
    now - latestExpense.createdAt < 3 * 60 * 60 * 1000 &&
    (latestExpense.context.location.lat !== undefined ||
      latestExpense.context.location.resolvedPlaceName ||
      latestExpense.context.location.fallbackLabel)
  ) {
    const prev = latestExpense.context.location;
    return {
      lat: prev.lat,
      lng: prev.lng,
      source: 'previous_expense',
      fallbackLabel: prev.resolvedPlaceName || prev.fallbackLabel || '沿用上一筆地點',
      resolvedPlaceName: prev.resolvedPlaceName,
      areaName: prev.areaName,
      capturedAt: now,
    };
  }

  // Fallback 2: active trip stop node
  if (settings.activeTripStopTitle.trim()) {
    return {
      source: 'trip_stop',
      fallbackLabel: settings.activeTripStopTitle.trim(),
      capturedAt: now,
    };
  }

  // Fallback 3: persisted last known coordinates
  if (
    settings.lastKnownLat !== undefined &&
    settings.lastKnownLng !== undefined &&
    settings.lastKnownLocAt &&
    now - settings.lastKnownLocAt < 12 * 60 * 60 * 1000
  ) {
    return {
      lat: settings.lastKnownLat,
      lng: settings.lastKnownLng,
      source: 'cached_gps',
      fallbackLabel: settings.lastKnownPlaceName || undefined,
      capturedAt: settings.lastKnownLocAt,
    };
  }

  return {
    source: 'none',
    capturedAt: now,
  };
}

/** Find expenses within ±10 minutes of the given timestamp */
export async function findNearbyExpenses(
  createdAt: number,
  excludeId?: string
): Promise<NearbyExpenseRef[]> {
  const from = createdAt - TEN_MINUTES_MS;
  const to = createdAt + TEN_MINUTES_MS;

  const candidates = await db.expenses
    .where('createdAt')
    .between(from, to, true, true)
    .toArray();

  return candidates
    .filter((item) => item.id !== excludeId && item.status !== 'merged')
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, 5)
    .map((item) => ({
      id: item.id,
      amount: item.amount,
      currency: item.currency,
      note: item.finalTitle || item.rawNote || '未填備註',
      createdAt: item.createdAt,
      deltaMinutes: Math.round((item.createdAt - createdAt) / 60000),
    }));
}

export async function buildContextSnapshot(
  createdAt: number,
  settings: AppSettings,
  currentId: string
): Promise<ContextSnapshot> {
  const date = new Date(createdAt);
  const timezone =
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Taipei';
  const wasOffline = typeof navigator !== 'undefined' ? !navigator.onLine : false;

  const [location, nearbyRefs] = await Promise.all([
    resolveLocationNonBlocking(settings),
    findNearbyExpenses(createdAt, currentId),
  ]);

  return {
    createdAt,
    isoTime: date.toISOString(),
    timezone,
    wasOffline,
    timeOfDayLabel: getTimeOfDayLabel(date),
    nearbyRefs,
    tripId: settings.activeTripId || 'default-trip',
    tripStopTitle: settings.activeTripStopTitle.trim() || undefined,
    location,
  };
}
