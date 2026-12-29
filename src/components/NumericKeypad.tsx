import React from 'react';
import { Check, Delete } from 'lucide-react';

interface NumericKeypadProps {
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onSave: () => void;
  canSave: boolean;
  saving: boolean;
}

export const NumericKeypad: React.FC<NumericKeypadProps> = ({
  onDigit,
  onBackspace,
  onClear,
  onSave,
  canSave,
  saving,
}) => {
  return (
    <div className="keypad-grid" role="group" aria-label="快速數字鍵盤">
      <button type="button" className="key-btn" onClick={() => onDigit('7')}>
        7
      </button>
      <button type="button" className="key-btn" onClick={() => onDigit('8')}>
        8
      </button>
      <button type="button" className="key-btn" onClick={() => onDigit('9')}>
        9
      </button>
      <button
        type="button"
        className="key-btn key-util"
        onClick={onBackspace}
        aria-label="退格"
      >
        <Delete size={22} />
      </button>

      <button type="button" className="key-btn" onClick={() => onDigit('4')}>
        4
      </button>
      <button type="button" className="key-btn" onClick={() => onDigit('5')}>
        5
      </button>
      <button type="button" className="key-btn" onClick={() => onDigit('6')}>
        6
      </button>
      <button
        type="button"
        className="key-btn key-util"
        onClick={onClear}
        aria-label="清除金額"
      >
        C
      </button>

      <button type="button" className="key-btn" onClick={() => onDigit('1')}>
        1
      </button>
      <button type="button" className="key-btn" onClick={() => onDigit('2')}>
        2
      </button>
      <button type="button" className="key-btn" onClick={() => onDigit('3')}>
        3
      </button>
      <button
        type="button"
        className="key-btn key-util"
        onClick={() => onDigit('00')}
      >
        00
      </button>

      <button type="button" className="key-btn" onClick={() => onDigit('.')}>
        .
      </button>
      <button type="button" className="key-btn" onClick={() => onDigit('0')}>
        0
      </button>
      <button
        type="button"
        className={`key-btn key-save ${canSave ? 'ready' : ''}`}
        onClick={onSave}
        disabled={!canSave || saving}
        aria-label="儲存草稿"
      >
        <Check size={20} strokeWidth={2.8} />
        <span>{saving ? '儲存中' : '記一筆'}</span>
      </button>
    </div>
  );
};
