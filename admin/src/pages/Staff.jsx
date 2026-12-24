import { useState } from 'react';
import { api, dt } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Modal, Field, Empty } from '../components/ui';
import { useApp } from '../App';

const EMPTY = { name: '', email: '', role: 'BRANCH_MANAGER', branchId: '', phone: '', password: '' };
const ROLES = { SUPER_ADMIN: ['Super Admin', 'tone-violet'], BRANCH_MANAGER: ['Branch manager', 'tone-blue'], DELIVERY_PARTNER: ['Delivery partner', 'tone-teal'] };

// Super Admin only: logins for branch managers, delivery partners and other Super Admins.
export default function Staff() {
  const { data, error, loading, reload } = useApi('/admin/staff');
  const { branches, admin, toast } = useApp();
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...edit, branchId: edit.branchId ? Number(edit.branchId) : null, password: edit.password || undefined };
      if (edit.id) await api(`/admin/staff/${edit.id}`, { method: 'PUT', body });
      else await api('/admin/staff', { method: 'POST', body });
      setEdit(null);
      reload();
      toast('Login saved. Share the email and password with them privately.', 'success');
    } catch (err) {
      toast(err.message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s) => {
    if (!window.confirm(`Delete the login for ${s.name}? They will be signed out.`)) return;
    try {
      await api(`/admin/staff/${s.id}`, { method: 'DELETE' });
      reload();
      toast('Login deleted', 'success');
    } catch (e) {
      toast(e.message, 'danger');
    }
  };

  return (
    <>
      <PageHead title="Staff" subtitle="Branch managers manage only their own branch; delivery partners see only their own deliveries, in the app">
        <button className="btn primary" onClick={() => setEdit(EMPTY)}>＋ Add login</button>
      </PageHead>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loader /> : data.staff.length === 0 ? <Empty icon="🧑‍💼" title="No staff yet" /> : (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Branch</th><th>Added</th><th /></tr></thead>
              <tbody>
                {data.staff.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.name}</strong>{s.id === admin.id && <small className="muted"> (you)</small>}</td>
                    <td>{s.email}</td>
                    <td><span className={`badge ${ROLES[s.role][1]}`}>{ROLES[s.role][0]}</span>{s.phone && <><br /><small className="muted">📞 {s.phone}</small></>}</td>
                    <td>{s.branchName ? <span className="branch-tag">🏬 {s.branchName}</span> : <span className="muted">All branches</span>}</td>
                    <td className="muted">{dt(s.createdAt)}</td>
                    <td>
                      <div className="row">
                        <button className="btn ghost sm" onClick={() => setEdit({ ...s, branchId: s.branchId || '', phone: s.phone || '', password: '' })}>Edit</button>
                        {s.id !== admin.id && <button className="btn ghost sm danger" onClick={() => remove(s)}>Delete</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {edit && (
        <Modal title={edit.id ? `Edit ${edit.name}` : 'Add login'} onClose={() => setEdit(null)}
          footer={<><button className="btn ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary" form="sf" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
          <form id="sf" onSubmit={save} className="form-grid">
            <Field label="Name *"><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></Field>
            <Field label="Email (login) *"><input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} required /></Field>
            <Field label="Role">
              <select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>
                <option value="BRANCH_MANAGER">Branch manager</option>
                <option value="DELIVERY_PARTNER">Delivery partner</option>
                <option value="SUPER_ADMIN">Super Admin (all branches)</option>
              </select>
            </Field>
            {edit.role !== 'SUPER_ADMIN' && (
              <Field label="Branch *">
                <select value={edit.branchId} onChange={(e) => setEdit({ ...edit, branchId: e.target.value })} required>
                  <option value="">Choose…</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </Field>
            )}
            {edit.role === 'DELIVERY_PARTNER' && (
              <Field label="Mobile number" hint="Customers can call it while their order is on the way. Leave empty to hide it." span>
                <input type="tel" inputMode="numeric" placeholder="10-digit number" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
              </Field>
            )}
            <Field label={edit.id ? 'New password (leave empty to keep)' : 'Password *'} hint="At least 8 characters" span>
              <input type="password" autoComplete="new-password" minLength={8} required={!edit.id} value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} />
            </Field>
          </form>
        </Modal>
      )}
    </>
  );
}
