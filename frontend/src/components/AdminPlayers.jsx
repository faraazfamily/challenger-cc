import { useEffect, useRef, useState } from 'react';
import { useDialog } from './Dialog';
import { Plus, Pencil, Trash2, Clapperboard, Search, Star, Shield, Hand } from 'lucide-react';
import { api, assetUrl } from '../api';
import { prepareIntroVideo } from './introVideo';
import { PlayerAvatar } from './PlayerCard';
import { EmptyState, SkeletonRows } from './Feedback';
import { t, tx } from '../i18n';

const BLANK = { name: '', role: 'Batsman', batting_style: '', bowling_style: '', jersey_number: '', bio: '', fielding_notes: '', is_captain: false, is_vice_captain: false, is_wicketkeeper: false };
const ROLES = ['Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper'];

function LeadershipSelect({ form, setForm, players, editingId }) {
  const captain = players.find((p) => p.is_captain && p.id !== editingId);
  const vice = players.find((p) => p.is_vice_captain && p.id !== editingId);
  const value = form.is_captain ? 'captain' : form.is_vice_captain ? 'vice' : 'none';
  return (
    <div className="form-group">
      <label>{t('k_leadership')}</label>
      <select
        value={value}
        onChange={(e) => setForm({
          ...form,
          is_captain: e.target.value === 'captain',
          is_vice_captain: e.target.value === 'vice',
        })}
      >
        <option value="none">{t('k_no_leadership')}</option>
        <option value="captain" disabled={!!captain}>
          {captain ? t('k_captain_taken', { name: captain.name }) : t('k_captain')}
        </option>
        <option value="vice" disabled={!!vice}>
          {vice ? t('k_vice_taken', { name: vice.name }) : t('k_vice_captain')}
        </option>
      </select>
    </div>
  );
}

function KeeperSelect({ form, setForm, players, editingId }) {
  const keeper = players.find((p) => p.is_wicketkeeper && p.id !== editingId);
  return (
    <div className="form-group">
      <label>{t('k_wicketkeeper')}</label>
      <select
        value={form.is_wicketkeeper ? 'yes' : 'no'}
        onChange={(e) => setForm({ ...form, is_wicketkeeper: e.target.value === 'yes' })}
      >
        <option value="no">{t('k_not_keeper')}</option>
        <option value="yes" disabled={!!keeper}>
          {keeper ? t('k_keeper_taken', { name: keeper.name }) : t('k_wicketkeeper')}
        </option>
      </select>
    </div>
  );
}

