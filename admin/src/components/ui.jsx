import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, STATUS } from '../api';

export function useApi(path, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const load = useCallback(async () => {
    // Typing (or a barcode scanner) can start many loads at once: only the newest answer counts.
    const n = ++seq.current;
    if (!path) return;
    setLoading(true);
    try {
      const d = await api(path);
      if (n !== seq.current) return;
      setData(d);
      setError(null);
    } catch (e) {
      if (n === seq.current) setError(e.message);
    } finally {
      if (n === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, loading, reload: load, setData };
}

export function StatusBadge({ status }) {
  const s = STATUS[status] || { label: status, tone: 'gray' };
  return <span className={`badge tone-${s.tone}`}>{s.label}</span>;
}

export function PayBadge({ order }) {
  return order.paymentStatus === 'PAID' ? (
    <span className="badge tone-green">Paid · {order.paymentMethod}</span>
  ) : (
    <span className="badge tone-amber">Pay on delivery · {order.paymentPreference}</span>
  );
}

export function StockBadge({ status, stock }) {
  if (status === 'OUT_OF_STOCK') return <span className="badge tone-red">Out of stock</span>;
  if (status === 'LOW_STOCK') return <span className="badge tone-amber">Low · {stock}</span>;
  return <span className="badge tone-green">{stock} in stock</span>;
}

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export function Field({ label, hint, children, span }) {
  return (
    <label className={`field ${span ? 'span-2' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Empty({ icon = '📭', title, children }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Loader() {
  return <div className="loader"><span /><span /><span /></div>;
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="alert error">
      {error} {onRetry && <button className="link" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function PageHead({ title, subtitle, children }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      <div className="page-actions">{children}</div>
    </div>
  );
}

export function Thumb({ imageUrl, emoji, size = 40 }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="thumb" style={{ width: size, height: size, fontSize: size * 0.55 }}>
      {imageUrl && !failed ? <img src={imageUrl} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : emoji || '🛒'}
    </div>
  );
}
