import { useEffect, useMemo, useRef, useState } from 'react';
import { receiptHtml } from '../receipt';
import { useApi, Loader, ErrorBox, Modal } from './ui';

const PAPER_KEY = 'fm_receipt_paper'; // this computer's printer: remembered between receipts
const PAPERS = { '80mm': { label: '80 mm receipt', px: 302.4 }, A4: { label: 'A4', px: 793.7 } };

/** Print preview for one order. Only the receipt inside the frame is printed, never the dashboard around it. */
export default function ReceiptModal({ id, onClose }) {
  const { data, error, reload } = useApi(`/admin/orders/${id}`);
  const store = useApi('/store');
  const [paper, setPaper] = useState(() => (localStorage.getItem(PAPER_KEY) === 'A4' ? 'A4' : '80mm'));
  const frame = useRef(null);
  const box = useRef(null);
  const [ready, setReady] = useState(false);
  const [height, setHeight] = useState(400);
  const [scale, setScale] = useState(1);
  const order = data?.order;
  const settled = order && !store.loading; // the store name is nice to have: a failed load must not block printing
  const html = useMemo(() => (settled ? receiptHtml(order, store.data || {}, paper) : ''), [settled, order, store.data, paper]);

  const choose = (p) => {
    if (p === paper) return;
    localStorage.setItem(PAPER_KEY, p);
    setReady(false);
    setPaper(p);
  };

  // Fit the page into the window on small screens (preview only; the print is full size).
  useEffect(() => {
    if (!box.current) return;
    const fit = () => setScale(Math.min(1, box.current.clientWidth / PAPERS[paper].px));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [paper, settled]);

  const title = useRef(document.title);
  useEffect(() => () => { document.title = title.current; }, []);

  // Runs once the receipt and its logo have loaded.
  const loaded = () => {
    const doc = frame.current?.contentDocument;
    if (!doc?.body?.firstElementChild) return;
    const h = Math.ceil(doc.body.getBoundingClientRect().height);
    setHeight(h);
    if (paper === '80mm') {
      // A roll has no fixed length: make the page exactly as long as this receipt, so it prints in one piece.
      const style = doc.createElement('style');
      style.textContent = `@page { size: 80mm ${Math.ceil((h * 25.4) / 96) + 2}mm; margin: 0; }`;
      doc.head.append(style);
    }
    setReady(true);
  };

  const print = () => {
    const w = frame.current.contentWindow;
    // Browsers suggest the page title as the PDF's file name.
    document.title = `Receipt ${order.orderNo}`;
    w.addEventListener('afterprint', () => { document.title = title.current; }, { once: true });
    w.focus();
    w.print();
  };

  return (
    <Modal title={order ? `Receipt · ${order.orderNo}` : 'Receipt'} onClose={onClose} wide
      footer={(
        <>
          <button type="button" className="btn ghost" onClick={onClose}>Close</button>
          <button type="button" className="btn primary" disabled={!ready} onClick={print}>🖨 Print / Save as PDF</button>
        </>
      )}>
      <div className="receipt-tools" role="group" aria-label="Paper size">
        {Object.entries(PAPERS).map(([k, p]) => (
          <button key={k} type="button" className={`tab ${paper === k ? 'active' : ''}`} aria-pressed={paper === k} onClick={() => choose(k)}>{p.label}</button>
        ))}
      </div>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !settled ? <Loader /> : (
        <div className="receipt-preview">
          <div ref={box} className="receipt-fit">
            <div className="receipt-page" style={{ width: PAPERS[paper].px * scale, height: height * scale }}>
              {/* Scripts stay off inside the frame; it only shows and prints. */}
              <iframe key={paper} ref={frame} title={`Receipt ${order.orderNo}`} srcDoc={html} onLoad={loaded} sandbox="allow-same-origin allow-modals" scrolling="no"
                style={{ width: PAPERS[paper].px, height, transform: `scale(${scale})` }} />
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
