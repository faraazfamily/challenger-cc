import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { t, tx } from '../i18n';
import './admin.css';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const expired = useSearchParams()[0].get('expired') === '1';

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    try {
      const res = await api.login(username, password);
      localStorage.setItem('cc_token', res.token);
      navigate('/admin');
    } catch (err) {
      setError(tx(err.message));
    }
  }

  return (
    <div className="container login-page">
      <form className="card login-box" onSubmit={handleSubmit}>
        <span className="login-icon"><ShieldCheck size={26} aria-hidden="true" /></span>
        <h2>{t('k_admin_login')}</h2>
        {expired && <div className="review-note">{t('k_login_expired')}</div>}
        <div className="form-group">
          <label>{t('k_username')}</label>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required />
        </div>
        <div className="form-group">
          <label>{t('k_password')}</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </div>
        {error && <div className="error-text">{error}</div>}
        <button className="btn btn-primary" type="submit" style={{ width: '100%' }}>{t('k_log_in')}</button>
      </form>
    </div>
  );
}
