export type ExpenseStatus = 'draft' | 'reviewed' | 'merged';

export type CurrencyCode =
  | 'JPY'
  | 'TWD'
  | 'USD'
  | 'KRW'
  | 'EUR'
  | 'THB'
  | 'HKD'
  | 'SGD'
  | 'GBP';

export type LocationSource =
  | 'gps'
  | 'cached_gps'
  | 'previous_expense'
  | 'trip_stop'
  | 'manual'
  | 'none';

export type TimeOfDayLabel =
  | '深夜時段'
  | '清晨出發'
  | '早餐時段'
  | '上午行程'
  | '午餐時段'
  | '下午逛街'
  | '晚餐時段'
  | '夜間宵夜';

export interface NearbyExpenseRef {
  id: string;
  amount: number;
  currency: CurrencyCode;
  note: string;
  createdAt: number;
  deltaMinutes: number; // negative = earlier, positive = later
}

export interface LocationSnapshot {
  lat?: number;
  lng?: number;
  accuracy?: number;
  source: LocationSource;
  /** Initial fallback label (e.g. from previous expense or trip stop) */
  fallbackLabel?: string;
  /** Reverse-geocoded place label populated by background enrichment */
  resolvedPlaceName?: string;
  /** City / district extracted from reverse geocoding */
  areaName?: string;
  capturedAt?: number;
}

export interface ContextSnapshot {
  createdAt: number; // epoch ms
  isoTime: string;
  timezone: string;
  wasOffline: boolean;
  timeOfDayLabel: TimeOfDayLabel;
  /** Adjacent expenses within ±10 minutes at creation time */
  nearbyRefs: NearbyExpenseRef[];
  /** Reserved for future trip itinerary alignment */
  tripId?: string;
  tripStopTitle?: string;
  location: LocationSnapshot;
}

export interface MergedSubItem {
  originalId: string;
  amount: number;
  currency: CurrencyCode;
  twdEstimate?: number;
  note: string;
  createdAt: number;
}

export interface ExpenseRecord {
  id: string;
  status: ExpenseStatus;

  amount: number;
  currency: CurrencyCode;
  /** Reference exchange rate to TWD (1 unit of currency = fxRateToTwd TWD) */
  fxRateToTwd?: number;
  /** Estimated amount in TWD */
  twdEstimate?: number;
  fxRateSource?: 'live' | 'cached' | 'fallback' | 'manual';

  /** Quick raw memo typed or tapped during fast entry */
  rawNote: string;
  /** Polished title edited in Memory Review mode */
  finalTitle?: string;
  /** Guard flag: background enrichment MUST NEVER overwrite finalTitle when true */
  userEditedTitle?: boolean;

  /** Optional fields — never required during quick entry */
  category?: string;
  paymentMethod?: string;

  /** Automatic memory snapshot */
  context: ContextSnapshot;

  /** Optional quick attachments captured in the 2s post-save bar or review mode */
  photoDataUrl?: string;
  audioDataUrl?: string;
  audioDurationMs?: number;

  /** Merge tracking for split receipts at the same store */
  mergedIntoId?: string;
  mergedItems?: MergedSubItem[];

  /** Enrichment status summary for UI badges */
  enrichmentStatus: 'complete' | 'pending' | 'partial';

  createdAt: number;
  updatedAt: number;
}

export type EnrichmentJobType = 'reverse_geocode' | 'fx_rate';
export type EnrichmentJobStatus = 'pending' | 'running' | 'done' | 'failed';

export interface EnrichmentJob {
  id?: number;
  expenseId: string;
  type: EnrichmentJobType;
  status: EnrichmentJobStatus;
  attempts: number;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CachedFxRate {
  currency: CurrencyCode;
  rateToTwd: number;
  fetchedAt: number;
  source: 'live' | 'fallback';
}

export interface AppSettings {
  id: 'singleton';
  lastCurrency: CurrencyCode;
  activeTripId: string;
  activeTripStopTitle: string;
  lastKnownLat?: number;
  lastKnownLng?: number;
  lastKnownPlaceName?: string;
  lastKnownLocAt?: number;
  updatedAt: number;
}

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  name: string;
  defaultRateToTwd: number;
  decimals: number;
}

export const CURRENCIES: CurrencyMeta[] = [
  { code: 'JPY', symbol: '¥', name: '日圓', defaultRateToTwd: 0.215, decimals: 0 },
  { code: 'TWD', symbol: 'NT$', name: '台幣', defaultRateToTwd: 1, decimals: 0 },
  { code: 'KRW', symbol: '₩', name: '韓元', defaultRateToTwd: 0.0235, decimals: 0 },
  { code: 'USD', symbol: '$', name: '美金', defaultRateToTwd: 32.2, decimals: 2 },
  { code: 'EUR', symbol: '€', name: '歐元', defaultRateToTwd: 34.8, decimals: 2 },
  { code: 'THB', symbol: '฿', name: '泰銖', defaultRateToTwd: 0.94, decimals: 0 },
  { code: 'HKD', symbol: 'HK$', name: '港幣', defaultRateToTwd: 4.13, decimals: 1 },
  { code: 'SGD', symbol: 'S$', name: '新幣', defaultRateToTwd: 24.1, decimals: 2 },
  { code: 'GBP', symbol: '£', name: '英鎊', defaultRateToTwd: 40.9, decimals: 2 },
];

export const CURRENCY_MAP: Record<CurrencyCode, CurrencyMeta> = CURRENCIES.reduce(
  (acc, item) => {
    acc[item.code] = item;
    return acc;
  },
  {} as Record<CurrencyCode, CurrencyMeta>
);

export const DEFAULT_NOTE_CHIPS = [
  '超商',
  '拉麵',
  '咖啡',
  '交通',
  '伴手禮',
  '藥妝',
  '門票',
  '飲料',
  '計程車',
  '晚餐',
];

export const EXPENSE_CATEGORIES = [
  '餐飲美食',
  '交通移動',
  '購物血拼',
  '伴手禮',
  '住宿',
  '門票景點',
  '便利商店',
  '其他',
];

export const PAYMENT_METHODS = [
  '現金',
  '信用卡',
  'Suica / IC卡',
  'Apple Pay',
  '行動支付',
];
