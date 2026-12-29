import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { MapPin, Navigation, Sparkles, Tag } from 'lucide-react';
import { db, updateAppSettings } from '../db/database';
import {
  createQuickExpense,
  getSuggestedNoteChips,
} from '../db/expenseRepository';
import {
  getCurrentCachedPosition,
  warmUpLocationCache,
} from '../services/contextCapture';
import type { CurrencyCode, ExpenseRecord } from '../types/schema';
import { CURRENCIES, CURRENCY_MAP } from '../types/schema';
import { NumericKeypad } from './NumericKeypad';
import { PostSaveOverlay } from './PostSaveOverlay';

interface QuickEntryViewProps {
  onExpenseSaved?: (record: ExpenseRecord) => void;
}

export const QuickEntryView: React.FC<QuickEntryViewProps> = ({
  onExpenseSaved,
}) => {
  const settings = useLiveQuery(() => db.settings.get('singleton'), []);
  const fxRates = useLiveQuery(() => db.fxRates.toArray(), []);
  const latestExpense = useLiveQuery(
    () => db.expenses.orderBy('createdAt').reverse().first(),
    []
  );

  const [amountStr, setAmountStr] = useState<string>('');
  const [currency, setCurrency] = useState<CurrencyCode>('JPY');
  const [currencyInitialized, setCurrencyInitialized] = useState(false);
  const [rawNote, setRawNote] = useState<string>('');
  const [noteChips, setNoteChips] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<ExpenseRecord | null>(null);
  const [gpsReady, setGpsReady] = useState<boolean>(() =>
    Boolean(getCurrentCachedPosition())
  );
  const [editingStop, setEditingStop] = useState(false);
  const [stopDraft, setStopDraft] = useState('');

  const amountFocusRef = useRef<HTMLDivElement | null>(null);
  const noteInputRef = useRef<HTMLInputElement | null>(null);

  // Sync initial currency from persisted lastCurrency
  useEffect(() => {
    if (settings && !currencyInitialized) {
      setCurrency(settings.lastCurrency);
      setStopDraft(settings.activeTripStopTitle || '');
      setCurrencyInitialized(true);
    }
  }, [settings, currencyInitialized]);

  // Warm up low-power GPS & load smart history chips on mount
  useEffect(() => {
    amountFocusRef.current?.focus();
    void warmUpLocationCache().then((pos) => {
      if (pos) setGpsReady(true);
    });
    void getSuggestedNoteChips(12).then(setNoteChips);
  }, []);

  const numericAmount = useMemo(() => {
    const val = Number(amountStr);
    return Number.isFinite(val) ? val : 0;
  }, [amountStr]);

  const currentFxRate = useMemo(() => {
    if (currency === 'TWD') return 1;
    const cached = fxRates?.find((r) => r.currency === currency);
    return cached?.rateToTwd ?? CURRENCY_MAP[currency].defaultRateToTwd;
  }, [currency, fxRates]);

  const twdEstimate = useMemo(() => {
    if (numericAmount <= 0) return 0;
    return Math.round(numericAmount * currentFxRate);
  }, [numericAmount, currentFxRate]);

  const handleDigit = useCallback((digit: string) => {
    setAmountStr((prev) => {
      if (digit === '.') {
        if (prev.includes('.')) return prev;
        return prev === '' ? '0.' : `${prev}.`;
      }
      if (prev.includes('.')) {
        const [, dec] = prev.split('.');
        if (dec.length >= 2) return prev;
      }
      if (prev === '0' && digit !== '.') {
        return digit === '00' ? '0' : digit;
      }
      const next = prev + digit;
      if (next.length > 10) return prev;
      return next;
    });
  }, []);

  const handleBackspace = useCallback(() => {
    setAmountStr((prev) => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    setAmountStr('');
  }, []);

  const handleCurrencyChange = useCallback((nextCurrency: CurrencyCode) => {
    setCurrency(nextCurrency);
    void updateAppSettings({ lastCurrency: nextCurrency });
  }, []);

  const handleSave = useCallback(async () => {
    if (numericAmount <= 0 || saving) return;
    setSaving(true);
    try {
      const record = await createQuickExpense({
        amount: numericAmount,
        currency,
        rawNote,
      });
      setLastSaved(record);
      setAmountStr('');
      setRawNote('');
      onExpenseSaved?.(record);
      void getSuggestedNoteChips(12).then(setNoteChips);
      amountFocusRef.current?.focus();
    } finally {
      setSaving(false);
    }
  }, [numericAmount, saving, currency, rawNote, onExpenseSaved]);

  // Desktop physical keyboard support when not typing inside text inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (isTextInput) {
        if (e.key === 'Enter' && target === noteInputRef.current && numericAmount > 0) {
          e.preventDefault();
          void handleSave();
        }
        return;
      }

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === '.') {
        e.preventDefault();
        handleDigit('.');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      } else if (e.key === 'Enter' && numericAmount > 0) {
        e.preventDefault();
        void handleSave();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDigit, handleBackspace, handleClear, handleSave, numericAmount]);

  const handleSaveTripStop = async () => {
    await updateAppSettings({ activeTripStopTitle: stopDraft.trim() });
    setEditingStop(false);
  };

  const locationHint = useMemo(() => {
    if (gpsReady) return '低耗電 GPS 快取就緒';
    if (settings?.activeTripStopTitle) {
      return `行程節點：${settings.activeTripStopTitle}`;
    }
    if (latestExpense?.context.location.resolvedPlaceName) {
      return `將沿用：${latestExpense.context.location.resolvedPlaceName}`;
    }
    if (latestExpense?.context.location.fallbackLabel) {
      return `將沿用：${latestExpense.context.location.fallbackLabel}`;
    }
    return '定位非阻塞（離線先存草稿）';
  }, [gpsReady, settings?.activeTripStopTitle, latestExpense]);

  const currencyMeta = CURRENCY_MAP[currency];

  return (
    <section className="quick-entry-view" aria-label="極速記帳">
      {/* Top context strip: non-blocking location + trip stop quick tag */}
      <div className="context-strip">
        <div className="location-pill">
          {gpsReady ? (
            <Navigation size={13} className="text-sky" />
          ) : (
            <MapPin size={13} className="text-amber" />
          )}
          <span className="truncate">{locationHint}</span>
        </div>

        {!editingStop ? (
          <button
            type="button"
            className="trip-stop-btn"
            onClick={() => {
              setStopDraft(settings?.activeTripStopTitle || '');
              setEditingStop(true);
            }}
          >
            <Tag size={12} />
            <span>
              {settings?.activeTripStopTitle || '設定行程節點'}
            </span>
          </button>
        ) : (
          <div className="trip-stop-editor">
            <input
              type="text"
              value={stopDraft}
              onChange={(e) => setStopDraft(e.target.value)}
              placeholder="例如：淺草寺 / 新宿"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveTripStop();
                if (e.key === 'Escape') setEditingStop(false);
              }}
            />
            <button type="button" onClick={() => void handleSaveTripStop()}>
              套用
            </button>
          </div>
        )}
      </div>

      {/* Amount hero display (default focused) */}
      <div
        ref={amountFocusRef}
        tabIndex={0}
        className="amount-hero"
        aria-label="輸入消費金額"
      >
        <div className="amount-row">
          <span className="currency-symbol">{currencyMeta.symbol}</span>
          <span className={`amount-value ${amountStr ? '' : 'placeholder'}`}>
            {amountStr
              ? amountStr.includes('.')
                ? amountStr
                : Number(amountStr).toLocaleString()
              : '0'}
          </span>
          <span className="cursor-caret" aria-hidden="true" />
        </div>

        <div className="fx-estimate-row">
          {currency === 'TWD' ? (
            <span>台幣本位記帳 · 免換算</span>
          ) : numericAmount > 0 ? (
            <span>
              ≈ NT$ <strong>{twdEstimate.toLocaleString()}</strong>
              <span className="fx-rate-muted">
                {' '}
                (1 {currency} ≈ {currentFxRate.toFixed(3)} TWD)
              </span>
            </span>
          ) : (
            <span className="fx-rate-muted">
              參考匯率：1 {currency} ≈ {currentFxRate.toFixed(3)} TWD
            </span>
          )}
        </div>
      </div>

      {/* Quick currency selector */}
      <div className="currency-strip" role="radiogroup" aria-label="快速切換幣別">
        {CURRENCIES.map((c) => (
          <button
            key={c.code}
            type="button"
            role="radio"
            aria-checked={currency === c.code}
            className={`currency-pill ${currency === c.code ? 'active' : ''}`}
            onClick={() => handleCurrencyChange(c.code)}
          >
            <span className="code">{c.code}</span>
            <span className="name">{c.name}</span>
          </button>
        ))}
      </div>

      {/* Optional memo input + history keyword chips */}
      <div className="note-section">
        <div className="note-input-wrap">
          <Sparkles size={15} className="note-icon" />
          <input
            ref={noteInputRef}
            type="text"
            className="note-input"
            value={rawNote}
            onChange={(e) => setRawNote(e.target.value)}
            placeholder="商品備註（選填，直接記也可）"
            enterKeyHint="done"
          />
          {rawNote && (
            <button
              type="button"
              className="note-clear-btn"
              onClick={() => setRawNote('')}
              aria-label="清除備註"
            >
              ×
            </button>
          )}
        </div>

        <div className="chip-strip" aria-label="歷史關鍵字晶片">
          {noteChips.map((chip) => (
            <button
              key={chip}
              type="button"
              className={`note-chip ${rawNote === chip ? 'selected' : ''}`}
              onClick={() =>
                setRawNote((prev) =>
                  prev === chip ? '' : prev ? `${prev} ${chip}` : chip
                )
              }
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {/* Large tactile numeric keypad */}
      <NumericKeypad
        onDigit={handleDigit}
        onBackspace={handleBackspace}
        onClear={handleClear}
        onSave={() => void handleSave()}
        canSave={numericAmount > 0}
        saving={saving}
      />

      {/* 2-second auto-dismiss post-save floating overlay */}
      {lastSaved && (
        <PostSaveOverlay
          key={lastSaved.id}
          expense={lastSaved}
          onDismiss={() => {
            setLastSaved(null);
            amountFocusRef.current?.focus();
          }}
        />
      )}
    </section>
  );
};
