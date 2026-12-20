import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, inr, dt, optimistic } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Modal, StatusBadge, PayBadge, Empty } from '../components/ui';
import { useApp } from '../App';

function CustomerDetail({ id, onClose }) {
  const { data, loading, reload, setData } = useApi(`/admin/customers/${id}`);
  const navigate = useNavigate();
  const { toast, isSuper } = useApp();
  if (loading && !data) return <Modal title="Customer" onClose={onClose}><Loader /></Modal>;
  const { customer: c, orders } = data;
  const a = c.address;
  const toggle = async () => {
    try {
      await optimistic(
        setData,
        (d) => ({ ...d, customer: { ...d.customer, isActive: !c.isActive } }),
        () => api(`/admin/customers/${c.id}`, { method: 'PATCH', body: { isActive: !c.isActive } })
      );
      toast(c.isActive ? 'Account disabled' : 'Account enabled', 'success');
    } catch (e) {
      toast(e.message, 'danger');
    }
  };
  return (
    <Modal title={c.name} onClose={onClose} wide>
      <div className="grid-3 tight">
        <div className="card flat"><small className="muted">Mobile</small><div><a href={`tel:${c.mobile}`}>{c.mobile}</a></div></div>
        <div className="card flat"><small className="muted">Orders</small><div><strong>{c.orderCount}</strong></div></div>
        <div className="card flat"><small className="muted">Total spent (delivered)</small><div><strong>{inr(c.totalSpent)}</strong></div></div>
      </div>
      <div className="card flat">
        <h4>Delivery address</h4>
        <p>{[a.line1, a.line2, a.landmark && `Near ${a.landmark}`].filter(Boolean).join(', ')}<br />{a.city}, {a.state} – {a.pincode}</p>
        <p className="muted small">Registered {dt(c.createdAt)}{c.dob && ` · DOB ${c.dob}`}{c.branchName && ` · Shops at ${c.branchName}`}</p>
        {isSuper && <button className={`btn sm ${c.isActive ? 'ghost danger' : 'success'}`} onClick={toggle}>{c.isActive ? 'Disable account' : 'Enable account'}</button>}
      </div>
      <h4>Order history</h4>
      {orders.length === 0 ? <p className="muted">No orders yet.</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Order</th><th>Branch</th><th>Placed</th><th>Delivery</th><th>Value</th><th>Payment</th><th>Status</th></tr></thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="clickable" onClick={() => navigate(`/orders?open=${o.id}`)}>
                  <td className="mono">{o.orderNo}</td>
                  <td>{o.branchName || '—'}</td>
                  <td className="muted">{dt(o.createdAt)}</td>
                  <td>{o.deliveryType === 'IMMEDIATE' ? '⚡ Immediate' : `📅 ${o.deliveryDate}`}</td>
                  <td>{inr(o.total)}</td>
                  <td><PayBadge order={o} /></td>
                  <td><StatusBadge status={o.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

export default function Customers() {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  const { data, error, loading, reload } = useApi(`/admin/customers${search ? `?search=${encodeURIComponent(search)}` : ''}`);
  const { branch, branchName } = useApp();
  return (
    <>
      <PageHead title="Customers" subtitle={data ? `${data.customers.length} ${branch ? `at ${branchName(branch)} (chose it or ordered there)` : 'registered'}` : ''} />
      <div className="toolbar">
        <input type="search" placeholder="Search name, mobile, city or PIN…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loader /> : data && data.customers.length === 0 ? <Empty icon="👥" title="No customers yet" /> : data && (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Mobile</th><th>Area</th><th>Branch</th><th>Orders</th><th>Spent</th><th>Last order</th><th>Joined</th></tr></thead>
              <tbody>
                {data.customers.map((c) => (
                  <tr key={c.id} className="clickable" onClick={() => setOpen(c.id)}>
                    <td><div className="row"><span className="avatar sm">{c.name[0]}</span>{c.name}{!c.isActive && <span className="badge tone-red">Disabled</span>}</div></td>
                    <td>{c.mobile}</td>
                    <td>{c.address.city} · {c.address.pincode}</td>
                    <td>{c.branchName ? <span className="branch-tag">{c.branchName}</span> : <span className="muted">—</span>}</td>
                    <td>{c.orderCount}</td>
                    <td>{inr(c.totalSpent)}</td>
                    <td className="muted">{c.lastOrderAt ? dt(c.lastOrderAt) : '—'}</td>
                    <td className="muted">{dt(c.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {open && <CustomerDetail id={open} onClose={() => { setOpen(null); reload(); }} />}
    </>
  );
}
