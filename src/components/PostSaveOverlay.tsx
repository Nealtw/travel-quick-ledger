import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Camera, CheckCircle2, Mic, Square } from 'lucide-react';
import {
  attachAudioToExpense,
  attachPhotoToExpense,
} from '../db/expenseRepository';
import { blobToDataUrl, compressImageToDataUrl } from '../services/mediaUtils';
import type { ExpenseRecord } from '../types/schema';
import { CURRENCY_MAP } from '../types/schema';

interface PostSaveOverlayProps {
  expense: ExpenseRecord;
  onDismiss: () => void;
}

const AUTO_DISMISS_MS = 2000;
const MAX_VOICE_MS = 3000;

export const PostSaveOverlay: React.FC<PostSaveOverlayProps> = ({
  expense,
  onDismiss,
}) => {
  const [paused, setPaused] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [voiceCountdown, setVoiceCountdown] = useState(3.0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);

  useEffect(() => {
    if (paused || recording) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [paused, recording, onDismiss]);

  useEffect(() => {
    return () => {
      if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current);
      if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  const handlePhotoButtonClick = () => {
    setPaused(true);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setPaused(false);
      return;
    }
    try {
      setStatusMessage('壓縮並儲存照片中...');
      const dataUrl = await compressImageToDataUrl(file);
      await attachPhotoToExpense(expense.id, dataUrl);
      setStatusMessage('已補拍照片！');
      window.setTimeout(() => onDismiss(), 700);
    } catch {
      setStatusMessage('照片儲存失敗');
      setPaused(false);
    }
  };

  const stopRecording = () => {
    if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current);
    if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleVoiceClick = async () => {
    if (recording) {
      stopRecording();
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setPaused(true);
      setStatusMessage('此瀏覽器不支援語音錄製');
      window.setTimeout(() => onDismiss(), 1200);
      return;
    }

    try {
      setPaused(true);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorderRef.current = recorder;
      recordStartRef.current = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const durationMs = Math.min(
          MAX_VOICE_MS,
          Math.max(300, Date.now() - recordStartRef.current)
        );
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        try {
          const dataUrl = await blobToDataUrl(blob);
          await attachAudioToExpense(expense.id, dataUrl, durationMs);
          setStatusMessage('已儲存 3 秒語音備忘！');
          window.setTimeout(() => onDismiss(), 700);
        } catch {
          setStatusMessage('語音儲存失敗');
          setPaused(false);
        }
      };

      recorder.start();
      setRecording(true);
      setVoiceCountdown(3.0);

      countdownTimerRef.current = window.setInterval(() => {
        const left = Math.max(
          0,
          (MAX_VOICE_MS - (Date.now() - recordStartRef.current)) / 1000
        );
        setVoiceCountdown(left);
      }, 100);

      stopTimerRef.current = window.setTimeout(() => {
        stopRecording();
      }, MAX_VOICE_MS);
    } catch {
      setStatusMessage('麥克風權限未授權');
      window.setTimeout(() => onDismiss(), 1200);
    }
  };

  const currencyMeta = CURRENCY_MAP[expense.currency];

  return (
    <div
      className="post-save-overlay"
      role="status"
      aria-live="polite"
      onPointerDown={() => {
        if (!paused) setPaused(true);
      }}
    >
      <div className="post-save-card">
        {!paused && !recording && <div className="post-save-progress" />}

        <div className="post-save-header">
          <div className="post-save-title">
            <CheckCircle2 size={18} className="text-emerald" />
            <span>
              已存草稿 {currencyMeta.symbol}
              {expense.amount.toLocaleString()}
              {expense.rawNote ? ` · ${expense.rawNote}` : ''}
            </span>
          </div>
          {statusMessage && (
            <span className="post-save-status">{statusMessage}</span>
          )}
        </div>

        <div className="post-save-actions">
          <button
            type="button"
            className="overlay-action-btn"
            onClick={handlePhotoButtonClick}
          >
            <Camera size={16} />
            <span>補拍一張</span>
          </button>

          <button
            type="button"
            className={`overlay-action-btn ${recording ? 'recording' : ''}`}
            onClick={handleVoiceClick}
          >
            {recording ? <Square size={15} /> : <Mic size={16} />}
            <span>
              {recording ? `錄音中 ${voiceCountdown.toFixed(1)}s` : '3秒語音'}
            </span>
          </button>

          <button
            type="button"
            className="overlay-action-btn primary"
            onClick={onDismiss}
          >
            <span>下一筆</span>
            <ArrowRight size={16} />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden-input"
          onChange={handleFileChange}
        />
      </div>
    </div>
  );
};
