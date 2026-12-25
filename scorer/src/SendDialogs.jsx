import { useEffect, useMemo, useState } from 'react';
import { FileDown, Send, Share2, Smartphone, ExternalLink } from 'lucide-react';
import { nextStep, matchTitle } from './engine';
import { matchBrief, matchFileText, matchFileName } from './handover';
import { UPLOAD_URL, makePdfFile, matchFiles, canShareFile, saveFile, shareFile } from './share';
import { useDialog } from './Dialog';
import { t } from './i18n';
import './extras.css';

export function Sheet({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card sc-modal sx-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="btn btn-secondary btn-sm sx-tap" onClick={onClose}>{t('k_sc_close')}</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function UploadLink() {
  return (
    <a className="sx-upload" href={UPLOAD_URL} target="_blank" rel="noopener noreferrer">
      <ExternalLink size={15} aria-hidden="true" /> {t('k_sc_upload_site')}
    </a>
  );
}

// "Send PDF": the PDF is made as soon as this opens, so the "Share now" tap goes straight to
// the phone's share sheet (a share that waits for a download is refused by the browser).
export function SendPdfDialog({ match, onClose }) {
  const { toast } = useDialog();
  const [file, setFile] = useState(null);
  const [failed, setFailed] = useState(false);
  const done = useMemo(() => nextStep(match).kind === 'done', [match]);

  useEffect(() => {
    let live = true;
    setFile(null); setFailed(false);
    makePdfFile(match).then((f) => { if (live) setFile(f); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [match]);

  const sharable = file && canShareFile(file);
  const download = () => { saveFile(file); toast(t('k_sc_pdf_saved'), 'success'); };
  async function share() {
    const how = await shareFile(file, matchTitle(match));
    if (how === 'failed') download(); // the phone refused: the file is saved instead
    if (how === 'shared') onClose();
  }

  return (
    <Sheet title={t('k_sc_send_pdf')} onClose={onClose}>
      <p className="sx-lead">{matchTitle(match)}</p>
      {!done && <div className="sx-note warn">{t('k_sc_pdf_unfinished')}</div>}
      {failed && <div className="error-text">{t('k_sc_pdf_fail')}</div>}
      {!failed && !file && <div className="sx-making"><span className="sx-spin" aria-hidden="true" /> {t('k_sc_pdf_making')}</div>}
      {file && !sharable && <p className="sc-small sx-gap">{t('k_sc_pdf_no_share')}</p>}
      <div className="sx-actions">
        {sharable && (
          <button type="button" className="btn btn-primary btn-icon sx-tap" onClick={share}><Send size={17} aria-hidden="true" /> {t('k_sc_share_now')}</button>
        )}
        <button type="button" className={`btn ${sharable ? 'btn-secondary' : 'btn-primary'} btn-icon sx-tap`} disabled={!file} onClick={download}>
          <FileDown size={17} aria-hidden="true" /> {t('k_sc_download_pdf')}
        </button>
      </div>
      {done && <UploadLink />}
    </Sheet>
  );
}

// "Send this match to another phone": one small file with every ball of this match.
export function HandoverDialog({ row, onClose }) {
  const { toast } = useDialog();
  const files = useMemo(() => matchFiles(matchFileText(row), matchFileName(row.state)), [row]);
  const sharable = files.find(canShareFile) || null;
  const brief = useMemo(() => { try { return matchBrief(row.state); } catch { return null; } }, [row]);

  const download = () => { saveFile(files[0]); toast(t('k_sc_ho_saved'), 'success', 5000); };
  async function share() {
    const how = await shareFile(sharable, matchTitle(row.state));
    if (how === 'failed') download();
    if (how === 'shared') onClose();
  }

  return (
    <Sheet title={t('k_sc_handover')} onClose={onClose}>
      <p className="sx-lead">{matchTitle(row.state)}</p>
      {brief && (
        <p className="sc-small sx-brief">
          {brief.innings.map((x) => `${x.team} ${x.score} (${x.overs})`).join('  ·  ')}
        </p>
      )}
      <ol className="sx-steps">
        <li>{t('k_sc_ho_step1')}</li>
        <li>{t('k_sc_ho_step2')}</li>
        <li>{t('k_sc_ho_step3')}</li>
      </ol>
      <div className="sx-note">{t('k_sc_ho_one_scorer')}</div>
      <div className="sx-actions">
        {sharable && (
          <button type="button" className="btn btn-primary btn-icon sx-tap" onClick={share}><Share2 size={17} aria-hidden="true" /> {t('k_sc_ho_share')}</button>
        )}
        <button type="button" className={`btn ${sharable ? 'btn-secondary' : 'btn-primary'} btn-icon sx-tap`} onClick={download}>
          <FileDown size={17} aria-hidden="true" /> {t('k_sc_ho_download')}
        </button>
      </div>
    </Sheet>
  );
}

const when = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  try { return d.toLocaleString(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch { return d.toLocaleString(); }
};

function Copy({ label, row, newer }) {
  const brief = useMemo(() => { try { return matchBrief(row.state); } catch { return { innings: [], events: 0 }; } }, [row]);
  return (
    <div className={`sx-copy ${newer ? 'newer' : ''}`}>
      <div className="sx-copy-head"><Smartphone size={15} aria-hidden="true" /> {label}</div>
      {brief.innings.map((x, k) => (
        <div className="sx-copy-line" key={k}><span>{x.team}</span><strong>{x.score} <em>({x.overs})</em></strong></div>
      ))}
      <div className="sx-copy-meta">{t('k_sc_ho_events', { n: brief.events })}</div>
      <div className="sx-copy-meta">{t('k_sc_ho_changed', { when: when(row.updated_at) })}</div>
    </div>
  );
}

// The match in the file is already on this phone, and the two are not the same: show both, ask.
export function ClashDialog({ clash, onReplace, onKeep }) {
  const { incoming, existing } = clash;
  const older = String(incoming.updated_at) < String(existing.updated_at);
  return (
    <Sheet title={t('k_sc_ho_clash_title')} onClose={onKeep}>
      <p className="sx-lead">{matchTitle(existing.state)}</p>
      <p className="sc-small sx-gap">{t('k_sc_ho_clash_msg')}</p>
      <div className="sx-copies">
        <Copy label={t('k_sc_ho_this_phone')} row={existing} newer={older} />
        <Copy label={t('k_sc_ho_incoming')} row={incoming} newer={!older && String(incoming.updated_at) > String(existing.updated_at)} />
      </div>
      {older && <div className="sx-note warn">{t('k_sc_ho_older')}</div>}
      <div className="sx-actions">
        <button type="button" className="btn btn-secondary sx-tap" onClick={onKeep}>{t('k_sc_ho_keep')}</button>
        <button type="button" className={`btn ${older ? 'btn-danger' : 'btn-primary'} sx-tap`} onClick={onReplace}>{t('k_sc_ho_replace')}</button>
      </div>
    </Sheet>
  );
}
