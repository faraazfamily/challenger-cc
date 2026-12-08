import { useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { useDialog } from './Dialog';
import { t, tx } from '../i18n';

function tokenUsername() {
  try {
    const token = localStorage.getItem('cc_token') || '';
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).username || '';
  } catch {
    return '';
  }
}

// The same rules the server enforces (auth.go), shown live while typing.
const RULES = [
  ['k_rule_length', (p) => p.length >= 8],
  ['k_rule_capital', (p) => /[A-Z]/.test(p)],
  ['k_rule_small', (p) => /[a-z]/.test(p)],
  ['k_rule_number', (p) => /[0-9]/.test(p)],
];

function PasswordField({ label, value, onChange, autoComplete }) {
  const [show, setShow] = useState(false);
  return (
    <div className="form-group">
      <label>{label}</label>
      <div className="pw-field">
        <input type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} />
        <button type="button" onClick={() => setShow((v) => !v)} aria-label={t(show ? 'k_hide_password' : 'k_show_password')}>
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );
}

export default function AdminAccount() {
  const { toast } = useDialog();
  const [username, setUsername] = useState(tokenUsername());
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const passed = RULES.filter(([, ok]) => ok(next)).length;
  const changingPassword = next.length > 0;

  async function save(e) {
    e.preventDefault();
    setError('');
    if (changingPassword && passed < RULES.length) { setError(t('k_pw_rules_fail')); return; }
    if (changingPassword && next !== repeat) { setError(t('k_pw_mismatch')); return; }
    setBusy(true);
    try {
      const res = await api.changeCredentials({ current_password: current, new_username: username.trim(), new_password: next });
      localStorage.setItem('cc_token', res.token); // older tokens on every device stop working
      setUsername(res.username);
      setCurrent(''); setNext(''); setRepeat('');
      toast(t('k_saved_logged_out'), 'success', 4500);
    } catch (err) {
      setError(tx(err.message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="account-wrap">
      <form className="card account-card" onSubmit={save} autoComplete="off">
        <div className="account-head">
          <span className="login-icon"><KeyRound size={24} aria-hidden="true" /></span>
          <div>
            <h3>{t('k_login_details')}</h3>
            <p>{t('k_login_details_msg')}</p>
          </div>
        </div>

        <div className="form-group">
          <label>{t('k_username')}</label>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
        </div>
        <PasswordField label={t('k_current_password')} value={current} onChange={setCurrent} autoComplete="current-password" />
        <PasswordField label={t('k_new_password')} value={next} onChange={setNext} autoComplete="new-password" />
        {changingPassword && (
          <>
            <div className="pw-meter" aria-hidden="true"><span style={{ width: `${(passed / RULES.length) * 100}%` }} className={passed === RULES.length ? 'ok' : ''} /></div>
            <ul className="pw-rules">
              {RULES.map(([text, ok]) => <li key={text} className={ok(next) ? 'ok' : ''}>{t(text)}</li>)}
            </ul>
            <PasswordField label={t('k_repeat_password')} value={repeat} onChange={setRepeat} autoComplete="new-password" />
          </>
        )}
        {error && <div className="error-text" role="alert">{error}</div>}
        <button className="btn btn-primary account-save" type="submit" disabled={busy || !current}>{t(busy ? 'k_saving' : 'k_save_changes')}</button>
        <p className="account-note"><ShieldCheck size={15} aria-hidden="true" /> {t('k_account_note')}</p>
      </form>
    </div>
  );
}
