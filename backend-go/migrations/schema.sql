-- The Challengers Cricket Club — Database Schema

CREATE TABLE IF NOT EXISTS admins (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS team_info (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL DEFAULT 'The Challengers',
    tagline VARCHAR(255),
    founded_year INT,
    logo_url TEXT,
    about TEXT
);

CREATE TABLE IF NOT EXISTS players (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    role VARCHAR(30) NOT NULL CHECK (role IN ('Batsman','Bowler','All-rounder','Wicketkeeper')),
    batting_style VARCHAR(50),      -- e.g. 'Right-hand bat', 'Left-hand bat'
    bowling_style VARCHAR(50),      -- e.g. 'Right-arm fast', 'Left-arm spin', or NULL
    jersey_number INT,
    bio TEXT,                       -- e.g. "Captain, aggressive top-order batsman"
    fielding_notes TEXT,            -- e.g. "Poor fielder"
    photo_url TEXT,
    is_captain BOOLEAN DEFAULT FALSE,
    is_vice_captain BOOLEAN DEFAULT FALSE,
    is_wicketkeeper BOOLEAN DEFAULT FALSE,
    joined_date DATE DEFAULT CURRENT_DATE,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tournaments (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    year INT,
    start_date DATE,
    end_date DATE
);

CREATE TABLE IF NOT EXISTS matches (
    id SERIAL PRIMARY KEY,
    tournament_id INT REFERENCES tournaments(id) ON DELETE SET NULL,
    opponent VARCHAR(150) NOT NULL,
    match_date DATE NOT NULL,
    venue VARCHAR(150),
    our_score VARCHAR(50),          -- e.g. "182/6 (20)"
    opponent_score VARCHAR(50),
    result VARCHAR(20) CHECK (result IN ('Won','Lost','Tied','No Result','Upcoming')) DEFAULT 'Upcoming',
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scorecards (
    id SERIAL PRIMARY KEY,
    match_id INT REFERENCES matches(id) ON DELETE CASCADE,
    pdf_url TEXT,
    raw_text TEXT,                  -- extracted text from the PDF, kept for reference/debugging
    is_reviewed BOOLEAN DEFAULT FALSE, -- true once admin confirms parsed stats below
    content_hash TEXT,
    uploaded_at TIMESTAMP DEFAULT NOW()
);

ALTER TABLE scorecards ADD COLUMN IF NOT EXISTS content_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_scorecards_hash ON scorecards(content_hash);

CREATE TABLE IF NOT EXISTS batting_stats (
    id SERIAL PRIMARY KEY,
    match_id INT REFERENCES matches(id) ON DELETE CASCADE,
    player_id INT REFERENCES players(id) ON DELETE CASCADE,
    runs INT DEFAULT 0,
    balls_faced INT DEFAULT 0,
    fours INT DEFAULT 0,
    sixes INT DEFAULT 0,
    is_out BOOLEAN DEFAULT TRUE,
    dismissal_type VARCHAR(50),     -- e.g. 'Caught', 'Bowled', 'Not Out', 'Run Out'
    UNIQUE(match_id, player_id)
);

CREATE TABLE IF NOT EXISTS bowling_stats (
    id SERIAL PRIMARY KEY,
    match_id INT REFERENCES matches(id) ON DELETE CASCADE,
    player_id INT REFERENCES players(id) ON DELETE CASCADE,
    overs NUMERIC(4,1) DEFAULT 0,   -- e.g. 4.0 overs
    maidens INT DEFAULT 0,
    runs_conceded INT DEFAULT 0,
    wickets INT DEFAULT 0,
    UNIQUE(match_id, player_id)
);

ALTER TABLE players ADD COLUMN IF NOT EXISTS fielding_notes TEXT;
ALTER TABLE players ADD COLUMN IF NOT EXISTS is_wicketkeeper BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_batting_player ON batting_stats(player_id);
CREATE INDEX IF NOT EXISTS idx_bowling_player ON bowling_stats(player_id);
CREATE INDEX IF NOT EXISTS idx_matches_tournament ON matches(tournament_id);

-- Uploaded photos / scorecard PDFs live in Postgres so they survive redeploys
-- on hosts with an ephemeral disk (served at /uploads/<name>).
CREATE TABLE IF NOT EXISTS files (
    name TEXT PRIMARY KEY,
    content_type TEXT NOT NULL,
    data BYTEA NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);

-- ===== Multi-innings stats, draws and result notes =====
-- A player can bat / bowl in more than one innings of the same match (Test = 2 innings each),
-- so stats are now unique per (match, player, innings) instead of per (match, player).
ALTER TABLE batting_stats ADD COLUMN IF NOT EXISTS innings_no INT NOT NULL DEFAULT 1;
ALTER TABLE bowling_stats ADD COLUMN IF NOT EXISTS innings_no INT NOT NULL DEFAULT 1;
ALTER TABLE batting_stats DROP CONSTRAINT IF EXISTS batting_stats_match_id_player_id_key;
ALTER TABLE bowling_stats DROP CONSTRAINT IF EXISTS bowling_stats_match_id_player_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_batting_unique ON batting_stats(match_id, player_id, innings_no);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bowling_unique ON bowling_stats(match_id, player_id, innings_no);

-- Test matches can be drawn; keep the human-readable result ("Asad won by 5 wickets").
ALTER TABLE matches DROP CONSTRAINT IF EXISTS matches_result_check;
ALTER TABLE matches ADD CONSTRAINT matches_result_check
    CHECK (result IN ('Won','Lost','Tied','No Result','Upcoming','Draw'));
ALTER TABLE matches ADD COLUMN IF NOT EXISTS result_note TEXT;

-- Switch a match in/out of player stats, leaderboard and team record without deleting it.
ALTER TABLE matches ADD COLUMN IF NOT EXISTS in_records BOOLEAN NOT NULL DEFAULT TRUE;

-- Fixtures: a match with result 'Upcoming' can carry its start time, "HH:MM" on the 24-hour clock.
ALTER TABLE matches ADD COLUMN IF NOT EXISTS match_time TEXT;

-- ===== Scorer (removed from the website) =====
-- Ball-by-ball matches from the old admin scorer, one JSON document each. Nothing reads this
-- any more; the table is kept so those matches are not lost (and the backup still saves it).
-- (Not "live_matches": an older, reverted live scorer left a table with that name and a
-- different shape in some databases, which CREATE TABLE IF NOT EXISTS would silently keep.)
CREATE TABLE IF NOT EXISTS scorer_matches (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    format TEXT NOT NULL DEFAULT '',
    state JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live','finished')),
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    match_id INT REFERENCES matches(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- Optional short clip per player (e.g. walks in and folds arms), played once on the profile.
ALTER TABLE players ADD COLUMN IF NOT EXISTS intro_video_url TEXT;

-- ===== Languages =====
-- Every fixed text on the website, one row per key and language (k_home + hi -> Hindi for "Home").
-- First filled from migrations/translations.txt; edit the value here to change the wording.
CREATE TABLE IF NOT EXISTS translations (
    key TEXT NOT NULL,
    lang TEXT NOT NULL CHECK (lang IN ('en','hi','mr','ar','ur')),
    value TEXT NOT NULL,
    PRIMARY KEY (key, lang)
);

-- ===== Club desk =====
-- Extra club details kept next to team_info (ground_address, maps_url, whatsapp), one row per key.
CREATE TABLE IF NOT EXISTS club_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
-- Set when an admin corrects a match by hand; re-reading old scorecards then leaves it alone.
ALTER TABLE matches ADD COLUMN IF NOT EXISTS edited_at TIMESTAMP;
-- Short notices for the top of the home page, shown up to and including ends_on.
CREATE TABLE IF NOT EXISTS club_notices (
    id SERIAL PRIMARY KEY,
    body TEXT NOT NULL,
    ends_on DATE NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);
-- Sponsors strip on the home page (at most 8, enforced by sp_club_sponsor_create).
CREATE TABLE IF NOT EXISTS club_sponsors (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    link_url TEXT,
    logo_url TEXT,
    created_at TIMESTAMP DEFAULT NOW()
);

-- ===== Who is coming? (availability.go) =====
-- One answer per player and fixture: 'in', 'maybe' or 'out'. A player with no row has not answered.
-- The rows go with their match or player. Once the match is played they are no longer shown, and
-- sp_av_set clears them out the next time anyone answers for any fixture.
CREATE TABLE IF NOT EXISTS match_availability (
    match_id INT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    player_id INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('in','maybe','out')),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (match_id, player_id)
);

-- ===== Live score link (internal/server/live.go) =====
-- The code the scorer app must give to put a match live: one row, bcrypt hash only.
-- No row or a NULL hash = live scoring is off.
CREATE TABLE IF NOT EXISTS live_settings (
    id INT PRIMARY KEY CHECK (id = 1),
    code_hash TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- One row per match put live from the scorer app. token_hash is the SHA-256 of the secret the
-- phone keeps; snapshot is the checked JSON the website shows. (Not "live_matches": see above.)
CREATE TABLE IF NOT EXISTS live_feeds (
    id SERIAL PRIMARY KEY,
    token_hash TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    team_a TEXT NOT NULL DEFAULT '',
    team_b TEXT NOT NULL DEFAULT '',
    snapshot JSONB,
    ended BOOLEAN NOT NULL DEFAULT FALSE,
    rev INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    pushed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ
);
-- TRUE: started by anyone without the club's code. Only people with the link see it. It is not
-- listed on the club's home page and does not use up the club's own places.
ALTER TABLE live_feeds ADD COLUMN IF NOT EXISTS open_link BOOLEAN NOT NULL DEFAULT FALSE;

-- ===== Tournament points table (internal/server/pointstable.go, tournament_table.go) =====
-- The club's own games come from the matches table. These hold what a real table needs on top:
-- the other teams, the points rules and the games between two other teams. Everything goes with
-- its tournament.
CREATE TABLE IF NOT EXISTS tournament_table_settings (
    tournament_id INT PRIMARY KEY REFERENCES tournaments(id) ON DELETE CASCADE,
    pts_win INT NOT NULL DEFAULT 2,
    pts_tie INT NOT NULL DEFAULT 1,
    pts_nr INT NOT NULL DEFAULT 1,
    pts_loss INT NOT NULL DEFAULT 0,
    overs_limit INT,                -- overs per innings, for the all-out rule of net run rate; NULL = not set
    qualify_n INT                   -- the top N teams qualify; NULL = no line
);
-- The other teams (the club itself is never stored: it is always in the table).
CREATE TABLE IF NOT EXISTS tournament_teams (
    id SERIAL PRIMARY KEY,
    tournament_id INT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tournament_teams_tournament ON tournament_teams(tournament_id);
-- "This opponent spelling is that team": another way a team is written in the club's matches.
CREATE TABLE IF NOT EXISTS tournament_team_aliases (
    id SERIAL PRIMARY KEY,
    team_id INT NOT NULL REFERENCES tournament_teams(id) ON DELETE CASCADE,
    alias TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tournament_team_aliases_team ON tournament_team_aliases(team_id);
-- Games between two other teams, typed by the admin. Score lines as the site writes them:
-- "120-4 (20.0)". result: 'A' / 'B' = that team won, 'Tie', 'NR' = no result.
-- A team with results cannot be deleted (sp_tt_team_delete refuses); deleting the tournament
-- takes teams and results together.
CREATE TABLE IF NOT EXISTS tournament_results (
    id SERIAL PRIMARY KEY,
    tournament_id INT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    team_a INT NOT NULL REFERENCES tournament_teams(id),
    team_b INT NOT NULL REFERENCES tournament_teams(id),
    match_date DATE NOT NULL,
    score_a TEXT,
    score_b TEXT,
    result TEXT NOT NULL CHECK (result IN ('A','B','Tie','NR')),
    created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tournament_results_tournament ON tournament_results(tournament_id);
