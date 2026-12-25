import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Radio, Trash2, KeyRound, PowerOff } from 'lucide-react';
import { useDialog } from './Dialog';
import { api } from '../api';
import { SkeletonRows } from './Feedback';
import { t, tx, formatDate } from '../i18n';
import './club.css';

// Admin > Club: the "live scoring code" the scorer app must give before it can show a match
// live on this website, and the live matches of the last days (with Remove, in case one should
// not be there). The server keeps only a hash of the code, so it cannot be shown again here.
const MIN_CODE = 6;
const MAX_CODE = 64;

export default function AdminLive() {
  const { confirm, toast } = useDialog();
  const [info, setInfo] = useState(null); // { code_set, matches }
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = () => api.getLiveAdmin().then((d) => { setInfo(d); setFailed(false); }).catch(() => setFailed(true));
  useEffect(() => { load(); }, []);

  const clean = code.trim();
  const usable = clean.length >= MIN_CODE && clean.length <= MAX_CODE && !/\s/.test(clean);

  async function save(e) {
    e.preventDefault();
    if (!usable) { setError(t('k_live_err_code_len')); return; }
    setError('');
    setSaving(true);
    try {
      await api.setLiveCode(clean);
      setCode('');
      toast(t('k_live_ad_saved'), 'success');
      await load();
    } catch (err) {
      setError(tx(err.message));
    }
    setSaving(false);
  }

  async function switchOff() {
    if (!(await confirm({ title: t('k_live_ad_clear_q'), message: t('k_live_ad_clear_msg'), confirmLabel: t('k_live_ad_clear'), danger: true }))) return;
    setError('');
    try {
      await api.setLiveCode('');
      toast(t('k_live_ad_cleared'), 'success');
      await load();
    } catch (err) {
      setError(tx(err.message));
    }
  }

  async function remove(m) {
    if (!(await confirm({ title: t('k_live_ad_remove_q'), message: t('k_live_ad_remove_msg'), confirmLabel: t('k_live_ad_remove'), danger: true }))) return;
    try {
      await api.deleteLiveMatch(m.id);
      toast(t('k_live_ad_removed'), 'success');
      await load();
    } catch (err) {
      toast(tx(err.message), 'error');
    }
  }

  if (!info && failed) {
    return (
      <div className="card cd-card" style={{ '--i': 3 }}>
        <h3><Radio size={20} aria-hidden="true" />{t('k_live_ad_title')}</h3>
        <div className="error-text" style={{ marginBottom: 12 }}>{t('k_err_network')}</div>
        <button type="button" className="btn btn-secondary" onClick={load}>{t('k_try_again')}</button>
      </div>
    );
  }
  if (!info) return <SkeletonRows rows={2} />;
  const matches = info.matches || [];
  return (
    <div className="card cd-card" style={{ '--i': 3 }}>
      <h3><Radio size={20} aria-hidden="true" />{t('k_live_ad_title')}</h3>
      <p className="cd-note">{t('k_live_ad_note')}</p>
      <p className="cd-note" role="status"><strong>{t(info.code_set ? 'k_live_ad_on' : 'k_live_ad_off')}</strong></p>

      <form onSubmit={save}>
        <div className="form-group">
          <label htmlFor="live-code">{t('k_live_ad_code')}</label>
          <input id="live-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={MAX_CODE} dir="ltr"
            autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          <p className="cd-note" style={{ margin: '6px 0 0' }}>{t('k_live_ad_code_hint')}</p>
        </div>
        {error && <div className="error-text" role="alert">{error}</div>}
        <div className="cd-acts">
          {info.code_set && (
            <button type="button" className="btn btn-danger btn-icon" onClick={switchOff}><PowerOff size={16} aria-hidden="true" /> {t('k_live_ad_clear')}</button>
          )}
          <button className="btn btn-primary btn-icon" type="submit" disabled={saving || !usable}><KeyRound size={16} aria-hidden="true" /> {t(saving ? 'k_saving' : 'k_live_ad_set')}</button>
        </div>
      </form>

      <h4 style={{ margin: '20px 0 0', color: 'var(--text-dark)' }}>{t('k_live_ad_matches')}</h4>
      {matches.length === 0 ? <p className="cd-none">{t('k_live_ad_none')}</p> : (
        <div className="cd-list">
          {matches.map((m, i) => (
            <div className="cd-row" key={m.id} style={{ '--i': i }}>
              <div className="cd-row-main">
                <strong dir="auto">{m.title}</strong>
                <span>
                  <span className={`badge ${m.state === 'live' ? 'badge-lost' : 'badge-upcoming'}`}>{t(m.state === 'live' ? 'k_live_badge' : 'k_live_ad_ended')}</span>
                  {' '}{formatDate(m.started_at)}
                  {(m.scores || []).some(Boolean) && <span dir="ltr"> · {(m.scores || []).map((s) => s || '-').join(' v ')}</span>}
                </span>
              </div>
              <div className="cd-row-acts">
                <Link to={`/live/${m.id}`} className="btn btn-secondary btn-sm">{t('k_open')}</Link>
                <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={() => remove(m)}><Trash2 size={14} aria-hidden="true" /> {t('k_live_ad_remove')}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
