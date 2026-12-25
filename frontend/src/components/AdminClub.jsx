import { useEffect, useRef, useState } from 'react';
import { Building2, Megaphone, Handshake, Plus, Pencil, Trash2, ImagePlus } from 'lucide-react';
import { useDialog } from './Dialog';
import { api, assetUrl } from '../api';
import { setClub, loadClub, localDay, noticeIsLive, CLUB_NAME } from '../club';
import { SkeletonRows } from './Feedback';
import { t, tx, formatDate } from '../i18n';
import AdminLive from './AdminLive';
import './club.css';

// Admin > Club: the club's details, the notices at the top of the home page and the sponsors.
// The server checks everything again (club.go); the limits here only save a round trip.
const MAX_NOTICE = 200;
const MAX_SPONSORS = 8;
const MAX_LOGO = 300 * 1024;
const LOGO_SIDE = 400; // logos are shown about 60px high: anything bigger is made smaller before upload

const shortDay = (iso) => formatDate(`${iso}T00:00:00`);

function daysFromNow(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return localDay(d);
}

// ---------------------------------------------------------------- (a) club details
const BLANK = { name: '', tagline: '', founded_year: '', about: '', ground_address: '', maps_url: '', whatsapp: '' };

function toForm(c) {
  return {
    name: c?.name || CLUB_NAME,
    tagline: c?.tagline || '',
    founded_year: c?.founded_year || '',
    about: c?.about || '',
    ground_address: c?.ground_address || '',
    maps_url: c?.maps_url || '',
    whatsapp: c?.whatsapp || '',
  };
}

