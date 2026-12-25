import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ListOrdered, ShieldCheck } from 'lucide-react';
import { api, cached } from '../api';
import { CountUp } from '../motion';
import { t } from '../i18n';
import './pointstable.css';

// Tournament points table as GET /api/tournaments/:id/table sends it. Used on the tournament
// page (all rows), on the home page (a short one) and as the preview on the admin screen.

// form letter -> [key of the letter shown, key of the full word, css class]
const FORM = {
  W: ['k_tt_f_w', 'k_won', 'w'],
  L: ['k_tt_f_l', 'k_lost', 'l'],
  T: ['k_tt_f_t', 'k_tied', 't'],
  N: ['k_tt_f_n', 'k_no_result', 'n'],
};

// The last games as coloured dots, oldest first. The newest one is a little bigger.
export function FormDots({ form }) {
  const list = (form || []).filter((f) => FORM[f]);
  if (list.length === 0) return <span className="tt-form none" aria-hidden="true">-</span>;
  return (
    <span className="tt-form" role="img" aria-label={list.map((f) => t(FORM[f][1])).join(', ')}>
      {list.map((f, i) => (
        <i key={i} className={`tt-dot ${FORM[f][2]} ${i === list.length - 1 ? 'last' : ''}`} style={{ '--d': i }} aria-hidden="true">{t(FORM[f][0])}</i>
      ))}
    </span>
  );
}

// The rows to draw when only `limit` fit: the top ones, with the club's own row kept in view.
export function visibleRows(rows, limit) {
  const list = Array.isArray(rows) ? rows : [];
  if (!limit || list.length <= limit) return { shown: list, cut: false };
  const shown = list.slice(0, limit);
  const club = list.find((r) => r.club);
  if (club && !shown.includes(club)) shown[limit - 1] = club;
  return { shown, cut: true };
}

const COLS = [
  ['p', 'k_tt_col_p', 'k_tt_played', 'played', ''],
  ['w', 'k_tt_col_w', 'k_won', 'won', ''],
  ['l', 'k_tt_col_l', 'k_lost', 'lost', ''],
  ['t', 'k_tt_col_t', 'k_tied', 'tied', 'tt-wide'],
  ['nr', 'k_tt_col_nr', 'k_no_result', 'no_result', 'tt-wide'],
];

export default function PointsTable({ data, limit = 0 }) {
  const { shown, cut } = visibleRows(data?.rows, limit);
  const qualify = Number(data?.qualify) || 0;
  return (
    <div className={`tt-card ${limit ? 'compact' : ''}`}>
      <span className="tt-glow" aria-hidden="true" />
      <table className="tt-table">
        <thead>
          <tr>
            <th scope="col" className="tt-c-pos" aria-label={t('k_tt_pos')}>#</th>
            <th scope="col" className="tt-c-team">{t('k_tt_team')}</th>
            {COLS.map(([key, short, full, , wide]) => (
              <th scope="col" key={key} className={`tt-c-num ${wide}`} title={t(full)} aria-label={t(full)}>{t(short)}</th>
            ))}
            <th scope="col" className="tt-c-pts" title={t('k_points')} aria-label={t('k_points')}>{t('k_tt_col_pts')}</th>
            <th scope="col" className="tt-c-nrr" title={t('k_tt_nrr')} aria-label={t('k_tt_nrr')}>{t('k_tt_col_nrr')}</th>
            <th scope="col" className="tt-c-form tt-wide" title={t('k_tt_form_last', { n: 5 })}>{t('k_tt_form')}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => {
            const extras = [[r.tied, 'k_tt_col_t'], [r.no_result, 'k_tt_col_nr']].filter(([n]) => n > 0);
            const cls = [r.club ? 'club' : '', r.qualifies ? 'q' : '', qualify && r.rank === qualify && r.rank < (data.rows || []).length ? 'cutline' : ''].join(' ');
            return (
              <tr key={r.team_id} className={cls} style={{ '--i': i }}>
                <td className="tt-c-pos"><span className="tt-rank" dir="ltr">{r.rank}</span></td>
                <th scope="row" className="tt-c-team">
                  <span className="tt-name" dir="auto">{r.name}</span>
                  {r.club && <span className="tt-us"><ShieldCheck size={11} aria-hidden="true" />{t('k_tt_us')}</span>}
                  <span className="tt-sub tt-narrow">
                    <FormDots form={r.form} />
                    {extras.map(([n, key]) => <small key={key}>{t(key)} <b dir="ltr">{n}</b></small>)}
                  </span>
                </th>
                {COLS.map(([key, , , field, wide]) => (
                  <td key={key} className={`tt-c-num ${wide}`}><span dir="ltr">{r[field]}</span></td>
                ))}
                <td className="tt-c-pts"><strong dir="ltr"><CountUp value={r.points} /></strong></td>
                <td className="tt-c-nrr"><span dir="ltr" className={r.nrr > 0 ? 'pos' : r.nrr < 0 ? 'neg' : ''}>{r.nrr_text}</span></td>
                <td className="tt-c-form tt-wide"><FormDots form={r.form} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {(qualify > 0 || cut) && (
        <div className="tt-foot">
          {qualify > 0 && <span className="tt-legend"><i aria-hidden="true" />{t('k_tt_qualify', { n: qualify })}</span>}
          {cut && <span className="tt-more">{t('k_tt_teams_n', { n: data.rows.length })}</span>}
        </div>
      )}
    </div>
  );
}

// Home page: the table of the newest tournament that has one. Draws nothing when there is none.
export function HomePointsTable() {
  const [list, setList] = useState(() => cached('/api/tournament-tables'));
  const id = Array.isArray(list) && list.length > 0 ? list[0].id : null;
  const [data, setData] = useState(() => (id ? cached(`/api/tournaments/${id}/table`) : null));

  useEffect(() => { api.getTournamentTables().then(setList).catch(() => {}); }, []);
  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    setData(cached(`/api/tournaments/${id}/table`));
    api.getTournamentTable(id).then((d) => { if (live) setData(d); }).catch(() => {});
    return () => { live = false; };
  }, [id]);

  if (!id || !data?.has_table || data.tournament?.id !== id) return null;
  return (
    <section className="tt-home">
      <div className="section-head" data-reveal>
        <h2>{t('k_tt_title')}</h2>
        <Link to={`/tournaments/${id}`} className="section-link">{t('k_tt_full')} <ArrowRight size={15} aria-hidden="true" /></Link>
      </div>
      <div data-reveal>
        <Link to={`/tournaments/${id}`} className="tt-home-name"><ListOrdered size={16} aria-hidden="true" /><span dir="auto">{data.tournament.name}</span></Link>
        <PointsTable data={data} limit={5} />
      </div>
    </section>
  );
}
