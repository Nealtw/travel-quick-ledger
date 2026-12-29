import { db } from '../db/database';
import type { CurrencyCode, ExpenseRecord } from '../types/schema';
import { CURRENCY_MAP } from '../types/schema';

interface JsonExportPayload {
  schemaVersion: 1;
  exportedAt: string;
  app: 'travel-quick-ledger';
  expenses: ExpenseRecord[];
}

export async function exportExpensesAsJson(): Promise<string> {
  const expenses = await db.expenses.orderBy('createdAt').reverse().toArray();
  const payload: JsonExportPayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'travel-quick-ledger',
    expenses,
  };
  return JSON.stringify(payload, null, 2);
}

export async function importExpensesFromJson(
  jsonText: string
): Promise<{ imported: number; skipped: number }> {
  const parsed = JSON.parse(jsonText) as Partial<JsonExportPayload> | ExpenseRecord[];
  const list = Array.isArray(parsed) ? parsed : parsed.expenses;
  if (!Array.isArray(list)) {
    throw new Error('JSON 格式不正確，找不到 expenses 陣列');
  }

  let imported = 0;
  let skipped = 0;

  await db.transaction('rw', db.expenses, async () => {
    for (const item of list) {
      if (!item || typeof item.id !== 'string' || typeof item.amount !== 'number') {
        skipped += 1;
        continue;
      }
      const existing = await db.expenses.get(item.id);
      if (existing && existing.updatedAt >= (item.updatedAt ?? 0)) {
        skipped += 1;
        continue;
      }
      await db.expenses.put(item);
      imported += 1;
    }
  });

  return { imported, skipped };
}

function escapeCsvCell(value: string | number | undefined | null): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const CSV_HEADERS = [
  'id',
  'status',
  'isoTime',
  'timezone',
  'timeOfDayLabel',
  'amount',
  'currency',
  'fxRateToTwd',
  'twdEstimate',
  'finalTitle',
  'rawNote',
  'category',
  'paymentMethod',
  'placeLabel',
  'tripStopTitle',
  'lat',
  'lng',
  'wasOffline',
  'mergedItemCount',
];

export async function exportExpensesAsCsv(): Promise<string> {
  const expenses = await db.expenses
    .orderBy('createdAt')
    .reverse()
    .filter((e) => e.status !== 'merged')
    .toArray();

  const rows = [CSV_HEADERS.join(',')];
  for (const e of expenses) {
    const placeLabel =
      e.context.location.resolvedPlaceName || e.context.location.fallbackLabel || '';
    const line = [
      e.id,
      e.status,
      e.context.isoTime,
      e.context.timezone,
      e.context.timeOfDayLabel,
      e.amount,
      e.currency,
      e.fxRateToTwd ?? '',
      e.twdEstimate ?? '',
      e.finalTitle ?? '',
      e.rawNote,
      e.category ?? '',
      e.paymentMethod ?? '',
      placeLabel,
      e.context.tripStopTitle ?? '',
      e.context.location.lat ?? '',
      e.context.location.lng ?? '',
      e.context.wasOffline ? 'true' : 'false',
      e.mergedItems?.length ?? 0,
    ]
      .map(escapeCsvCell)
      .join(',');
    rows.push(line);
  }

  // UTF-8 BOM so Excel opens Traditional Chinese cleanly
  return `\uFEFF${rows.join('\n')}`;
}

function parseCsvLines(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

export async function importExpensesFromCsv(
  csvText: string
): Promise<{ imported: number; skipped: number }> {
  const rows = parseCsvLines(csvText);
  if (rows.length < 2) {
    throw new Error('CSV 內容為空或缺少資料列');
  }

  const header = rows[0].map((h) => h.trim());
  const idx = (name: string) => header.indexOf(name);

  let imported = 0;
  let skipped = 0;

  await db.transaction('rw', db.expenses, async () => {
    for (let i = 1; i < rows.length; i += 1) {
      const cols = rows[i];
      const amount = Number(cols[idx('amount')]);
      const currencyRaw = (cols[idx('currency')] || 'JPY').trim() as CurrencyCode;
      const currency: CurrencyCode = CURRENCY_MAP[currencyRaw] ? currencyRaw : 'JPY';

      if (!Number.isFinite(amount) || amount <= 0) {
        skipped += 1;
        continue;
      }

      const id =
        cols[idx('id')]?.trim() ||
        `csv_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`;
      const existing = await db.expenses.get(id);
      if (existing) {
        skipped += 1;
        continue;
      }

      const isoTime = cols[idx('isoTime')]?.trim() || new Date().toISOString();
      const createdAt = Date.parse(isoTime) || Date.now();
      const fxRate =
        Number(cols[idx('fxRateToTwd')]) || CURRENCY_MAP[currency].defaultRateToTwd;
      const twdEstimate = Number(cols[idx('twdEstimate')]) || Math.round(amount * fxRate);
      const finalTitle = cols[idx('finalTitle')]?.trim() || undefined;
      const rawNote = cols[idx('rawNote')]?.trim() || finalTitle || '';
      const placeLabel = cols[idx('placeLabel')]?.trim() || undefined;
      const lat = cols[idx('lat')] ? Number(cols[idx('lat')]) : undefined;
      const lng = cols[idx('lng')] ? Number(cols[idx('lng')]) : undefined;

      const record: ExpenseRecord = {
        id,
        status: cols[idx('status')] === 'reviewed' ? 'reviewed' : 'draft',
        amount,
        currency,
        fxRateToTwd: fxRate,
        twdEstimate,
        fxRateSource: 'cached',
        rawNote,
        finalTitle,
        userEditedTitle: Boolean(finalTitle),
        category: cols[idx('category')]?.trim() || undefined,
        paymentMethod: cols[idx('paymentMethod')]?.trim() || undefined,
        context: {
          createdAt,
          isoTime,
          timezone: cols[idx('timezone')]?.trim() || 'Asia/Taipei',
          wasOffline: cols[idx('wasOffline')] === 'true',
          timeOfDayLabel:
            (cols[idx('timeOfDayLabel')]?.trim() as ExpenseRecord['context']['timeOfDayLabel']) ||
            '下午逛街',
          nearbyRefs: [],
          tripStopTitle: cols[idx('tripStopTitle')]?.trim() || undefined,
          location: {
            lat: Number.isFinite(lat) ? lat : undefined,
            lng: Number.isFinite(lng) ? lng : undefined,
            source: placeLabel ? 'manual' : 'none',
            resolvedPlaceName: placeLabel,
          },
        },
        enrichmentStatus: 'complete',
        createdAt,
        updatedAt: Date.now(),
      };

      await db.expenses.put(record);
      imported += 1;
    }
  });

  return { imported, skipped };
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
