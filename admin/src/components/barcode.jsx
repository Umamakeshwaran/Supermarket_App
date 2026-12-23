import { useEffect, useRef, useState } from 'react';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { Modal } from './ui';

// The barcode reader (about 1 MB) loads the first time someone scans, from this site rather than a CDN.
let reader;
function loadReader() {
  reader ||= import('zxing-wasm/reader')
    .then(async (m) => {
      await m.prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) }, fireImmediately: true });
      // Shop barcodes: EAN/UPC, Code 128, Code 39, ITF and so on (all "linear" formats).
      return async (image) => (await m.readBarcodes(image, { formats: ['AllLinear'], maxNumberOfSymbols: 1, tryHarder: true })).find((r) => r.isValid)?.text;
    })
    .catch((e) => {
      reader = null; // let the next attempt try again
      throw e;
    });
  return reader;
}

/** Camera barcode scanner. Falls back to a photo when there is no camera or permission. */
export function BarcodeScanner({ onScan, onClose }) {
  const video = useRef(null);
  const [status, setStatus] = useState('Starting the camera…');
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const cb = useRef({});
  cb.current = { onScan, onClose };

  useEffect(() => {
    let stopped = false;
    let stream;
    let timer;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        return setError('This browser can\'t open the camera on this page. Use a photo of the barcode instead.');
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (e) {
        if (stopped) return;
        return setError(e.name === 'NotAllowedError' ? 'Camera access is blocked. Allow it in the browser\'s site settings, or use a photo.'
          : e.name === 'NotFoundError' ? 'No camera found. Use a photo of the barcode instead.'
            : 'The camera could not start. Close other apps using it, or use a photo.');
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const v = video.current;
      v.srcObject = stream;
      setLive(true);
      try {
        await v.play();
        const read = await loadReader();
        if (stopped) return;
        setStatus('Hold the barcode inside the frame');
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        let last = '';
        const tick = async () => {
          if (stopped) return;
          if (v.videoWidth) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            ctx.drawImage(v, 0, 0);
            const code = await read(ctx.getImageData(0, 0, canvas.width, canvas.height)).catch(() => null);
            if (stopped) return;
            // Two matching reads in a row, so a blurred frame can't give a wrong code.
            if (code && code === last) {
              navigator.vibrate?.(60);
              return cb.current.onScan(code);
            }
            if (code) last = code;
          }
          timer = setTimeout(tick, 120);
        };
        tick();
      } catch {
        if (!stopped) setError('The scanner could not load. Check the connection and try again.');
      }
    };
    start();
    // Escape closes only the scanner, not the product form underneath.
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      cb.current.onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);

  const fromPhoto = async (file) => {
    if (!file) return;
    setError('');
    setStatus('Reading the photo…');
    try {
      const code = await (await loadReader())(file);
      if (code) return onScan(code);
      setError('No barcode found in that photo. Take it closer, straight on and in good light.');
    } catch {
      setError('That photo could not be read. Try another one.');
    }
    setStatus('Hold the barcode inside the frame');
  };

  return (
    <Modal title="Scan barcode" onClose={onClose}
      footer={(
        <>
          <label className="btn ghost">🖼 Use a photo<input type="file" accept="image/*" hidden onChange={(e) => { fromPhoto(e.target.files[0]); e.target.value = ''; }} /></label>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </>
      )}>
      {error && <div className="alert warn" role="alert">{error}</div>}
      <div className="scan-view" hidden={!live}>
        <video ref={video} muted playsInline />
        <span className="scan-frame" aria-hidden="true" />
      </div>
      {!error && <p className="muted scan-status" aria-live="polite">{status}</p>}
    </Modal>
  );
}

/** Product search by name or barcode, with a camera button. */
export function SearchBox({ value, onChange }) {
  const [scanning, setScanning] = useState(false);
  return (
    <>
      <input type="search" placeholder="Search by name or barcode…" aria-label="Search by name or barcode" value={value} onChange={(e) => onChange(e.target.value)}
        // Handheld scanners end with Enter: select the text so the next scan replaces it.
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.select()} />
      <button type="button" className="btn ghost" onClick={() => setScanning(true)}>📷 Scan</button>
      {scanning && <BarcodeScanner onClose={() => setScanning(false)} onScan={(c) => { setScanning(false); onChange(c); }} />}
    </>
  );
}
