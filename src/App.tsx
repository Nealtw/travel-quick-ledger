import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BookOpenCheck,
  RefreshCw,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { db, initializeDatabase } from './db/database';
import { useOnlineEnrichment } from './hooks/useOnlineEnrichment';
import { QuickEntryView } from './components/QuickEntryView';
import { DraftReviewView } from './components/DraftReviewView';
import { registerServiceWorker } from './pwa/registerSW';

type ActiveTab = 'quick' | 'review';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('quick');
  const [swUpdateAction, setSwUpdateAction] = useState<(() => void) | null>(null);

  const { isOnline, isSyncing, pendingJobCount, failedJobCount, triggerSync } =
    useOnlineEnrichment();

  const draftCount =
    useLiveQuery(() => db.expenses.where('status').equals('draft').count(), []) ??
    0;

  useEffect(() => {
    void initializeDatabase();
    registerServiceWorker({
      onUpdateAvailable: (applyUpdate) => {
        setSwUpdateAction(() => applyUpdate);
      },
    });
  }, []);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-group">
          <span className="brand-dot" />
          <h1>旅記快手</h1>
        </div>

        <div className="header-status-group">
          {pendingJobCount > 0 && isOnline && (
            <button
              type="button"
              className="status-chip sync"
              onClick={() => void triggerSync(false)}
              title="點擊立即執行背景補齊"
            >
              <RefreshCw size={12} className={isSyncing ? 'spin' : ''} />
              <span>補齊 {pendingJobCount}</span>
            </button>
          )}

          <span className={`status-chip ${isOnline ? 'online' : 'offline'}`}>
            {isOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
            <span>{isOnline ? '連線' : '離線優先'}</span>
          </span>
        </div>
      </header>

      {swUpdateAction && (
        <div className="sw-update-bar">
          <span>有新版本可用</span>
          <button type="button" onClick={swUpdateAction}>
            立即更新
          </button>
        </div>
      )}

      <main className="app-main">
        {activeTab === 'quick' ? (
          <QuickEntryView
            onExpenseSaved={() => {
              if (navigator.onLine) {
                void triggerSync(false);
              }
            }}
          />
        ) : (
          <DraftReviewView
            isOnline={isOnline}
            isSyncing={isSyncing}
            pendingJobCount={pendingJobCount}
            failedJobCount={failedJobCount}
            onTriggerSync={triggerSync}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="主導覽列">
        <button
          type="button"
          className={`nav-tab ${activeTab === 'quick' ? 'active' : ''}`}
          onClick={() => setActiveTab('quick')}
        >
          <Zap size={20} />
          <span>極速記帳</span>
        </button>

        <button
          type="button"
          className={`nav-tab ${activeTab === 'review' ? 'active' : ''}`}
          onClick={() => setActiveTab('review')}
        >
          <div className="nav-icon-wrap">
            <BookOpenCheck size={20} />
            {draftCount > 0 && <span className="nav-badge">{draftCount}</span>}
          </div>
          <span>待補全草稿</span>
        </button>
      </nav>
    </div>
  );
};

export default App;
