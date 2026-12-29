import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCheck,
  Download,
  Filter,
  Layers,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import { batchMarkReviewed, mergeExpenses } from '../db/expenseRepository';
import type { CurrencyCode } from '../types/schema';
import { CURRENCIES } from '../types/schema';
import { ExportImportModal } from './ExportImportModal';
import { MemoryCard } from './MemoryCard';

interface DraftReviewViewProps {
  isOnline: boolean;
  isSyncing: boolean;
  pendingJobCount: number;
  failedJobCount: number;
  onTriggerSync: (includeFailed?: boolean) => Promise<void>;
}

type StatusFilter = 'draft' | 'reviewed' | 'all';
type ExtraFilter = 'all' | 'has_media' | 'pending_enrichment';

export const DraftReviewView: React.FC<DraftReviewViewProps> = ({
  isOnline,
  isSyncing,
  pendingJobCount,
  failedJobCount,
  onTriggerSync,
}) => {
  const allExpenses =
    useLiveQuery(() => db.expenses.orderBy('createdAt').reverse().toArray(), []) ??
    [];

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('draft');
  const [currencyFilter, setCurrencyFilter] = useState<CurrencyCode | 'ALL'>('ALL');
  const [extraFilter, setExtraFilter] = useState<ExtraFilter>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showExportModal, setShowExportModal] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const visibleExpenses = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return allExpenses.filter((exp) => {
      if (exp.status === 'merged') return false;
      if (statusFilter !== 'all' && exp.status !== statusFilter) return false;
      if (currencyFilter !== 'ALL' && exp.currency !== currencyFilter) return false;
      if (extraFilter === 'has_media' && !exp.photoDataUrl && !exp.audioDataUrl) {
        return false;
      }
      if (
        extraFilter === 'pending_enrichment' &&
        exp.enrichmentStatus === 'complete'
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          exp.finalTitle,
          exp.rawNote,
          exp.category,
          exp.paymentMethod,
          exp.context.location.resolvedPlaceName,
          exp.context.location.fallbackLabel,
          exp.context.tripStopTitle,
          exp.context.timeOfDayLabel,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [allExpenses, statusFilter, currencyFilter, extraFilter, searchText]);

  const draftCount = useMemo(
    () => allExpenses.filter((e) => e.status === 'draft').length,
    [allExpenses]
  );

  const totalTwdVisible = useMemo(
    () => visibleExpenses.reduce((sum, e) => sum + (e.twdEstimate ?? 0), 0),
    [visibleExpenses]
  );

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2400);
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBatchReview = async () => {
    if (selectedIds.length === 0) return;
    await batchMarkReviewed(selectedIds);
    showToast(`已將 ${selectedIds.length} 筆轉為已整理`);
    setSelectedIds([]);
  };

  const handleMergeSelected = async () => {
    if (selectedIds.length < 2) return;
    const customTitle = window.prompt(
      '輸入合併後的店家或帳目名稱（留空將自動組合備註）：',
      ''
    );
    if (customTitle === null) return;
    const merged = await mergeExpenses(selectedIds, customTitle);
    if (merged) {
      showToast(`已合併 ${selectedIds.length} 筆同店明細`);
      setSelectedIds([]);
    }
  };

  return (
    <section className="review-view" aria-label="事後回憶與草稿補全">
      {/* Top filter tabs + Export button */}
      <div className="review-header">
        <div className="segmented-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={statusFilter === 'draft'}
            className={statusFilter === 'draft' ? 'active' : ''}
            onClick={() => setStatusFilter('draft')}
          >
            待補全草稿
            {draftCount > 0 && <span className="tab-badge">{draftCount}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={statusFilter === 'reviewed'}
            className={statusFilter === 'reviewed' ? 'active' : ''}
            onClick={() => setStatusFilter('reviewed')}
          >
            已整理
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={statusFilter === 'all'}
            className={statusFilter === 'all' ? 'active' : ''}
            onClick={() => setStatusFilter('all')}
          >
            全部
          </button>
        </div>

        <button
          type="button"
          className="export-trigger-btn"
          onClick={() => setShowExportModal(true)}
        >
          <Download size={15} />
          <span>匯出 / 匯入</span>
        </button>
      </div>

      {/* Enrichment queue status banner */}
      {(pendingJobCount > 0 || failedJobCount > 0) && (
        <div className="enrichment-banner">
          <div className="enrichment-banner-text">
            <strong>背景補齊佇列</strong>
            <span>
              {pendingJobCount > 0 ? `待補齊 ${pendingJobCount} 項` : ''}
              {pendingJobCount > 0 && failedJobCount > 0 ? ' · ' : ''}
              {failedJobCount > 0 ? `暫時失敗 ${failedJobCount} 項` : ''}
              {!isOnline ? '（離線中，連網後自動補齊）' : ''}
            </span>
          </div>
          <button
            type="button"
            className="sync-now-btn"
            disabled={!isOnline || isSyncing}
            onClick={() => void onTriggerSync(failedJobCount > 0)}
          >
            <RefreshCw size={14} className={isSyncing ? 'spin' : ''} />
            <span>{isSyncing ? '補齊中...' : '立即補齊'}</span>
          </button>
        </div>
      )}

      {/* Search & batch filters */}
      <div className="filter-bar">
        <div className="search-box">
          <Search size={14} />
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="搜尋備註、地名、時段、行程..."
          />
        </div>

        <div className="filter-selects">
          <Filter size={13} className="text-muted" />
          <select
            aria-label="依幣別篩選"
            value={currencyFilter}
            onChange={(e) =>
              setCurrencyFilter(e.target.value as CurrencyCode | 'ALL')
            }
          >
            <option value="ALL">全部幣別</option>
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="依特徵篩選"
            value={extraFilter}
            onChange={(e) => setExtraFilter(e.target.value as ExtraFilter)}
          >
            <option value="all">全部條件</option>
            <option value="has_media">有照片 / 語音</option>
            <option value="pending_enrichment">待補齊地名/匯率</option>
          </select>
        </div>
      </div>

      {/* Summary strip */}
      <div className="summary-strip">
        <span>共 {visibleExpenses.length} 筆回憶卡片</span>
        <strong>合計約 NT$ {totalTwdVisible.toLocaleString()}</strong>
      </div>

      {/* Multi-select batch action bar */}
      {selectedIds.length > 0 && (
        <div className="batch-action-bar">
          <span>已選 {selectedIds.length} 筆</span>
          <div className="batch-btns">
            <button
              type="button"
              className="batch-btn"
              disabled={selectedIds.length < 2}
              onClick={() => void handleMergeSelected()}
            >
              <Layers size={14} />
              <span>合併同店明細</span>
            </button>
            <button
              type="button"
              className="batch-btn primary"
              onClick={() => void handleBatchReview()}
            >
              <CheckCheck size={14} />
              <span>批次已整理</span>
            </button>
            <button
              type="button"
              className="batch-btn ghost"
              onClick={() => setSelectedIds([])}
              aria-label="取消全選"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Memory Cards List */}
      <div className="memory-list">
        {visibleExpenses.length === 0 ? (
          <div className="empty-state">
            <p>
              {statusFilter === 'draft'
                ? '目前沒有待補全草稿，旅途帳目都整理完囉！'
                : '找不到符合條件的消費紀錄'}
            </p>
          </div>
        ) : (
          visibleExpenses.map((exp) => (
            <MemoryCard
              key={exp.id}
              expense={exp}
              selected={selectedIds.includes(exp.id)}
              onToggleSelect={handleToggleSelect}
              onOpenPhoto={setLightboxPhoto}
            />
          ))
        )}
      </div>

      {toast && <div className="review-toast">{toast}</div>}

      {showExportModal && (
        <ExportImportModal onClose={() => setShowExportModal(false)} />
      )}

      {lightboxPhoto && (
        <div
          className="lightbox-backdrop"
          onClick={() => setLightboxPhoto(null)}
          role="dialog"
          aria-label="預覽照片"
        >
          <img src={lightboxPhoto} alt="消費照片大圖" />
        </div>
      )}
    </section>
  );
};