function Details({ club, failed, onRetry, onSaved }) {
  const { toast } = useDialog();
  const [form, setForm] = useState(BLANK);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // filled once: posting a notice or adding a sponsor reloads the club and must not wipe what is being typed here
  const filled = useRef(false);
  useEffect(() => {
    if (club && !filled.current) { filled.current = true; setForm(toForm(club)); }
  }, [club]);
  const put = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const saved = await api.saveClub({ ...form, founded_year: form.founded_year === '' ? null : Number(form.founded_year) });
      setForm(toForm(saved));
      onSaved(saved);
      toast(t('k_cd_saved'), 'success');
    } catch (err) {
      setError(tx(err.message));
    }
    setSaving(false);
  }

  // No form until the saved details are here: saving a blank one would wipe them.
  if (!club && failed) {
    return (
      <div className="card cd-card">
        <div className="error-text" style={{ marginBottom: 12 }}>{t('k_err_network')}</div>
        <button type="button" className="btn btn-secondary" onClick={onRetry}>{t('k_try_again')}</button>
      </div>
    );
  }
  if (!club) return <SkeletonRows rows={4} />;
  return (
    <form className="card cd-card" style={{ '--i': 0 }} onSubmit={save}>
      <h3><Building2 size={20} aria-hidden="true" />{t('k_cd_details')}</h3>
      <p className="cd-note">{t('k_cd_details_note')}</p>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="cd-name">{t('k_cd_name')}</label>
          <input id="cd-name" value={form.name} onChange={put('name')} maxLength={100} required dir="auto" />
        </div>
        <div className="form-group">
          <label htmlFor="cd-year">{t('k_cd_founded')}</label>
          <input id="cd-year" type="number" inputMode="numeric" min="1800" max={new Date().getFullYear()} value={form.founded_year} onChange={put('founded_year')} dir="ltr" />
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="cd-tagline">{t('k_cd_tagline')}</label>
        <input id="cd-tagline" value={form.tagline} onChange={put('tagline')} maxLength={120} dir="auto" />
      </div>
      <div className="form-group">
        <label htmlFor="cd-about">{t('k_about_club')}</label>
        <textarea id="cd-about" rows={4} value={form.about} onChange={put('about')} maxLength={2000} dir="auto" />
        <span className="cd-count" dir="ltr">{form.about.length}/2000</span>
      </div>
      <div className="form-group">
        <label htmlFor="cd-ground">{t('k_cd_ground')}</label>
        <input id="cd-ground" value={form.ground_address} onChange={put('ground_address')} maxLength={200} dir="auto" autoComplete="street-address" />
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="cd-maps">{t('k_cd_maps')}</label>
          <input id="cd-maps" type="url" inputMode="url" placeholder="https://maps.app.goo.gl/..." value={form.maps_url} onChange={put('maps_url')} maxLength={500} dir="ltr" />
          <p className="cd-hint">{t('k_cd_maps_note')}</p>
        </div>
        <div className="form-group">
          <label htmlFor="cd-wa">{t('k_cd_whatsapp')}</label>
          <input id="cd-wa" type="tel" inputMode="tel" placeholder="919812345678" value={form.whatsapp} onChange={put('whatsapp')} maxLength={24} dir="ltr" autoComplete="off" />
          <p className="cd-hint">{t('k_cd_whatsapp_note')}</p>
        </div>
      </div>
      {error && <div className="error-text" role="alert">{error}</div>}
      <div className="cd-acts">
        <button className="btn btn-primary" type="submit" disabled={saving}>{t('k_save')}</button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- (b) notices
function Notices({ onChanged }) {
  const { confirm, toast } = useDialog();
  const [list, setList] = useState(null); // null = still loading
  const [text, setText] = useState('');
  const [endsOn, setEndsOn] = useState(() => daysFromNow(7));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = () => api.getClubNotices().then(setList).catch(() => setList((l) => l || []));
  useEffect(() => { load(); }, []);

  async function post(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.addClubNotice({ text, ends_on: endsOn });
      setText('');
      toast(t('k_cd_notice_posted'), 'success');
      await load();
      onChanged();
    } catch (err) {
      setError(tx(err.message));
    }
    setSaving(false);
  }

  async function remove(n) {
    if (!await confirm({ title: t('k_cd_notice_delete_q'), message: n.text, confirmLabel: t('k_delete'), danger: true })) return;
    try {
      await api.deleteClubNotice(n.id);
      toast(t('k_cd_notice_deleted'), 'success');
    } catch (err) {
      toast(tx(err.message), 'error');
    }
    await load();
    onChanged();
  }

  return (
    <div className="card cd-card" style={{ '--i': 1 }}>
      <h3><Megaphone size={20} aria-hidden="true" />{t('k_cd_notices')}</h3>
      <p className="cd-note">{t('k_cd_notices_note')}</p>
      <form onSubmit={post}>
        <div className="cd-notice-form">
          <div className="form-group">
            <label htmlFor="cd-notice">{t('k_cd_notice_text')}</label>
            <textarea id="cd-notice" rows={2} value={text} onChange={(e) => setText(e.target.value.slice(0, MAX_NOTICE))} maxLength={MAX_NOTICE} required dir="auto" />
            <span className={`cd-count ${text.length >= MAX_NOTICE ? 'full' : ''}`} dir="ltr">{text.length}/{MAX_NOTICE}</span>
          </div>
          <div className="form-group">
            <label htmlFor="cd-until">{t('k_cd_notice_until')}</label>
            <input id="cd-until" type="date" value={endsOn} min={localDay()} max={daysFromNow(365)} onChange={(e) => setEndsOn(e.target.value)} required />
          </div>
        </div>
        {error && <div className="error-text" role="alert">{error}</div>}
        <div className="cd-acts">
          <button className="btn btn-primary btn-icon" type="submit" disabled={saving || !text.trim()}><Megaphone size={16} aria-hidden="true" /> {t('k_cd_notice_post')}</button>
        </div>
      </form>

      {list === null ? <SkeletonRows rows={2} /> : list.length === 0 ? (
        <p className="cd-none">{t('k_cd_notice_none')}</p>
      ) : (
        <div className="cd-list">
          {list.map((n, i) => {
            const live = noticeIsLive(n);
            return (
              <div className="cd-row" key={n.id} style={{ '--i': i }}>
                <div className="cd-row-main">
                  <strong dir="auto">{n.text}</strong>
                  <span>
                    <span className={`cd-chip ${live ? '' : 'ended'}`}>{t(live ? 'k_cd_notice_live' : 'k_cd_notice_ended')}</span>
                    {t('k_cd_notice_until_date', { date: shortDay(n.ends_on) })}
                  </span>
                </div>
                <div className="cd-row-acts">
                  <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={() => remove(n)}><Trash2 size={14} aria-hidden="true" /> {t('k_delete')}</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- (c) sponsors

// A big logo is drawn smaller before it is sent (WebP keeps a see-through background), so the
// home page stays light on a phone. Anything that cannot be handled goes up unchanged and the
// server decides.
async function smallerLogo(file) {
  if (!file || file.type === 'image/gif') return file;
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    URL.revokeObjectURL(url);
    const scale = Math.min(1, LOGO_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    if (scale === 1 && file.size <= MAX_LOGO) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], 'logo', { type: blob.type });
  } catch {
    return file;
  }
}

const NO_SPONSOR = { id: null, name: '', url: '', logo_url: null };

function SponsorForm({ sponsor, onDone, onCancel }) {
  const { toast } = useDialog();
  const [name, setName] = useState(sponsor.name);
  const [url, setUrl] = useState(sponsor.url || '');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(sponsor.logo_url ? assetUrl(sponsor.logo_url) : '');
  const [removeLogo, setRemoveLogo] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const input = useRef(null);
  useEffect(() => () => { if (preview.startsWith('blob:')) URL.revokeObjectURL(preview); }, [preview]);

  async function choose(picked) {
    if (!picked) return;
    setError('');
    const small = await smallerLogo(picked);
    if (small.size > MAX_LOGO) {
      setError(tx('The logo is too large (up to 300 KB).'));
      if (input.current) input.current.value = '';
      return;
    }
    setFile(small);
    setRemoveLogo(false);
    setPreview(URL.createObjectURL(small));
  }

  function dropLogo() {
    setFile(null);
    setPreview('');
    setRemoveLogo(true);
    if (input.current) input.current.value = '';
  }

  async function save(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    const fd = new FormData();
    fd.append('name', name);
    fd.append('url', url.trim());
    if (file) fd.append('logo', file, 'logo');
    else if (removeLogo) fd.append('remove_logo', '1');
    try {
      if (sponsor.id) await api.updateClubSponsor(sponsor.id, fd);
      else await api.addClubSponsor(fd);
      toast(t(sponsor.id ? 'k_cd_sponsor_saved' : 'k_cd_sponsor_added'), 'success');
      onDone();
    } catch (err) {
      setError(tx(err.message));
      setSaving(false);
    }
  }

  return (
    <form className="cd-sponsor-form" onSubmit={save}>
      <h4>{t(sponsor.id ? 'k_cd_sponsor_edit' : 'k_cd_sponsor_add')}</h4>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="cd-sp-name">{t('k_cd_sponsor_name')}</label>
          <input id="cd-sp-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required dir="auto" />
        </div>
        <div className="form-group">
          <label htmlFor="cd-sp-url">{t('k_cd_sponsor_link')}</label>
          <input id="cd-sp-url" type="url" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} dir="ltr" />
        </div>
      </div>
      <div className="cd-logo-pick">
        <span className="cd-logo">{preview ? <img src={preview} alt="" /> : <ImagePlus size={20} aria-hidden="true" />}</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => input.current?.click()}>{t('k_cd_choose_logo')}</button>
        {preview && <button type="button" className="btn btn-secondary btn-sm" onClick={dropLogo}>{t('k_cd_remove_logo')}</button>}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => choose(e.target.files?.[0])} />
        <p>{t('k_cd_sponsor_logo')}</p>
      </div>
      {error && <div className="error-text" role="alert">{error}</div>}
      <div className="cd-acts">
        <button type="button" className="btn btn-secondary" onClick={onCancel}>{t('k_cancel')}</button>
        <button className="btn btn-primary" type="submit" disabled={saving || !name.trim()}>{t(sponsor.id ? 'k_save' : 'k_cd_sponsor_add')}</button>
      </div>
    </form>
  );
}

function Sponsors({ club, onChanged }) {
  const { confirm, toast } = useDialog();
  const [editing, setEditing] = useState(null); // a sponsor, NO_SPONSOR for a new one, or null
  const sponsors = club?.sponsors || [];
  const full = sponsors.length >= MAX_SPONSORS;

  async function remove(s) {
    if (!await confirm({ title: t('k_cd_sponsor_delete_q', { name: s.name }), confirmLabel: t('k_delete'), danger: true })) return;
    try {
      await api.deleteClubSponsor(s.id);
      toast(t('k_cd_sponsor_deleted'), 'success');
    } catch (err) {
      toast(tx(err.message), 'error');
    }
    onChanged();
  }

  return (
    <div className="card cd-card" style={{ '--i': 2 }}>
      <h3><Handshake size={20} aria-hidden="true" />{t('k_cd_sponsors')}</h3>
      <div className="cd-head">
        <p className="cd-note">{t(full ? 'k_cd_sponsor_full' : 'k_cd_sponsors_note')}</p>
        {!full && !editing && (
          <button type="button" className="btn btn-primary btn-sm btn-icon" onClick={() => setEditing(NO_SPONSOR)}><Plus size={16} aria-hidden="true" /> {t('k_cd_sponsor_add')}</button>
        )}
      </div>
      {editing && (
        <SponsorForm key={editing.id || 'new'} sponsor={editing} onCancel={() => setEditing(null)}
          onDone={() => { setEditing(null); onChanged(); }} />
      )}
      {!club ? <SkeletonRows rows={2} /> : sponsors.length === 0 ? (
        !editing && <p className="cd-none">{t('k_cd_sponsor_none')}</p>
      ) : (
        <div className="cd-list">
          {sponsors.map((s, i) => (
            <div className="cd-row" key={s.id} style={{ '--i': i }}>
              <span className="cd-logo">{s.logo_url ? <img src={assetUrl(s.logo_url)} alt="" loading="lazy" /> : <Handshake size={20} aria-hidden="true" />}</span>
              <div className="cd-row-main">
                <strong dir="auto">{s.name}</strong>
                {s.url && <span dir="ltr">{s.url}</span>}
              </div>
              <div className="cd-row-acts">
                <button type="button" className="btn btn-secondary btn-sm btn-icon" onClick={() => setEditing(s)}><Pencil size={14} aria-hidden="true" /> {t('k_edit')}</button>
                <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={() => remove(s)}><Trash2 size={14} aria-hidden="true" /> {t('k_delete')}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AdminClub() {
  const [club, setLocal] = useState(null);
  const [failed, setFailed] = useState(false);

  // Fresh from the server (never last visit's copy: the admin edits what is really there),
  // and handed to the open site so the home page shows a change without a reload.
  const refresh = () => { setFailed(false); return api.getClub().then((c) => { setLocal(c); setClub(c); }).catch(() => setFailed(true)); };
  useEffect(() => { refresh(); }, []);

  function saved(c) {
    setLocal(c);
    setClub(c);
    loadClub(true);
    api.getTeam().catch(() => {}); // the home page still reads name and tagline from here
  }

  return (
    <div className="cd">
      <Details club={club} failed={failed} onRetry={refresh} onSaved={saved} />
      <Notices onChanged={refresh} />
      {(club || !failed) && <Sponsors club={club} onChanged={refresh} />}
      <AdminLive />
    </div>
  );
}
