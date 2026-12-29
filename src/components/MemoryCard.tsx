import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Layers,
  MapPin,
  Play,
  Square,
  Trash2,
  Volume2,
  WifiOff,
} from 'lucide-react';
import {
  attachPhotoToExpense,
  deleteExpense,
  markExpenseReviewed,
  updateExpenseDetails,
} from '../db/expenseRepository';
import { compressImageToDataUrl } from '../services/mediaUtils';
import type { ExpenseRecord, LocationSource } from '../types/schema';
import {
  CURRENCY_MAP,
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
} from '../types/schema';

interface MemoryCardProps {
  expense: ExpenseRecord;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onOpenPhoto: (dataUrl: string) => void;
}

const LOCATION_SOURCE_LABEL: Record<LocationSource, string> = {
  gps: 'GPS',
  cached_gps: '快取定位',
  previous_expense: '沿用上筆',
  trip_stop: '行程節點',
  manual: '手動地點',
  none: '未定位',
};

function formatTime(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${min}`;
}

export const MemoryCard: React.FC<MemoryCardProps> = ({
  expense,
  selected,
  onToggleSelect,
  onOpenPhoto,
}) => {
  const [editing, setEditing] = useState(false);
  const [showMergedItems, setShowMergedItems] = useState(false);
  const [playingAudio, setPlayingAudio] = useState(false);

  const [titleDraft, setTitleDraft] = useState(
    expense.finalTitle || expense.rawNote || ''
  );
  const [categoryDraft, setCategoryDraft] = useState(expense.category || '');
  const [paymentDraft, setPaymentDraft] = useState(expense.paymentMethod || '');
  const [placeDraft, setPlaceDraft] = useState(
    expense.context.location.resolvedPlaceName ||
      expense.context.location.fallbackLabel ||
      ''
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const currencyMeta = CURRENCY_MAP[expense.currency];
  const displayTitle =
    expense.finalTitle || expense.rawNote || '（未填商品備註）';
  const placeText =
    expense.context.location.resolvedPlaceName ||
    expense.context.location.fallbackLabel ||
    (expense.context.location.lat !== undefined
      ? `${expense.context.location.lat.toFixed(4)}, ${expense.context.location.lng?.toFixed(4)}`
      : '尚無地點');

  const handleSaveEdit = async () => {
    await updateExpenseDetails(expense.id, {
      finalTitle: titleDraft,
      category: categoryDraft,
      paymentMethod: paymentDraft,
      manualPlaceName:
        placeDraft !==
        (expense.context.location.resolvedPlaceName ||
          expense.context.location.fallbackLabel ||
          '')
          ? placeDraft
          : undefined,
    });
    setEditing(false);
  };

  const handleToggleAudio = () => {
    if (!expense.audioDataUrl) return;
    if (!audioRef.current) {
      audioRef.current = new Audio(expense.audioDataUrl);
      audioRef.current.onended = () => setPlayingAudio(false);
    }
    if (playingAudio) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setPlayingAudio(false);
    } else {
      void audioRef.current.play();
      setPlayingAudio(true);
    }
  };

  const handleAddPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await compressImageToDataUrl(file);
    await attachPhotoToExpense(expense.id, dataUrl);
  };

  return (
    <article
      className={`memory-card ${expense.status} ${selected ? 'selected' : ''}`}
    >
      <div className="memory-card-top">
        <button
          type="button"
          className={`select-box ${selected ? 'checked' : ''}`}
          onClick={() => onToggleSelect(expense.id)}
          aria-label="勾選此筆帳目進行合併或批次處理"
        >
          <CheckSquare size={18} />
        </button>

        <div className="memory-main">
          <div className="memory-title-row">
            <h3 className="memory-title">{displayTitle}</h3>
            <div className="memory-amount-block">
              <span className="memory-amount">
                {currencyMeta.symbol}
                {expense.amount.toLocaleString()}
              </span>
              {expense.currency !== 'TWD' && expense.twdEstimate !== undefined && (
                <span className="memory-twd">
                  ≈ NT${expense.twdEstimate.toLocaleString()}
                </span>
              )}
            </div>
          </div>

          {expense.finalTitle &&
            expense.rawNote &&
            expense.finalTitle !== expense.rawNote && (
              <div className="memory-raw-note">原始隨手記：{expense.rawNote}</div>
            )}

          {/* Context snapshot clue pills */}
          <div className="clue-badges">
            <span className="clue-badge time">
              <Clock size={11} />
              {expense.context.timeOfDayLabel} · {formatTime(expense.createdAt)}
            </span>

            <span className="clue-badge place">
              <MapPin size={11} />
              <span className="truncate-sm">{placeText}</span>
              <em className="source-tag">
                {LOCATION_SOURCE_LABEL[expense.context.location.source]}
              </em>
            </span>

            {expense.context.tripStopTitle && (
              <span className="clue-badge trip">
                行程：{expense.context.tripStopTitle}
              </span>
            )}

            {expense.context.wasOffline && (
              <span className="clue-badge offline">
                <WifiOff size={10} />
                離線建立
              </span>
            )}

            {expense.enrichmentStatus !== 'complete' && (
              <span className="clue-badge pending">待補齊</span>
            )}

            {expense.category && (
              <span className="clue-badge meta">{expense.category}</span>
            )}
            {expense.paymentMethod && (
              <span className="clue-badge meta">{expense.paymentMethod}</span>
            )}
          </div>
        </div>
      </div>

      {/* Media & Nearby References row */}
      {(expense.photoDataUrl ||
        expense.audioDataUrl ||
        expense.context.nearbyRefs.length > 0) && (
        <div className="memory-clues-extra">
          {expense.photoDataUrl && (
            <button
              type="button"
              className="thumb-btn"
              onClick={() => onOpenPhoto(expense.photoDataUrl!)}
              aria-label="放大收據或商品照片"
            >
              <img src={expense.photoDataUrl} alt="消費回憶縮圖" />
            </button>
          )}

          <div className="extra-right">
            {expense.audioDataUrl && (
              <button
                type="button"
                className={`audio-pill ${playingAudio ? 'playing' : ''}`}
                onClick={handleToggleAudio}
              >
                {playingAudio ? <Square size={12} /> : <Play size={12} />}
                <Volume2 size={13} />
                <span>
                  語音備忘{' '}
                  {expense.audioDurationMs
                    ? `${(expense.audioDurationMs / 1000).toFixed(1)}s`
                    : ''}
                </span>
              </button>
            )}

            {expense.context.nearbyRefs.length > 0 && (
              <div className="nearby-refs">
                <span className="nearby-label">±10分相鄰：</span>
                {expense.context.nearbyRefs.slice(0, 3).map((ref) => (
                  <span key={ref.id} className="nearby-chip">
                    {ref.deltaMinutes === 0
                      ? '同分鐘'
                      : ref.deltaMinutes < 0
                        ? `前${Math.abs(ref.deltaMinutes)}分`
                        : `後${ref.deltaMinutes}分`}{' '}
                    {CURRENCY_MAP[ref.currency].symbol}
                    {ref.amount.toLocaleString()} {ref.note}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Merged split-receipt sub-items */}
      {expense.mergedItems && expense.mergedItems.length > 0 && (
        <div className="merged-items-box">
          <button
            type="button"
            className="merged-toggle"
            onClick={() => setShowMergedItems((v) => !v)}
          >
            <Layers size={13} />
            <span>已合併 {expense.mergedItems.length} 筆同店明細</span>
            {showMergedItems ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>

          {showMergedItems && (
            <ul className="merged-sublist">
              {expense.mergedItems.map((sub) => (
                <li key={sub.originalId}>
                  <span>{sub.note}</span>
                  <strong>
                    {CURRENCY_MAP[sub.currency].symbol}
                    {sub.amount.toLocaleString()}
                  </strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Inline editor for Memory Completion */}
      {editing && (
        <div className="memory-editor">
          <label>
            <span>正式名稱（不會被背景補齊覆蓋）</span>
            <input
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              placeholder="輸入店名或商品名稱"
            />
          </label>
          <label>
            <span>地點標籤</span>
            <input
              type="text"
              value={placeDraft}
              onChange={(e) => setPlaceDraft(e.target.value)}
              placeholder="例如：新宿唐吉訶德"
            />
          </label>
          <div className="editor-two-col">
            <label>
              <span>分類</span>
              <select
                value={categoryDraft}
                onChange={(e) => setCategoryDraft(e.target.value)}
              >
                <option value="">未分類</option>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>付款方式</span>
              <select
                value={paymentDraft}
                onChange={(e) => setPaymentDraft(e.target.value)}
              >
                <option value="">未指定</option>
                {PAYMENT_METHODS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="editor-actions">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setEditing(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => void handleSaveEdit()}
            >
              儲存修改
            </button>
          </div>
        </div>
      )}

      {/* Card footer actions */}
      <div className="memory-card-footer">
        <div className="footer-left-actions">
          <button
            type="button"
            className="card-icon-btn"
            onClick={() => setEditing((v) => !v)}
          >
            <Edit3 size={14} />
            <span>補全</span>
          </button>

          {!expense.photoDataUrl && (
            <button
              type="button"
              className="card-icon-btn"
              onClick={() => photoInputRef.current?.click()}
            >
              <Camera size={14} />
              <span>補圖</span>
            </button>
          )}

          <button
            type="button"
            className="card-icon-btn danger"
            onClick={() => {
              if (window.confirm('確定要刪除這筆紀錄嗎？')) {
                void deleteExpense(expense.id);
              }
            }}
            aria-label="刪除紀錄"
          >
            <Trash2 size={14} />
          </button>
        </div>

        {expense.status === 'draft' ? (
          <button
            type="button"
            className="review-one-tap-btn"
            onClick={() => void markExpenseReviewed(expense.id)}
          >
            <Check size={15} />
            <span>轉為已整理</span>
          </button>
        ) : (
          <span className="reviewed-pill">已整理</span>
        )}
      </div>

      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        className="hidden-input"
        onChange={handleAddPhoto}
      />
    </article>
  );
};