export default function AdminPlayers() {
  const { confirm, prompt: ask, toast } = useDialog();
  const [players, setPlayers] = useState(null); // null = still loading (no false "No players found")
  const [form, setForm] = useState(BLANK);
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState('');
  const photoInput = useRef(null);
  const [clip, setClip] = useState(null);
  const [clipUrl, setClipUrl] = useState('');
  const [clipStatus, setClipStatus] = useState('');
  const clipInput = useRef(null);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');
  const [nameFilter, setNameFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  function load() { api.getPlayers().then(setPlayers).catch(() => setPlayers((p) => p || [])); }
  useEffect(load, []);

  function openAdd() {
    setEditingId(null);
    setForm(BLANK);
    setPhoto(null);
    setPreview('');
    setClip(null);
    setClipUrl('');
    setClipStatus('');
    setError('');
    setOpen(true);
  }

  function startEdit(p) {
    setEditingId(p.id);
    setForm({
      name: p.name, role: p.role, batting_style: p.batting_style || '', bowling_style: p.bowling_style || '',
      jersey_number: p.jersey_number || '', bio: p.bio || '', fielding_notes: p.fielding_notes || '',
      is_captain: p.is_captain, is_vice_captain: p.is_vice_captain, is_wicketkeeper: !!p.is_wicketkeeper,
      existing_photo_url: p.photo_url, existing_intro_video_url: p.intro_video_url || '',
    });
    setPhoto(null);
    setClip(null);
    setClipUrl('');
    setClipStatus('');
    setPreview(assetUrl(p.photo_url) || '');
    setError('');
    setOpen(true);
  }

  function choosePhoto(file) {
    if (!file) return;
    setPhoto(file);
    setPreview(URL.createObjectURL(file));
  }

  function removePhoto() {
    setPhoto(null);
    setPreview('');
    setForm((f) => ({ ...f, existing_photo_url: '' }));
    if (photoInput.current) photoInput.current.value = '';
  }

  // The walking-in video: shrunk/trimmed in the browser if it is big, then previewed here.
  async function chooseClip(file) {
    if (!file) return;
    setError('');
    setClipStatus(t('k_checking_video'));
    try {
      const ready = await prepareIntroVideo(file, setClipStatus);
      setClip(ready);
      setClipUrl(URL.createObjectURL(ready));
      setClipStatus('');
    } catch (err) {
      setClipStatus('');
      setError(tx(err.message));
    } finally {
      if (clipInput.current) clipInput.current.value = '';
    }
  }

  function removeClip() {
    setClip(null);
    setClipUrl('');
    setClipStatus('');
    setForm((f) => ({ ...f, existing_intro_video_url: '' }));
    if (clipInput.current) clipInput.current.value = '';
  }

  function closeModal() {
    setOpen(false);
    setEditingId(null);
    setForm(BLANK);
    setPhoto(null);
    setPreview('');
    setClip(null);
    setClipUrl('');
    setClipStatus('');
    setError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => {
      if (v === null || v === undefined || v === 'null') return;
      fd.append(k, v);
    });
    if (photo) fd.append('photo', photo);
    if (clip) fd.append('intro_video', clip);
    try {
      if (editingId) await api.updatePlayer(editingId, fd);
      else await api.createPlayer(fd);
      toast(t(editingId ? 'k_player_updated' : 'k_player_added'), 'success');
      closeModal();
      load();
    } catch (err) {
      setError(tx(err.message));
    }
  }

  // One search box matches the name or the jersey number; roles are chips.
  const q = nameFilter.trim().toLowerCase();
  const filtered = (players || []).filter((p) => {
    const jersey = p.jersey_number == null ? '' : String(p.jersey_number);
    const textOk = !q || p.name.toLowerCase().includes(q) || jersey === q;
    const roleOk = !roleFilter || p.role === roleFilter || (roleFilter === 'Wicketkeeper' && p.is_wicketkeeper);
    return textOk && roleOk;
  });

  async function handleDelete(p) {
    if (!await confirm({ title: t('k_delete_name_q', { name: p.name }), message: t('k_delete_player_msg'), confirmLabel: t('k_delete'), danger: true })) return;
    try {
      await api.deletePlayer(p.id);
      toast(t('k_name_deleted', { name: p.name }), 'success');
      load();
    } catch (err) {
      toast(t('k_delete_fail', { name: p.name, error: err.message }), 'error');
    }
  }

  return (
    <div>
      <div className="squad-toolbar">
        <h3>{t('k_squad')} <span className="count-pill">{filtered.length}</span></h3>
        <button className="btn btn-primary btn-icon" type="button" onClick={openAdd}><Plus size={17} aria-hidden="true" /> {t('k_add_player')}</button>
      </div>

      <div className="list-filters">
        <label className="search-box">
          <Search size={17} aria-hidden="true" />
          <input placeholder={t('k_search_name_jersey')} value={nameFilter} onChange={(e) => setNameFilter(e.target.value)} aria-label={t('k_search_players')} />
        </label>
        <div className="chip-row" role="group" aria-label={t('k_filter_role')}>
          {['', ...ROLES].map((r) => (
            <button key={r || 'all'} type="button" className={`filter-chip ${roleFilter === r ? 'on' : ''}`} onClick={() => setRoleFilter(r)}>{tx(r || 'All')}</button>
          ))}
        </div>
      </div>

      {players === null ? <SkeletonRows rows={6} /> : filtered.length === 0 ? (
        <EmptyState icon={Search} title={t('k_no_players_found')}>{t('k_no_players_found_msg')}</EmptyState>
      ) : (
        <div className="card roster">
          {filtered.map((p) => (
            // grid row: photo | name + role/badges | jersey | actions, so every column lines up
            <div className="roster-row" key={p.id} data-reveal>
              <PlayerAvatar player={p} className="squad-avatar" size={96} />
              <div className="roster-main">
                <strong>{p.name}</strong>
                <div className="roster-meta">
                  <span className="role-tag">{tx(p.role)}</span>
                  {p.is_captain && <span className="mini-badge cap" title={t('k_captain')}><Star size={11} aria-hidden="true" /> C</span>}
                  {p.is_vice_captain && <span className="mini-badge" title={t('k_vice_captain')}><Shield size={11} aria-hidden="true" /> VC</span>}
                  {p.is_wicketkeeper && <span className="mini-badge" title={t('k_wicketkeeper')}><Hand size={11} aria-hidden="true" /> WK</span>}
                  {p.intro_video_url && <span className="mini-badge clip" title={t('k_has_intro')}><Clapperboard size={11} aria-hidden="true" /></span>}
                </div>
              </div>
              <div className="roster-jersey" title={t('k_jersey_number')}>{p.jersey_number ?? '—'}</div>
              <div className="roster-actions">
                <button className="btn btn-secondary btn-sm btn-icon" type="button" onClick={() => startEdit(p)} aria-label={t('k_edit_name', { name: p.name })}><Pencil size={14} aria-hidden="true" /><span>{t('k_edit')}</span></button>
                <button className="btn btn-danger btn-sm btn-icon" type="button" onClick={() => handleDelete(p)} aria-label={t('k_delete_name', { name: p.name })}><Trash2 size={14} aria-hidden="true" /><span>{t('k_delete')}</span></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {open && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>{t(editingId ? 'k_edit_player' : 'k_add_player')}</h3>
              <button className="btn btn-secondary btn-sm" type="button" onClick={closeModal}>{t('k_close')}</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="form-row">
                <div className="form-group">
                  <label>{t('k_name')}</label>
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>{t('k_role')}</label>
                  <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                    {ROLES.map((role) => <option key={role} value={role}>{tx(role)}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>{t('k_batting_style')}</label>
                  <input placeholder={t('k_eg_batting')} value={form.batting_style} onChange={(e) => setForm({ ...form, batting_style: e.target.value })} />
                </div>
                <div className="form-group">
                  <label>{t('k_bowling_style')}</label>
                  <input placeholder={t('k_eg_bowling')} value={form.bowling_style} onChange={(e) => setForm({ ...form, bowling_style: e.target.value })} />
                </div>
                <div className="form-group">
                  <label>{t('k_jersey')}</label>
                  <input type="number" value={form.jersey_number} onChange={(e) => setForm({ ...form, jersey_number: e.target.value })} />
                </div>
              </div>
              <div className="form-group">
                <label>{t('k_bio')}</label>
                <textarea rows={2} placeholder={t('k_eg_bio')} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
              </div>
              <div className="form-group">
                <label>{t('k_fielding_notes')}</label>
                <textarea rows={2} placeholder={t('k_eg_fielding')} value={form.fielding_notes} onChange={(e) => setForm({ ...form, fielding_notes: e.target.value })} />
              </div>
              <div className="form-row">
                <LeadershipSelect form={form} setForm={setForm} players={players || []} editingId={editingId} />
                <KeeperSelect form={form} setForm={setForm} players={players || []} editingId={editingId} />
              </div>
              <div className="photo-picker">
                <div className="photo-preview">
                  {preview ? <img src={preview} alt="" /> : <span>{(form.name || '?').slice(0, 1).toUpperCase()}</span>}
                </div>
                <div>
                  <button className="btn btn-secondary btn-sm" type="button" onClick={() => photoInput.current?.click()}>{t('k_choose_photo')}</button>
                  {preview && (
                    <button className="btn btn-secondary btn-sm" type="button" onClick={removePhoto}>{t('k_remove_photo')}</button>
                  )}
                  <p>{photo ? photo.name : t('k_photo_optional')}</p>
                  <input ref={photoInput} type="file" accept="image/*,.heic,.heif" hidden onChange={(e) => choosePhoto(e.target.files?.[0])} />
                </div>
              </div>
              <div className="clip-box">
                <div className="clip-head">
                  <strong>{t('k_intro_video')}</strong>
                  <span>{t('k_intro_video_msg')}</span>
                </div>
                {(clipUrl || form.existing_intro_video_url) ? (
                  <video className="clip-preview" src={clipUrl || assetUrl(form.existing_intro_video_url)} muted playsInline autoPlay loop controls />
                ) : (
                  <button type="button" className="clip-empty" onClick={() => clipInput.current?.click()} disabled={!!clipStatus}>
                    <span className="clip-icon"><Clapperboard size={30} aria-hidden="true" /></span>
                    <span>{clipStatus || t('k_choose_or_record')}</span>
                  </button>
                )}
                {clipStatus && (clipUrl || form.existing_intro_video_url) && <p className="clip-status">{clipStatus}</p>}
                <div className="clip-actions">
                  <button className="btn btn-secondary btn-sm" type="button" onClick={() => clipInput.current?.click()} disabled={!!clipStatus}>
                    {clipUrl || form.existing_intro_video_url ? t('k_change_video') : t('k_choose_video')}
                  </button>
                  {(clipUrl || form.existing_intro_video_url) && (
                    <button className="btn btn-secondary btn-sm" type="button" onClick={removeClip} disabled={!!clipStatus}>{t('k_remove_video')}</button>
                  )}
                </div>
                <ul className="clip-tips">
                  <li>{t('k_clip_tip_1')}</li>
                  <li>{t('k_clip_tip_2')}</li>
                  <li>{t('k_clip_tip_3')}</li>
                </ul>
                <input ref={clipInput} type="file" accept="video/*,.mp4,.m4v,.webm,.mov" hidden onChange={(e) => chooseClip(e.target.files?.[0])} />
              </div>
              {error && <div className="error-text">{error}</div>}
              <div className="admin-form-acts">
                <button className="btn btn-primary" type="submit" disabled={!!clipStatus}>{t(editingId ? 'k_update_player' : 'k_add_player')}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
