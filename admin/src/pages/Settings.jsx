import { useEffect, useState } from 'react';
import { api } from '../api';
import { useApi, Loader, PageHead, Field } from '../components/ui';
import { useApp } from '../App';

export default function Settings() {
  const { isSuper } = useApp();
  const { data, loading } = useApi(isSuper ? '/admin/settings' : null);
  const [s, setS] = useState(null);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const { toast } = useApp();
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? String(e.target.checked) : e.target.value });
  useEffect(() => { if (data) setS(data.settings); }, [data]);
  if (isSuper && (loading || !s)) return <Loader />;
  const save = async (e) => {
    e.preventDefault();
    try {
      const d = await api('/admin/settings', { method: 'PUT', body: s });
      setS(d.settings);
      toast('Settings saved', 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
  };

  const changePw = async (e) => {
    e.preventDefault();
    try {
      await api('/admin/me/password', { method: 'PUT', body: pw });
      setPw({ currentPassword: '', newPassword: '' });
      toast('Password changed', 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
  };

  return (
    <>
      <PageHead title="Settings" subtitle={isSuper ? 'Store-wide settings. Each branch\'s hours, delivery area and immediate delivery are on the Branches page.' : ''} />
      {isSuper && <form className="card form-grid pad-lg" onSubmit={save}>
        <h3 className="span-2">Store</h3>
        <Field label="Store name"><input value={s.store_name} onChange={set('store_name')} /></Field>
        <Field label="Store phone"><input value={s.store_phone} onChange={set('store_phone')} /></Field>
        <Field label="Store UPI ID" hint="Shown to customers who choose UPI on delivery"><input value={s.store_upi_id} onChange={set('store_upi_id')} /></Field>
        <Field label="Serviceable PIN codes (all branches)" hint="Comma separated. Leave empty to accept all. Each branch can narrow this on the Branches page."><input value={s.serviceable_pincodes} onChange={set('serviceable_pincodes')} placeholder="600040, 600041" /></Field>

        <h3 className="span-2">Delivery & charges (₹)</h3>
        <label className="check span-2"><input type="checkbox" checked={s.immediate_enabled === 'true'} onChange={set('immediate_enabled')} /> Immediate delivery enabled (switch off to pause it at every branch)</label>
        <Field label="Immediate delivery charge"><input type="number" min="0" value={s.immediate_charge} onChange={set('immediate_charge')} /></Field>
        <Field label="Regular delivery charge"><input type="number" min="0" value={s.regular_charge} onChange={set('regular_charge')} /></Field>
        <Field label="Free regular delivery above"><input type="number" min="0" value={s.free_delivery_above} onChange={set('free_delivery_above')} /></Field>
        <Field label="Minimum order amount"><input type="number" min="0" value={s.min_order_amount} onChange={set('min_order_amount')} /></Field>
        <Field label="Booking window (days ahead)"><input type="number" min="1" max="30" value={s.booking_days_ahead} onChange={set('booking_days_ahead')} /></Field>
        <Field label="Slot cut-off (minutes before slot start)"><input type="number" min="0" value={s.slot_cutoff_minutes} onChange={set('slot_cutoff_minutes')} /></Field>

        <h3 className="span-2">Customer app</h3>
        <Field label="Return to Home after (minutes away)" hint="A customer who comes back to the app sooner continues where they left off. After this long, the app opens on Home. They stay logged in and keep their cart."><input type="number" required min="1" max="120" step="1" value={s.return_home_minutes} onChange={set('return_home_minutes')} /></Field>
        <div className="span-2"><button className="btn primary">Save settings</button></div>
      </form>}

      <form className="card form-grid pad-lg" onSubmit={changePw}>
        <h3 className="span-2">Change your password</h3>
        <Field label="Current password"><input type="password" required value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
        <Field label="New password (min 8)"><input type="password" required minLength={8} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
        <div className="span-2"><button className="btn primary">Change password</button></div>
      </form>
    </>
  );
}
