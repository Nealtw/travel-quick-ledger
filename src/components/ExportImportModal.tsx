import React, { useRef, useState } from 'react';
import { Download, FileJson, FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  exportExpensesAsCsv,
  exportExpensesAsJson,
  importExpensesFromCsv,
  importExpensesFromJson,
  triggerFileDownload,
} from '../services/exportImport';

interface ExportImportModalProps {
  onClose: () => void;
}

export const ExportImportModal: React.FC<ExportImportModalProps> = ({
  onClose,
}) => {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const dateStamp = new Date().toISOString().slice(0, 10);

  const handleExportJson = async () => {
    setBusy(true);
    try {
      const json = await exportExpensesAsJson();
      triggerFileDownload(
        json,
        `travel-ledger-backup-${dateStamp}.json`,
        'application/json;charset=utf-8'
      );
      setMessage('已匯出完整 JSON 備份（含照片與語音資料）');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = async () => {
    setBusy(true);
    try {
      const csv = await exportExpensesAsCsv();
      triggerFileDownload(
        csv,
        `travel-ledger-${dateStamp}.csv`,
        'text/csv;charset=utf-8'
      );
      setMessage('已匯出 Excel 相容 UTF-8 CSV 報表');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setMessage(null);

    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.csv')) {
        const res = await importExpensesFromCsv(text);
        setMessage(`CSV 匯入完成：新增 ${res.imported} 筆，略過 ${res.skipped} 筆`);
      } else {
        const res = await importExpensesFromJson(text);
        setMessage(`JSON 匯入完成：更新/新增 ${res.imported} 筆，略過 ${res.skipped} 筆`);
      }
    } catch (err) {
      setMessage(err instanceof Error ? `匯入失敗：${err.message}` : '匯入失敗');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="匯出與匯入">
      <div className="modal-sheet">
        <div className="modal-header">
          <h3>跨裝置備份與匯出</h3>
          <button type="button" className="icon-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <p className="modal-desc">
          所有資料皆優先儲存於本機 IndexedDB。您可隨時匯出 JSON 完整備份（含縮圖與語音）或 CSV 試算表，並在其他裝置匯入合併。
        </p>

        <div className="modal-btn-stack">
          <button
            type="button"
            className="modal-action-btn"
            disabled={busy}
            onClick={() => void handleExportJson()}
          >
            <FileJson size={18} className="text-sky" />
            <div>
              <strong>匯出完整 JSON 備份</strong>
              <span>保留回憶快照、縮圖、語音與合併明細</span>
            </div>
            <Download size={16} />
          </button>

          <button
            type="button"
            className="modal-action-btn"
            disabled={busy}
            onClick={() => void handleExportCsv()}
          >
            <FileSpreadsheet size={18} className="text-emerald" />
            <div>
              <strong>匯出 CSV 試算表</strong>
              <span>適用 Excel / Google Sheets 整理報帳</span>
            </div>
            <Download size={16} />
          </button>

          <button
            type="button"
            className="modal-action-btn"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={18} className="text-amber" />
            <div>
              <strong>匯入 JSON / CSV 檔案</strong>
              <span>自動依 ID 去重合併，不影響現有紀錄</span>
            </div>
          </button>
        </div>

        {message && <div className="modal-feedback">{message}</div>}

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.csv,application/json,text/csv"
          className="hidden-input"
          onChange={handleImportFile}
        />
      </div>
    </div>
  );
};
