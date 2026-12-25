import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Radio, Home as HomeIcon, Share2, Trophy, WifiOff, Timer, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { EmptyState } from '../components/Feedback';
import { useDialog } from '../components/Dialog';
import { sendCard } from '../share';
import { t } from '../i18n';
import { runRate, strikeRate, scoreText, inningsLabel, situation, resultText, extrasTotal, ballLabel, retryDelay, twoInnings } from '../liveview';
import '../components/share.css';
import './live.css';

// /live/<id>: a match being scored right now in the scorer app, ball by ball.
// The page asks the server every 5 seconds while the tab is visible (not at all while it is
// hidden, slower after errors and once the match has ended). The server sends only data;
// every word here comes from the translations table.
const POLL_MS = 5000;
const ENDED_POLL_MS = 30000;

function useLiveFeed(id) {
  const [feed, setFeed] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ok | missing | error
  const [shaky, setShaky] = useState(false); // two failed tries in a row: "Reconnecting..."
  const [again, setAgain] = useState(0);

  useEffect(() => {
    if (!/^[0-9]{1,9}$/.test(id || '')) { setStatus('missing'); return undefined; }
    let alive = true;
    let timer = null;
    let busy = false;
    let fails = 0;
    let rev = 0;
    setFeed(null); setStatus('loading'); setShaky(false);

    const plan = (ms) => {
      clearTimeout(timer);
      if (alive && document.visibilityState !== 'hidden') timer = setTimeout(load, ms);
    };
    async function load() {
      if (busy || !alive) return;
      busy = true;
      try {
        const res = await api.getLiveMatch(id, rev);
        if (!alive) return;
        if (res.status === 404) { alive = false; setStatus('missing'); return; }
        if (!res.ok) throw new Error('server');
        const data = await res.json();
        if (!alive) return;
        fails = 0;
        setShaky(false);
        if (data.unchanged) setFeed((f) => (f && f.state !== data.state ? { ...f, state: data.state } : f));
        else { rev = data.rev || 0; setFeed(data); }
        setStatus('ok');
        plan(data.state === 'ended' ? ENDED_POLL_MS : POLL_MS);
      } catch {
        if (!alive) return;
        fails += 1;
        if (fails >= 2) setShaky(true);
        if (fails >= 3) setStatus((s) => (s === 'loading' ? 'error' : s));
        plan(retryDelay(fails));
      } finally {
        busy = false;
      }
    }
    const onVisible = () => {
      if (document.visibilityState === 'hidden') clearTimeout(timer);
      else load();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    load();
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [id, again]);

  return { feed, status, shaky, retry: () => setAgain((n) => n + 1) };
}

// A number that flips in again each time it changes.
function Flip({ value }) {
  return <span key={String(value)} className="lv-flip">{value}</span>;
}

function Balls({ list }) {
  return (
    <span className="lv-balls">
      {list.map((c, i) => <span key={i} className={`lv-ball lv-${c.t}`} dir="ltr">{ballLabel(c)}</span>)}
    </span>
  );
}

function clock(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleTimeString(`${document.documentElement.lang || 'en'}-u-nu-latn`, { hour: '2-digit', minute: '2-digit' });
  } catch {
    return d.toLocaleTimeString();
  }
}

function Crease({ snap }) {
  const now = snap.now;
  const bpo = snap.bpo || 6;
  if (!now || (!now.striker && !now.non_striker && !now.bowler)) return null;
  const batters = [[now.striker, true], [now.non_striker, false]].filter(([b]) => b);
  return (
    <div className="card lv-card lv-crease">
      {batters.length > 0 && (
        <table className="lv-table">
          <thead><tr><th>{t('k_batsman')}</th><th>{t('k_live_h_r')}</th><th>{t('k_live_h_b')}</th><th>{t('k_live_h_4')}</th><th>{t('k_live_h_6')}</th><th>{t('k_live_h_sr')}</th></tr></thead>
          <tbody>
            {batters.map(([b, striking]) => (
              <tr key={striking ? 'on' : 'off'} className={striking ? 'lv-striker' : ''}>
                <td><span className="lv-name" dir="auto">{b.name}</span>{striking && <span className="lv-star" title={t('k_live_on_strike')} aria-label={t('k_live_on_strike')}>*</span>}</td>
                <td><strong><Flip value={b.runs} /></strong></td><td><Flip value={b.balls} /></td><td>{b.fours}</td><td>{b.sixes}</td><td>{strikeRate(b.runs, b.balls)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {now.bowler && (
        <table className="lv-table">
          <thead><tr><th>{t('k_bowler')}</th><th>{t('k_live_h_o')}</th><th>{t('k_live_h_m')}</th><th>{t('k_live_h_r')}</th><th>{t('k_live_h_w')}</th><th>{t('k_live_h_econ')}</th></tr></thead>
          <tbody>
            <tr>
              <td><span className="lv-name" dir="auto">{now.bowler.name}</span></td>
              <td dir="ltr">{now.bowler.overs}</td><td>{now.bowler.maidens}</td><td>{now.bowler.runs}</td><td><strong><Flip value={now.bowler.wkts} /></strong></td><td>{runRate(now.bowler.runs, now.bowler.balls, bpo)}</td>
            </tr>
          </tbody>
        </table>
      )}
    </div>
  );
}

function OverCard({ snap }) {
  const now = snap.now;
  if (!now) return null;
  const hasOver = now.over.length > 0;
  const hasRecent = now.recent.length > 0;
  if (!hasOver && !hasRecent && !now.last_wicket && !now.partnership) return null;
  const w = now.last_wicket;
  return (
    <div className="card lv-card lv-over">
      {now.free_hit && <div className="lv-free">{t('k_live_free_hit')}</div>}
      {hasOver && <div className="lv-line"><span className="lv-tag">{t('k_live_this_over')}</span><Balls list={now.over} /></div>}
      {hasRecent && (!hasOver || now.recent.length > now.over.length) && (
        <div className="lv-line faint"><span className="lv-tag">{t('k_live_recent')}</span><Balls list={now.recent} /></div>
      )}
      {now.partnership && (
        <div className="lv-line"><span className="lv-tag">{t('k_live_partnership')}</span><strong dir="ltr">{now.partnership.runs} ({now.partnership.balls})</strong></div>
      )}
      {w && (
        <div className="lv-line">
          <span className="lv-tag">{t('k_live_last_wkt')}</span>
          <span className="lv-wkt">
            <strong dir="auto">{w.name}</strong> <span dir="ltr">{w.runs} ({w.balls})</span>
            {w.how && <em dir="ltr">{w.how}</em>}
            <span dir="ltr" className="lv-wkt-at">{w.score}/{w.wkt} ({w.over})</span>
          </span>
        </div>
      )}
    </div>
  );
}

function InningsCard({ snap, inn, index, open }) {
  const bpo = snap.bpo || 6;
  const ex = inn.extras || {};
  const extraBits = [['wd', ex.wd], ['nb', ex.nb], ['b', ex.b], ['lb', ex.lb], ['pen', ex.pen]].filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(', ');
  return (
    <details className="card lv-card lv-inn" open={open} style={{ '--i': index }}>
      <summary>
        <span className="lv-inn-team" dir="auto">{inningsLabel(snap, inn, t)}</span>
        <span className="lv-inn-score" dir="ltr">{scoreText(inn)} <em>({inn.overs})</em></span>
      </summary>
      <table className="lv-table">
        <thead><tr><th>{t('k_batting')}</th><th>{t('k_live_h_r')}</th><th>{t('k_live_h_b')}</th><th>{t('k_live_h_4')}</th><th>{t('k_live_h_6')}</th><th>{t('k_live_h_sr')}</th></tr></thead>
        <tbody>
          {inn.bat.map((b, i) => (
            <tr key={`${i}-${b.name}`}>
              <td>
                <span className="lv-name" dir="auto">{b.name}</span>
                <span className="lv-how" dir={b.status === 'out' || b.how ? 'ltr' : undefined}>{b.how || (b.status === 'out' ? '' : t('k_not_out'))}</span>
              </td>
              <td><strong dir="ltr">{b.runs}{b.status === 'out' ? '' : '*'}</strong></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{strikeRate(b.runs, b.balls)}</td>
            </tr>
          ))}
          <tr className="lv-sum"><td>{t('k_live_extras')}{extraBits && <span className="lv-how" dir="ltr">{extraBits}</span>}</td><td colSpan={5}><strong>{extrasTotal(ex)}</strong></td></tr>
          <tr className="lv-sum"><td>{t('k_live_total')}</td><td colSpan={5}><strong dir="ltr">{scoreText(inn)}</strong> <span dir="ltr">({inn.overs})</span></td></tr>
        </tbody>
      </table>
      {inn.dnb.length > 0 && (
        <p className="lv-dnb"><strong>{t(inn.complete ? 'k_did_not_bat' : 'k_live_yet_to_bat')}:</strong> <span dir="auto">{inn.dnb.join(', ')}</span></p>
      )}
      {inn.bowl.length > 0 && (
        <table className="lv-table">
          <thead><tr><th>{t('k_bowling')}</th><th>{t('k_live_h_o')}</th><th>{t('k_live_h_m')}</th><th>{t('k_live_h_r')}</th><th>{t('k_live_h_w')}</th><th>{t('k_live_h_econ')}</th></tr></thead>
          <tbody>
            {inn.bowl.map((b, i) => (
              <tr key={`${i}-${b.name}`}>
                <td><span className="lv-name" dir="auto">{b.name}</span></td>
                <td dir="ltr">{b.overs}</td><td>{b.maidens}</td><td>{b.runs}</td><td><strong>{b.wkts}</strong></td><td>{runRate(b.runs, b.balls, bpo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {inn.fow.length > 0 && (
        <p className="lv-fow">
          <strong>{t('k_live_fow')}:</strong>{' '}
          {inn.fow.map((f, i) => (
            <span key={i} className="lv-fow-item"><span dir="ltr">{f.score}/{f.wkt}</span> <span dir="auto">{f.name}</span> <span dir="ltr">({f.over})</span></span>
          ))}
        </p>
      )}
    </details>
  );
}

function Hero({ feed, shaky }) {
  const { toast } = useDialog();
  const snap = feed.snapshot;
  const ended = feed.state === 'ended';
  const done = !!snap && (snap.status === 'done' || !!snap.result);
  const teams = snap?.teams || feed.teams || ['', ''];
  const title = snap?.title || feed.title || `${teams[0]} v/s ${teams[1]}`;
  const last = snap ? snap.innings[snap.innings.length - 1] : null;
  const others = snap ? snap.innings.slice(0, -1) : [];
  const bpo = snap?.bpo || 6;
  const now = snap?.now;
  const chasing = !!now && now.target != null;
  const result = snap ? resultText(snap, t) : '';
  const line = snap && !done && !ended ? situation(snap, t) : '';
  const rrr = chasing && now.need > 0 && now.balls_left > 0 ? runRate(now.need, now.balls_left, bpo) : null;
  const badge = ended || done ? 'ended' : snap?.status === 'break' ? 'break' : 'live';

  async function share() {
    const outcome = await sendCard({ blob: null, text: t('k_live_share_text', { title }), link: window.location.href, fileName: 'live.png' });
    if (outcome === 'copied') toast(t('k_link_copied'), 'success');
    if (outcome === 'failed') toast(t('k_sh_copy_fail'), 'error');
  }

  return (
    <div className={`lv-hero ${badge}`}>
      <span className="lv-hero-glow" aria-hidden="true" />
      <div className="lv-hero-top">
        {badge === 'live' && <span className="lv-badge live"><i aria-hidden="true" />{t('k_live_badge')}</span>}
        {badge === 'break' && <span className="lv-badge break"><Timer size={14} aria-hidden="true" />{t('k_live_break')}</span>}
        {badge === 'ended' && <span className="lv-badge ended"><Trophy size={14} aria-hidden="true" />{t('k_live_finished')}</span>}
        {snap && (snap.format || snap.overs) && (
          <span className="lv-meta">{[snap.format && snap.format !== 'Custom' ? snap.format : '', snap.overs ? t('k_live_ov', { overs: snap.overs }) : ''].filter(Boolean).join(' · ')}</span>
        )}
        <button type="button" className="btn share-btn lv-share" onClick={share}><Share2 size={17} aria-hidden="true" /><span>{t('k_sh_share')}</span></button>
      </div>
      <h1 className="lv-title" dir="auto">{title}</h1>

      {!snap && <p className="lv-soon">{t(ended ? 'k_live_finished' : 'k_live_soon')}</p>}

      {last && (
        <div className="lv-score">
          <span className="lv-batting" dir="auto">{inningsLabel(snap, last, t)}</span>
          <span className="lv-runs" dir="ltr" aria-live="polite">
            <Flip value={last.runs} /><b>/</b><Flip value={last.wkts} />{last.declared && <small>d</small>}
          </span>
          <span className="lv-overs" dir="ltr">({snap.overs && !twoInnings(snap) ? t('k_live_ov_of', { overs: last.overs, total: snap.overs }) : t('k_live_ov', { overs: last.overs })})</span>
        </div>
      )}
      {others.length > 0 && (
        <div className="lv-others">
          {others.map((inn, i) => (
            <span key={i}><span dir="auto">{inningsLabel(snap, inn, t)}</span> <strong dir="ltr">{scoreText(inn)}</strong> <em dir="ltr">({inn.overs})</em></span>
          ))}
        </div>
      )}

      {result && <p className="lv-result" dir="auto">{result}</p>}
      {line && <p className="lv-sit" key={line}>{line}</p>}

      {last && !done && !ended && (
        <div className="lv-chips">
          <span className="lv-chip"><em>{t('k_live_crr')}</em><strong dir="ltr"><Flip value={runRate(last.runs, last.balls, bpo)} /></strong></span>
          {rrr && <span className="lv-chip hot"><em>{t('k_live_rrr')}</em><strong dir="ltr"><Flip value={rrr} /></strong></span>}
          {chasing && <span className="lv-chip"><strong>{t('k_live_target', { n: now.target })}</strong></span>}
        </div>
      )}

      <div className="lv-foot">
        {shaky ? <span className="lv-shaky" role="status"><WifiOff size={14} aria-hidden="true" />{t('k_live_reconnecting')}</span>
          : <span>{t('k_live_updated', { time: clock(feed.updated_at) })}</span>}
      </div>
    </div>
  );
}

export default function Live() {
  const { id } = useParams();
  const { feed, status, shaky, retry } = useLiveFeed(id);

  if (status === 'missing') {
    return (
      <div className="container section">
        <EmptyState icon={Radio} title={t('k_live_not_found')}>{t('k_live_not_found_msg')}</EmptyState>
        <p className="lv-back"><Link to="/" className="btn btn-primary btn-icon"><HomeIcon size={16} aria-hidden="true" /> {t('k_back_home')}</Link></p>
      </div>
    );
  }
  if (!feed && status === 'error') {
    return (
      <div className="container section">
        <EmptyState icon={WifiOff} title={t('k_live_title')}>{t('k_err_network')}</EmptyState>
        <p className="lv-back"><button type="button" className="btn btn-primary btn-icon" onClick={retry}><RefreshCw size={16} aria-hidden="true" /> {t('k_try_again')}</button></p>
      </div>
    );
  }
  if (!feed) {
    return (
      <div className="container section lv-page" aria-busy="true" aria-label={t('k_live_loading')}>
        <div className="lv-hero lv-skel"><span className="skel skel-line w30" /><span className="skel skel-line tall w60" /><span className="skel skel-line w40" /></div>
      </div>
    );
  }
  const snap = feed.snapshot;
  const lastIndex = snap ? snap.innings.length - 1 : 0;
  return (
    <div className="container section lv-page">
      <Hero feed={feed} shaky={shaky} />
      {snap && snap.status !== 'done' && feed.state !== 'ended' && <Crease snap={snap} />}
      {snap && snap.status !== 'done' && feed.state !== 'ended' && <OverCard snap={snap} />}
      {snap && (
        <>
          <h2 className="lv-h2" data-reveal>{t('k_live_scorecard')}</h2>
          {/* newest innings first; it starts open */}
          {snap.innings.map((inn, i) => ({ inn, i })).reverse().map(({ inn, i }) => (
            <InningsCard key={i} snap={snap} inn={inn} index={lastIndex - i} open={i === lastIndex || snap.status === 'done'} />
          ))}
        </>
      )}
    </div>
  );
}
