import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import {
  retryFailedEnrichmentJobs,
  runEnrichmentQueue,
} from '../enrichment/enrichmentQueue';

export function useOnlineEnrichment() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isSyncing, setIsSyncing] = useState(false);

  const pendingJobCount =
    useLiveQuery(
      () =>
        db.enrichmentJobs
          .where('status')
          .anyOf(['pending', 'running'])
          .count(),
      []
    ) ?? 0;

  const failedJobCount =
    useLiveQuery(
      () => db.enrichmentJobs.where('status').equals('failed').count(),
      []
    ) ?? 0;

  const triggerSync = useCallback(async (includeFailed = false) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    setIsSyncing(true);
    try {
      if (includeFailed) {
        await retryFailedEnrichmentJobs();
      } else {
        await runEnrichmentQueue();
      }
    } finally {
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void triggerSync(false);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Run once on startup if online
    if (navigator.onLine) {
      void triggerSync(false);
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [triggerSync]);

  return {
    isOnline,
    isSyncing,
    pendingJobCount,
    failedJobCount,
    triggerSync,
  };
}
