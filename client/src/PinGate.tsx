import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { loginWithPin } from './api';

const PIN_LENGTH = 6;
const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['', '0', 'backspace'],
] as const;

interface PinGateProps {
  onSuccess: () => void;
}

export function PinGate({ onSuccess }: PinGateProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  const submitPin = useCallback(async (value: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const result = await loginWithPin(value);
      if (result.ok) {
        onSuccess();
      } else {
        setError(result.error);
        setPin('');
        setShakeKey((k) => k + 1);
      }
    } catch {
      setError('Błąd połączenia z serwerem');
      setPin('');
      setShakeKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  }, [onSuccess]);

  const handleDigit = useCallback((digit: string) => {
    if (submitting) return;
    setError(null);
    setPin((prev) => {
      if (prev.length >= PIN_LENGTH) return prev;
      const next = prev + digit;
      if (next.length === PIN_LENGTH) {
        void submitPin(next);
      }
      return next;
    });
  }, [submitting, submitPin]);

  const handleBackspace = useCallback(() => {
    if (submitting) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  }, [submitting]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (submitting) return;
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submitting, handleDigit, handleBackspace]);

  return (
    <div className="pin-gate">
      <motion.div
        key={shakeKey}
        className="pin-card"
        initial={shakeKey > 0 ? { x: 0 } : { opacity: 0, y: 12 }}
        animate={shakeKey > 0 ? { x: [-8, 8, -6, 6, -3, 3, 0] } : { opacity: 1, y: 0 }}
        transition={shakeKey > 0 ? { duration: 0.35 } : { duration: 0.25 }}
      >
        <h1 className="pin-title">Wpisz PIN</h1>
        <p className="pin-subtitle">Podaj 6-cyfrowy kod dostępu</p>

        <div className="pin-dots" aria-label={`Wpisano ${pin.length} z ${PIN_LENGTH} cyfr`}>
          {Array.from({ length: PIN_LENGTH }).map((_, i) => (
            <div
              key={i}
              className={`pin-dot${i < pin.length ? ' pin-dot-filled' : ''}${i === pin.length && !submitting ? ' pin-dot-active' : ''}`}
            />
          ))}
        </div>

        <div className="pin-status" role="alert" aria-live="polite">
          {submitting ? (
            <span className="pin-loading">Sprawdzanie…</span>
          ) : error ? (
            <span className="pin-error">{error}</span>
          ) : null}
        </div>

        <div className="pin-keypad" role="group" aria-label="Klawiatura numeryczna">
          {KEYPAD_ROWS.flat().map((key, idx) => {
            if (key === '') {
              return <div key={`empty-${idx}`} className="pin-key-spacer" aria-hidden="true" />;
            }
            if (key === 'backspace') {
              return (
                <button
                  key="backspace"
                  type="button"
                  className="pin-key pin-key-action"
                  onClick={handleBackspace}
                  disabled={submitting || pin.length === 0}
                  aria-label="Usuń cyfrę"
                >
                  ⌫
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                className="pin-key"
                onClick={() => handleDigit(key)}
                disabled={submitting}
              >
                {key}
              </button>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
}
