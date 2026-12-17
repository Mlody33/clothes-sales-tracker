import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { loginWithPin } from './api';

const PIN_LENGTH = 6;

interface PinGateProps {
  onSuccess: () => void;
}

export function PinGate({ onSuccess }: PinGateProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  function focusInput() {
    const el = inputRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    // Ensure caret stays at the end
    const len = el.value.length;
    el.setSelectionRange?.(len, len);
  }

  useEffect(() => {
    focusInput();
    const t = setTimeout(focusInput, 100);
    return () => clearTimeout(t);
  }, []);

  async function submitPin(value: string) {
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
        requestAnimationFrame(focusInput);
      }
    } catch {
      setError('Błąd połączenia z serwerem');
      setPin('');
      setShakeKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (submitting) return;
    const digits = e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH);
    setPin(digits);
    if (error) setError(null);
    if (digits.length === PIN_LENGTH) {
      void submitPin(digits);
    }
  }

  return (
    <div className="pin-gate" onClick={focusInput}>
      <motion.div
        key={shakeKey}
        className="pin-card"
        initial={shakeKey > 0 ? { x: 0 } : { opacity: 0, y: 12 }}
        animate={shakeKey > 0 ? { x: [-8, 8, -6, 6, -3, 3, 0] } : { opacity: 1, y: 0 }}
        transition={shakeKey > 0 ? { duration: 0.35 } : { duration: 0.25 }}
      >
        <h1 className="pin-title">Wpisz PIN</h1>
        <p className="pin-subtitle">Podaj 6-cyfrowy kod dostępu</p>

        <label className="pin-input-wrap" htmlFor="pin-input">
          <div className="pin-dots" aria-hidden="true">
            {Array.from({ length: PIN_LENGTH }).map((_, i) => (
              <div
                key={i}
                className={`pin-dot${i < pin.length ? ' pin-dot-filled' : ''}${i === pin.length && !submitting ? ' pin-dot-active' : ''}`}
              />
            ))}
          </div>

          <input
            id="pin-input"
            ref={inputRef}
            type="tel"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            enterKeyHint="done"
            autoFocus
            aria-label="Kod PIN (6 cyfr)"
            className="pin-hidden-input"
            value={pin}
            onChange={handleChange}
            disabled={submitting}
            maxLength={PIN_LENGTH}
          />
        </label>

        <div className="pin-status" role="alert" aria-live="polite">
          {submitting ? (
            <span className="pin-loading">Sprawdzanie…</span>
          ) : error ? (
            <span className="pin-error">{error}</span>
          ) : null}
        </div>
      </motion.div>
    </div>
  );
}
