# Challengers Scorer

A free, public ball-by-ball cricket scorer. No sign-up, no server: every match is saved on the
phone that scores it, and the app opens and scores with no network once visited.

- **New match:** teams, toss, opted to, match type (**T20**, **ODI**, **Test**, or **Custom** overs),
  Advanced settings (players a side, overs per bowler, wide / no-ball runs, free hit, follow-on,
  date, venue, batting order).
- **Scoring pad:** Wide / No Ball / Byes / Leg Byes / Wicket toggles, then the runs; Undo, Swap,
  Retire, Partnerships, Extras, and More (penalty runs, bowler change mid-over, declare, end innings,
  revised target, end match as draw / tie / abandoned / result).
- **Test:** 2 innings a side, no over limit, declarations, lead / trail, follow-on, innings wins, draws.
- **Scoreboard, Analysis** (worm, run rate, manhattan), **History / Teams / Players** stats.
- **Download PDF / Share.** The PDF uses the usual phone-scorer scorecard layout, so the club
  website's Admin → Upload Scorecard reads it directly.

## Languages
English, Hindi, Marathi, Arabic and Urdu (Arabic and Urdu right to left), chosen from the "EN" pill.
The wording lives in the club database (`translations` table, keys `k_sc_...`) and is read from the club
API, then kept on the phone for offline grounds; English is bundled in `src/en.json`. The scorecard
PDF is always English so the club website can read it.

## Run it
```bash
cd scorer
npm install
npm run dev      # http://localhost:5173
npm run build    # production files in dist/
```

## Deploy (Vercel)
New project from this repository, **Root Directory** `scorer`, framework Vite. No environment
variables. `vercel.json` adds the security headers and serves `index.html` for every path.

## Files
- `src/engine.js`: the scoring rules. A match is plain JSON (a list of events per innings);
  every number is worked out again from the events, which is what makes Undo simple.
- `src/store.js`: saving matches in the phone's storage.
- `src/Home.jsx`, `ScorerSetup.jsx`, `ScorerLive.jsx`, `ScorecardView.jsx`, `Analysis.jsx`: screens.
- `src/pdf.js`: the scorecard PDF. Keep each row on its own text line: the club website's
  parser (`backend-go/internal/pdfparser`, test `TestScorerAppPDFText`) depends on it.
- `public/sw.js`: offline support.
