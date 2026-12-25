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
- **Send PDF.** Builds the PDF first, then "Share now" opens the phone's share sheet with the file
  attached (download where the browser cannot share files). On the result card, the Scoreboard and
  every History card, with an "Upload on club website" link on finished matches.
- **Send this match to another phone** (More menu, History cards): one small file in the backup
  format (`single: true`). Restore on the other phone adds it; if that match is already there and
  differs, both copies are shown and the scorer chooses. Never replaced silently.
- **Over-end strip:** after the last ball of an over a thin line at the top shows the over, score
  and run rate (and what is needed in a chase) with a Share button; off / on in the More menu.
  "Share score now" sends the same text at any time, in the language on screen.
- **Match safety:** the screen stays on while scoring (Wake Lock), the browser is asked to keep the
  saved matches, the home screen says how old the last backup is, and "Install app" appears when
  the browser offers it.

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
- `src/handover.js` (match / backup file rules), `src/livetext.js` (the shared score message),
  `src/share.js`, `src/safety.js`, `src/SendDialogs.jsx`, `src/OverStrip.jsx`, `src/extras.css`.
  Tests for the file rules and the message: `test/handover.test.js`.
- `src/squad.js` + `SquadTools.jsx`: the club squad (loaded once from the club API, kept in
  `cs_squad`), the "use English letters" hint and "Same teams again".
- Rain: `reduceOvers` / `reviseTarget` / `suggestTarget` in `engine.js`. A cut is stored on the
  innings (`revised`), never in `config`, so older saved matches replay unchanged.
- `src/milestones.js` + `MilestoneBanner.jsx`: 50 / 100, 3 / 5 wickets, hat-trick, partnership
  alerts (summary before vs after an entry). `src/resultcard.js` + `CardDialog.jsx`: the
  1080 x 1350 result picture. Styles in `src/matchday.css`.
  Tests: `test/engine.test.js` (rain, hat-trick), `test/milestones.test.js`, `test/squad.test.js`.
- `public/sw.js`: offline support.
