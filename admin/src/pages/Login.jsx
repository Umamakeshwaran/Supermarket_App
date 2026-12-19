import { useState } from 'react';
import { api } from '../api';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const d = await api('/admin/login', { method: 'POST', body: { email, password } });
      onLogin(d.token, d.admin);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-art">
        <div className="login-emoji">🥦🍎🥛🍞🧃</div>
        <h2>Run your supermarket from one place</h2>
        <p>Orders, inventory, deliveries, customers and sales — live.</p>
      </div>
      <form className="login-card" onSubmit={submit}>
        <div className="brand big">
          <span className="brand-logo">🛒</span>
          <div>
            <strong>FreshMart</strong>
            <small>Super Admin</small>
          </div>
        </div>
        <h1>Sign in</h1>
        {error && <div className="alert error">{error}</div>}
        <label className="field">
          <span className="field-label">Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus autoComplete="username" />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        </label>
        <button className="btn primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}
