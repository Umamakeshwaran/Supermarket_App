import { useEffect, useState } from 'react';
import { api } from '../api';
import { useApi, Loader, PageHead, Field } from '../components/ui';
import { useApp } from '../App';

export default function Settings() {
  const { data, loading } = useApi('/admin/settings');
  const [s, setS] = useState(null);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const { toast } = useApp();
  useEffect(() => { if (data) setS(data.settings); }, [data]);
  if (loading || !s) return <Loader />;
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? String(e.target.checked) : e.target.value });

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
      <PageHead title="Settings" />
      <form className="card form-grid pad-lg" onSubmit={save}>
        <h3 className="span-2">Store</h3>
        <Field label="Store name"><input value={s.store_name} onChange={set('store_name')} /></Field>
        <Field label="Store phone"><input value={s.store_phone} onChange={set('store_phone')} /></Field>
        <Field label="Store UPI ID" hint="Shown to customers who choose UPI on delivery"><input value={s.store_upi_id} onChange={set('store_upi_id')} /></Field>
        <Field label="Serviceable PIN codes" hint="Comma separated. Leave empty to accept all."><input value={s.serviceable_pincodes} onChange={set('serviceable_pincodes')} placeholder="600040, 600041" /></Field>
        <Field label="Opens at"><input type="time" value={s.store_open_time} onChange={set('store_open_time')} /></Field>
        <Field label="Closes at"><input type="time" value={s.store_close_time} onChange={set('store_close_time')} /></Field>

        <h3 className="span-2">Delivery & charges (₹)</h3>
        <label className="check span-2"><input type="checkbox" checked={s.immediate_enabled === 'true'} onChange={set('immediate_enabled')} /> Immediate delivery enabled</label>
        <Field label="Immediate delivery ETA (minutes)"><input type="number" min="5" value={s.immediate_eta_minutes} onChange={set('immediate_eta_minutes')} /></Field>
        <Field label="Immediate delivery charge"><input type="number" min="0" value={s.immediate_charge} onChange={set('immediate_charge')} /></Field>
        <Field label="Regular delivery charge"><input type="number" min="0" value={s.regular_charge} onChange={set('regular_charge')} /></Field>
        <Field label="Free regular delivery above"><input type="number" min="0" value={s.free_delivery_above} onChange={set('free_delivery_above')} /></Field>
        <Field label="Minimum order amount"><input type="number" min="0" value={s.min_order_amount} onChange={set('min_order_amount')} /></Field>
        <Field label="Booking window (days ahead)"><input type="number" min="1" max="30" value={s.booking_days_ahead} onChange={set('booking_days_ahead')} /></Field>
        <Field label="Slot cut-off (minutes before slot start)"><input type="number" min="0" value={s.slot_cutoff_minutes} onChange={set('slot_cutoff_minutes')} /></Field>
        <div className="span-2"><button className="btn primary">Save settings</button></div>
      </form>

      <form className="card form-grid pad-lg" onSubmit={changePw}>
        <h3 className="span-2">Change admin password</h3>
        <Field label="Current password"><input type="password" required value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
        <Field label="New password (min 8)"><input type="password" required minLength={8} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
        <div className="span-2"><button className="btn primary">Change password</button></div>
      </form>
    </>
  );
}
