-- The Challengers Cricket Club — database routines
--
-- Every read the API does is a function here (fn_*), every write a stored procedure (sp_*).
-- The Go handlers only call these; no table is queried directly from Go. The file is applied
-- after schema.sql on every start (CREATE OR REPLACE, so it is safe to run again and again).
-- Column casts are explicit so the function row types stay stable even if a column type changes.

-- ===================================================================== admins
CREATE OR REPLACE FUNCTION fn_admin_by_username(p_username TEXT)
RETURNS TABLE(id INT, password_hash TEXT) LANGUAGE sql STABLE AS $$
    SELECT id, password_hash::text FROM admins WHERE username = p_username
$$;

CREATE OR REPLACE FUNCTION fn_admin_by_id(p_id INT)
RETURNS TABLE(id INT, username TEXT, password_hash TEXT) LANGUAGE sql STABLE AS $$
    SELECT id, username::text, password_hash::text FROM admins WHERE id = p_id
$$;

-- Change the login name and/or password hash of one admin.
CREATE OR REPLACE PROCEDURE sp_admin_set_credentials(p_id INT, p_username TEXT, p_hash TEXT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE admins SET username = p_username, password_hash = p_hash WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

-- ===================================================================== files (uploads)
CREATE OR REPLACE FUNCTION fn_file(p_name TEXT)
RETURNS TABLE(content_type TEXT, data BYTEA) LANGUAGE sql STABLE AS $$
    SELECT content_type::text, data FROM files WHERE name = p_name
$$;

CREATE OR REPLACE PROCEDURE sp_file_insert(p_name TEXT, p_content_type TEXT, p_data BYTEA, p_ignore_existing BOOLEAN DEFAULT FALSE)
LANGUAGE plpgsql AS $$
BEGIN
    IF p_ignore_existing THEN
        INSERT INTO files (name, content_type, data) VALUES (p_name, p_content_type, p_data) ON CONFLICT (name) DO NOTHING;
    ELSE
        INSERT INTO files (name, content_type, data) VALUES (p_name, p_content_type, p_data);
    END IF;
END $$;

-- ===================================================================== team
CREATE OR REPLACE FUNCTION fn_team()
RETURNS TABLE(id INT, name TEXT, tagline TEXT, founded_year INT, logo_url TEXT, about TEXT) LANGUAGE sql STABLE AS $$
    SELECT id, name::text, tagline::text, founded_year, logo_url::text, about::text FROM team_info ORDER BY id LIMIT 1
$$;

-- One row only: update it if it exists, otherwise create it.
CREATE OR REPLACE PROCEDURE sp_team_upsert(p_name TEXT, p_tagline TEXT, p_founded_year INT, p_logo_url TEXT, p_about TEXT)
LANGUAGE plpgsql AS $$
DECLARE v_id INT;
BEGIN
    SELECT id INTO v_id FROM team_info ORDER BY id LIMIT 1;
    IF v_id IS NULL THEN
        INSERT INTO team_info (name, tagline, founded_year, logo_url, about) VALUES (p_name, p_tagline, p_founded_year, p_logo_url, p_about);
    ELSE
        UPDATE team_info SET name = p_name, tagline = p_tagline, founded_year = p_founded_year, logo_url = p_logo_url, about = p_about WHERE id = v_id;
    END IF;
END $$;

-- ===================================================================== players
CREATE OR REPLACE FUNCTION fn_players()
RETURNS TABLE(id INT, name TEXT, role TEXT, batting_style TEXT, bowling_style TEXT, jersey_number INT, bio TEXT, fielding_notes TEXT,
              photo_url TEXT, is_captain BOOLEAN, is_vice_captain BOOLEAN, is_wicketkeeper BOOLEAN, joined_date DATE, intro_video_url TEXT)
LANGUAGE sql STABLE AS $$
    SELECT id, name::text, role::text, batting_style::text, bowling_style::text, jersey_number, bio::text, fielding_notes::text,
           photo_url::text, is_captain, is_vice_captain, is_wicketkeeper, joined_date, intro_video_url::text
    FROM players ORDER BY is_captain DESC, is_vice_captain DESC, name ASC
$$;

CREATE OR REPLACE FUNCTION fn_player(p_id INT)
RETURNS TABLE(id INT, name TEXT, role TEXT, batting_style TEXT, bowling_style TEXT, jersey_number INT, bio TEXT, fielding_notes TEXT,
              photo_url TEXT, is_captain BOOLEAN, is_vice_captain BOOLEAN, is_wicketkeeper BOOLEAN, joined_date DATE, intro_video_url TEXT)
LANGUAGE sql STABLE AS $$
    SELECT id, name::text, role::text, batting_style::text, bowling_style::text, jersey_number, bio::text, fielding_notes::text,
           photo_url::text, is_captain, is_vice_captain, is_wicketkeeper, joined_date, intro_video_url::text
    FROM players WHERE id = p_id
$$;

-- id + name of everyone, for matching names on scorecards.
CREATE OR REPLACE FUNCTION fn_player_names()
RETURNS TABLE(id INT, name TEXT) LANGUAGE sql STABLE AS $$
    SELECT id, name::text FROM players ORDER BY name
$$;

-- Career totals, counting only matches that are in the club records.
CREATE OR REPLACE FUNCTION fn_player_career_batting(p_id INT)
RETURNS TABLE(innings INT, runs INT, balls INT, highest INT, times_out INT, fours INT, sixes INT) LANGUAGE sql STABLE AS $$
    SELECT COUNT(*)::int, COALESCE(SUM(runs),0)::int, COALESCE(SUM(balls_faced),0)::int, COALESCE(MAX(runs),0)::int,
           (COUNT(*) FILTER (WHERE is_out = true))::int, COALESCE(SUM(fours),0)::int, COALESCE(SUM(sixes),0)::int
    FROM batting_stats WHERE player_id = p_id AND match_id IN (SELECT id FROM matches WHERE in_records AND result <> 'Upcoming')
$$;

-- Overs are kept in cricket notation: 8.5 means 8 overs and 5 balls, not eight and a half.
-- Totals and economy rates go through balls, or 0.5 + 0.5 would come out as 1.0 instead of 1.4.
CREATE OR REPLACE FUNCTION fn_overs_balls(o DOUBLE PRECISION)
RETURNS INT LANGUAGE sql IMMUTABLE AS $$
    SELECT (FLOOR(COALESCE(o, 0)) * 6 + ROUND((COALESCE(o, 0) - FLOOR(COALESCE(o, 0))) * 10))::int
$$;

CREATE OR REPLACE FUNCTION fn_balls_overs(b BIGINT)
RETURNS DOUBLE PRECISION LANGUAGE sql IMMUTABLE AS $$
    SELECT (FLOOR(COALESCE(b, 0) / 6) + MOD(COALESCE(b, 0), 6) / 10.0)::double precision
$$;

CREATE OR REPLACE FUNCTION fn_player_career_bowling(p_id INT)
RETURNS TABLE(innings INT, overs DOUBLE PRECISION, runs_conceded DOUBLE PRECISION, wickets INT, maidens INT) LANGUAGE sql STABLE AS $$
    SELECT COUNT(*)::int, fn_balls_overs(COALESCE(SUM(fn_overs_balls(overs)),0)), COALESCE(SUM(runs_conceded),0)::double precision,
           COALESCE(SUM(wickets),0)::int, COALESCE(SUM(maidens),0)::int
    FROM bowling_stats WHERE player_id = p_id AND match_id IN (SELECT id FROM matches WHERE in_records AND result <> 'Upcoming')
$$;

-- The squad list with the few career totals a squad card needs for its badge, in one query.
-- (A separate function from fn_players, so a server still running the older code keeps working
-- while a new one starts.)
CREATE OR REPLACE FUNCTION fn_players_with_totals()
RETURNS TABLE(id INT, name TEXT, role TEXT, batting_style TEXT, bowling_style TEXT, jersey_number INT, bio TEXT, fielding_notes TEXT,
              photo_url TEXT, is_captain BOOLEAN, is_vice_captain BOOLEAN, is_wicketkeeper BOOLEAN, joined_date DATE, intro_video_url TEXT,
              runs INT, wickets INT, matches INT, highest INT, best_wickets INT, sixes INT)
LANGUAGE sql STABLE AS $$
    WITH counted AS (SELECT m.id FROM matches m WHERE m.in_records AND m.result IS DISTINCT FROM 'Upcoming'),
    bat AS (SELECT bs.player_id, SUM(bs.runs)::int AS runs, MAX(bs.runs)::int AS highest, SUM(bs.sixes)::int AS sixes
            FROM batting_stats bs WHERE bs.match_id IN (SELECT c.id FROM counted c) GROUP BY bs.player_id),
    bowl AS (SELECT bw.player_id, SUM(bw.wickets)::int AS wickets, MAX(bw.wickets)::int AS best
             FROM bowling_stats bw WHERE bw.match_id IN (SELECT c.id FROM counted c) GROUP BY bw.player_id),
    played AS (SELECT u.player_id, COUNT(DISTINCT u.match_id)::int AS matches
               FROM (SELECT bs.player_id, bs.match_id FROM batting_stats bs UNION ALL SELECT bw.player_id, bw.match_id FROM bowling_stats bw) u
               WHERE u.match_id IN (SELECT c.id FROM counted c) GROUP BY u.player_id)
    SELECT p.id, p.name::text, p.role::text, p.batting_style::text, p.bowling_style::text, p.jersey_number, p.bio::text, p.fielding_notes::text,
           p.photo_url::text, p.is_captain, p.is_vice_captain, p.is_wicketkeeper, p.joined_date, p.intro_video_url::text,
           COALESCE(bat.runs, 0), COALESCE(bowl.wickets, 0), COALESCE(played.matches, 0),
           COALESCE(bat.highest, 0), COALESCE(bowl.best, 0), COALESCE(bat.sixes, 0)
    FROM players p
    LEFT JOIN bat ON bat.player_id = p.id
    LEFT JOIN bowl ON bowl.player_id = p.id
    LEFT JOIN played ON played.player_id = p.id
    ORDER BY p.is_captain DESC, p.is_vice_captain DESC, p.name ASC
$$;

-- One row per match innings the player batted or bowled in, newest first: the match log on the
-- profile, and what the browser works the badges and extra tiles out from.
-- two_innings is true when the match had a second innings per side (innings number is shown then).
CREATE OR REPLACE FUNCTION fn_player_match_log(p_id INT)
RETURNS TABLE(match_id INT, match_date DATE, opponent TEXT, innings_no INT, two_innings BOOLEAN,
              batted BOOLEAN, runs INT, balls INT, fours INT, sixes INT, is_out BOOLEAN,
              bowled BOOLEAN, overs DOUBLE PRECISION, maidens INT, runs_conceded INT, wickets INT)
LANGUAGE sql STABLE AS $$
    SELECT m.id, m.match_date, m.opponent::text, r.innings_no,
           (EXISTS (SELECT 1 FROM batting_stats x WHERE x.match_id = m.id AND x.innings_no > 1)
            OR EXISTS (SELECT 1 FROM bowling_stats y WHERE y.match_id = m.id AND y.innings_no > 1)),
           r.batted, r.runs, r.balls, r.fours, r.sixes, r.is_out,
           r.bowled, r.overs, r.maidens, r.runs_conceded, r.wickets
    FROM (
        SELECT COALESCE(b.match_id, w.match_id) AS match_id, COALESCE(b.innings_no, w.innings_no) AS innings_no,
               b.id IS NOT NULL AS batted, COALESCE(b.runs, 0) AS runs, COALESCE(b.balls_faced, 0) AS balls,
               COALESCE(b.fours, 0) AS fours, COALESCE(b.sixes, 0) AS sixes, COALESCE(b.is_out, false) AS is_out,
               w.id IS NOT NULL AS bowled, COALESCE(w.overs, 0)::double precision AS overs, COALESCE(w.maidens, 0) AS maidens,
               COALESCE(w.runs_conceded, 0) AS runs_conceded, COALESCE(w.wickets, 0) AS wickets
        FROM (SELECT * FROM batting_stats WHERE player_id = p_id) b
        FULL JOIN (SELECT * FROM bowling_stats WHERE player_id = p_id) w
               ON w.match_id = b.match_id AND w.innings_no = b.innings_no
    ) r
    JOIN matches m ON m.id = r.match_id
    WHERE m.in_records AND m.result IS DISTINCT FROM 'Upcoming'
    ORDER BY m.match_date DESC, m.id DESC, r.innings_no DESC
$$;

-- Who else already holds a role (captain / vice-captain / wicketkeeper)? NULL when nobody.
CREATE OR REPLACE FUNCTION fn_player_role_holder(p_role TEXT, p_except_id INT)
RETURNS TEXT LANGUAGE sql STABLE AS $$
    SELECT name::text FROM players
    WHERE ((p_role = 'captain' AND is_captain) OR (p_role = 'vice' AND is_vice_captain) OR (p_role = 'keeper' AND is_wicketkeeper))
      AND (p_except_id IS NULL OR id <> p_except_id)
    ORDER BY id LIMIT 1
$$;

CREATE OR REPLACE PROCEDURE sp_player_create(
    p_name TEXT, p_role TEXT, p_batting_style TEXT, p_bowling_style TEXT, p_jersey_number INT, p_bio TEXT, p_fielding_notes TEXT,
    p_photo_url TEXT, p_is_captain BOOLEAN, p_is_vice_captain BOOLEAN, p_is_wicketkeeper BOOLEAN, p_joined_date DATE, p_intro_video_url TEXT,
    INOUT p_id INT DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO players (name, role, batting_style, bowling_style, jersey_number, bio, fielding_notes, photo_url, is_captain, is_vice_captain, is_wicketkeeper, joined_date, intro_video_url)
    VALUES (p_name, p_role, p_batting_style, p_bowling_style, p_jersey_number, p_bio, p_fielding_notes, p_photo_url, p_is_captain, p_is_vice_captain, p_is_wicketkeeper,
            COALESCE(p_joined_date, CURRENT_DATE), p_intro_video_url)
    RETURNING id INTO p_id;
END $$;

CREATE OR REPLACE PROCEDURE sp_player_update(
    p_id INT, p_name TEXT, p_role TEXT, p_batting_style TEXT, p_bowling_style TEXT, p_jersey_number INT, p_bio TEXT, p_fielding_notes TEXT,
    p_photo_url TEXT, p_is_captain BOOLEAN, p_is_vice_captain BOOLEAN, p_is_wicketkeeper BOOLEAN, p_joined_date DATE, p_intro_video_url TEXT,
    INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE players SET name = p_name, role = p_role, batting_style = p_batting_style, bowling_style = p_bowling_style, jersey_number = p_jersey_number,
        bio = p_bio, fielding_notes = p_fielding_notes, photo_url = p_photo_url, is_captain = p_is_captain, is_vice_captain = p_is_vice_captain,
        is_wicketkeeper = p_is_wicketkeeper, joined_date = COALESCE(p_joined_date, joined_date), intro_video_url = p_intro_video_url
    WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

CREATE OR REPLACE PROCEDURE sp_player_delete(p_id INT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM players WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

-- ===================================================================== tournaments
CREATE OR REPLACE FUNCTION fn_tournaments()
RETURNS TABLE(id INT, name TEXT, year INT, start_date DATE, end_date DATE) LANGUAGE sql STABLE AS $$
    SELECT id, name::text, year, start_date, end_date FROM tournaments ORDER BY start_date DESC NULLS LAST
$$;

CREATE OR REPLACE PROCEDURE sp_tournament_create(p_name TEXT, p_year INT, p_start_date TEXT, p_end_date TEXT, INOUT p_id INT DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO tournaments (name, year, start_date, end_date)
    VALUES (p_name, p_year, NULLIF(p_start_date, '')::date, NULLIF(p_end_date, '')::date) RETURNING id INTO p_id;
END $$;

CREATE OR REPLACE PROCEDURE sp_tournament_update(p_id INT, p_name TEXT, p_year INT, p_start_date TEXT, p_end_date TEXT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE tournaments SET name = p_name, year = p_year, start_date = NULLIF(p_start_date, '')::date, end_date = NULLIF(p_end_date, '')::date WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

CREATE OR REPLACE PROCEDURE sp_tournament_delete(p_id INT)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM tournaments WHERE id = p_id;
END $$;

-- ===================================================================== matches
DROP FUNCTION IF EXISTS fn_matches();
CREATE OR REPLACE FUNCTION fn_matches()
RETURNS TABLE(id INT, tournament_id INT, opponent TEXT, match_date DATE, venue TEXT, our_score TEXT, opponent_score TEXT, result TEXT, tournament_name TEXT, in_records BOOLEAN, match_time TEXT)
LANGUAGE sql STABLE AS $$
    SELECT m.id, m.tournament_id, m.opponent::text, m.match_date, m.venue::text, m.our_score::text, m.opponent_score::text, m.result::text, t.name::text, m.in_records, m.match_time::text
    FROM matches m LEFT JOIN tournaments t ON m.tournament_id = t.id
    ORDER BY m.match_date DESC, m.id DESC
$$;

DROP FUNCTION IF EXISTS fn_match(INT);
CREATE OR REPLACE FUNCTION fn_match(p_id INT)
RETURNS TABLE(id INT, tournament_id INT, opponent TEXT, match_date DATE, venue TEXT, our_score TEXT, opponent_score TEXT, result TEXT, tournament_name TEXT, result_note TEXT, in_records BOOLEAN, match_time TEXT)
LANGUAGE sql STABLE AS $$
    SELECT m.id, m.tournament_id, m.opponent::text, m.match_date, m.venue::text, m.our_score::text, m.opponent_score::text, m.result::text, t.name::text, m.result_note::text, m.in_records, m.match_time::text
    FROM matches m LEFT JOIN tournaments t ON m.tournament_id = t.id WHERE m.id = p_id
$$;

CREATE OR REPLACE FUNCTION fn_match_batting(p_match_id INT)
RETURNS TABLE(id INT, player_id INT, player_name TEXT, runs INT, balls_faced INT, fours INT, sixes INT, is_out BOOLEAN, dismissal_type TEXT, innings_no INT)
LANGUAGE sql STABLE AS $$
    SELECT bs.id, bs.player_id, p.name::text, bs.runs, bs.balls_faced, bs.fours, bs.sixes, bs.is_out, bs.dismissal_type::text, bs.innings_no
    FROM batting_stats bs JOIN players p ON bs.player_id = p.id WHERE bs.match_id = p_match_id ORDER BY bs.innings_no, bs.runs DESC
$$;

CREATE OR REPLACE FUNCTION fn_match_bowling(p_match_id INT)
RETURNS TABLE(id INT, player_id INT, player_name TEXT, overs DOUBLE PRECISION, maidens INT, runs_conceded INT, wickets INT, innings_no INT)
LANGUAGE sql STABLE AS $$
    SELECT bw.id, bw.player_id, p.name::text, bw.overs::double precision, bw.maidens, bw.runs_conceded, bw.wickets, bw.innings_no
    FROM bowling_stats bw JOIN players p ON bw.player_id = p.id WHERE bw.match_id = p_match_id ORDER BY bw.innings_no, bw.wickets DESC
$$;

CREATE OR REPLACE PROCEDURE sp_match_create(
    p_tournament_id INT, p_opponent TEXT, p_match_date DATE, p_venue TEXT, p_our_score TEXT, p_opponent_score TEXT,
    p_result TEXT, p_result_note TEXT, p_in_records BOOLEAN, INOUT p_id INT DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO matches (tournament_id, opponent, match_date, venue, our_score, opponent_score, result, result_note, in_records)
    VALUES (p_tournament_id, p_opponent, COALESCE(p_match_date, CURRENT_DATE), p_venue, p_our_score, p_opponent_score, p_result, p_result_note, COALESCE(p_in_records, TRUE))
    RETURNING id INTO p_id;
END $$;

-- Saves every editable field of a match. The API fills the fields a request left out with the
-- saved values first, so a caller that sends only the tournament does not wipe the rest.
DROP PROCEDURE IF EXISTS sp_match_update(INT, INT, TEXT, DATE, TEXT, TEXT, TEXT, TEXT, INT);
CREATE OR REPLACE PROCEDURE sp_match_update(
    p_id INT, p_tournament_id INT, p_opponent TEXT, p_match_date DATE, p_venue TEXT, p_our_score TEXT, p_opponent_score TEXT, p_result TEXT,
    p_result_note TEXT, p_match_time TEXT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE matches SET tournament_id = p_tournament_id, opponent = p_opponent, match_date = p_match_date, venue = p_venue,
        our_score = p_our_score, opponent_score = p_opponent_score, result = p_result,
        result_note = p_result_note, match_time = p_match_time,
        -- linking a tournament is not a correction of what the scorecard says
        edited_at = CASE WHEN (match_date, COALESCE(venue, ''), result, COALESCE(result_note, ''), COALESCE(our_score, ''), COALESCE(opponent_score, ''))
            IS DISTINCT FROM (p_match_date, COALESCE(p_venue, ''), p_result, COALESCE(p_result_note, ''), COALESCE(p_our_score, ''), COALESCE(p_opponent_score, ''))
            THEN NOW() ELSE edited_at END
    WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

-- A fixture: a match still to be played (result 'Upcoming'), with an optional start time "HH:MM".
CREATE OR REPLACE PROCEDURE sp_fixture_create(
    p_tournament_id INT, p_opponent TEXT, p_match_date DATE, p_venue TEXT, p_match_time TEXT, INOUT p_id INT DEFAULT NULL)
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO matches (tournament_id, opponent, match_date, venue, match_time, result, in_records)
    VALUES (p_tournament_id, p_opponent, p_match_date, p_venue, p_match_time, 'Upcoming', TRUE)
    RETURNING id INTO p_id;
END $$;

-- The scorecard of a fixture arrived: fill in the result. The date and ground printed on the
-- scorecard win; where it prints none the fixture's own stay. Only a match that is still
-- 'Upcoming' is filled, so a played match can never be overwritten this way.
CREATE OR REPLACE PROCEDURE sp_fixture_fill(
    p_id INT, p_match_date DATE, p_venue TEXT, p_our_score TEXT, p_opponent_score TEXT, p_result TEXT, p_result_note TEXT,
    INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE matches SET match_date = COALESCE(p_match_date, match_date), venue = COALESCE(p_venue, venue),
        our_score = p_our_score, opponent_score = p_opponent_score, result = p_result, result_note = p_result_note
    WHERE id = p_id AND result = 'Upcoming';
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

CREATE OR REPLACE PROCEDURE sp_match_delete(p_id INT)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM matches WHERE id = p_id;
END $$;

CREATE OR REPLACE PROCEDURE sp_match_set_in_records(p_id INT, p_in_records BOOLEAN, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE matches SET in_records = p_in_records WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

-- Wipe a match's batting / bowling rows before they are re-entered.
CREATE OR REPLACE PROCEDURE sp_match_stats_clear(p_match_id INT)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM batting_stats WHERE match_id = p_match_id;
    DELETE FROM bowling_stats WHERE match_id = p_match_id;
END $$;

CREATE OR REPLACE PROCEDURE sp_batting_insert(p_match_id INT, p_player_id INT, p_innings_no INT, p_runs INT, p_balls_faced INT, p_fours INT, p_sixes INT, p_is_out BOOLEAN, p_dismissal_type TEXT)
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO batting_stats (match_id, player_id, innings_no, runs, balls_faced, fours, sixes, is_out, dismissal_type)
    VALUES (p_match_id, p_player_id, COALESCE(p_innings_no, 1), p_runs, p_balls_faced, p_fours, p_sixes, p_is_out, p_dismissal_type);
END $$;

CREATE OR REPLACE PROCEDURE sp_bowling_insert(p_match_id INT, p_player_id INT, p_innings_no INT, p_overs DOUBLE PRECISION, p_maidens INT, p_runs_conceded INT, p_wickets INT)
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO bowling_stats (match_id, player_id, innings_no, overs, maidens, runs_conceded, wickets)
    VALUES (p_match_id, p_player_id, COALESCE(p_innings_no, 1), p_overs, p_maidens, p_runs_conceded, p_wickets);
END $$;

-- ===================================================================== scorecards
CREATE OR REPLACE FUNCTION fn_scorecards(p_match_id INT)
RETURNS TABLE(id INT, match_id INT, pdf_url TEXT, is_reviewed BOOLEAN, uploaded_at TIMESTAMP) LANGUAGE sql STABLE AS $$
    SELECT id, match_id, pdf_url::text, is_reviewed, uploaded_at::timestamp FROM scorecards WHERE match_id = p_match_id ORDER BY uploaded_at DESC
$$;

CREATE OR REPLACE FUNCTION fn_scorecard_hash_count(p_hash TEXT)
RETURNS INT LANGUAGE sql STABLE AS $$
    SELECT COUNT(*)::int FROM scorecards WHERE content_hash = p_hash
$$;

CREATE OR REPLACE PROCEDURE sp_scorecard_insert(p_match_id INT, p_pdf_url TEXT, p_raw_text TEXT, p_is_reviewed BOOLEAN, p_content_hash TEXT)
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO scorecards (match_id, pdf_url, raw_text, is_reviewed, content_hash) VALUES (p_match_id, p_pdf_url, p_raw_text, p_is_reviewed, p_content_hash);
END $$;

-- Scorecards saved by the PDF import (one match each), with the text read from the PDF.
DROP FUNCTION IF EXISTS fn_scorecards_imported();
CREATE OR REPLACE FUNCTION fn_scorecards_imported()
RETURNS TABLE(match_id INT, opponent TEXT, match_date DATE, raw_text TEXT) LANGUAGE sql STABLE AS $$
    SELECT sc.match_id, m.opponent::text, m.match_date, sc.raw_text
    FROM scorecards sc JOIN matches m ON m.id = sc.match_id
    WHERE sc.content_hash IS NOT NULL AND sc.raw_text IS NOT NULL
    ORDER BY sc.match_id
$$;

-- Fill in what a re-read of the scorecard found. It never undoes a choice: the ground and the
-- result line are set only while empty, and a result changes only from No Result to a tie or draw.
CREATE OR REPLACE PROCEDURE sp_match_reread(p_id INT, p_match_date DATE, p_venue TEXT, p_result TEXT, p_result_note TEXT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE matches SET
        match_date = COALESCE(p_match_date, match_date),
        venue = COALESCE(NULLIF(venue, ''), p_venue),
        result = CASE WHEN result = 'No Result' AND p_result IN ('Tied', 'Draw') THEN p_result ELSE result END,
        result_note = COALESCE(NULLIF(result_note, ''), p_result_note)
    WHERE id = p_id AND (
        (p_match_date IS NOT NULL AND match_date IS DISTINCT FROM p_match_date)
        OR (p_venue IS NOT NULL AND NULLIF(venue, '') IS NULL)
        OR (result = 'No Result' AND p_result IN ('Tied', 'Draw'))
        OR (p_result_note IS NOT NULL AND NULLIF(result_note, '') IS NULL));
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

CREATE OR REPLACE FUNCTION fn_match_edited(p_id INT)
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM matches WHERE id = p_id AND edited_at IS NOT NULL)
$$;

-- Called when an admin saves a match's stats by hand.
CREATE OR REPLACE PROCEDURE sp_scorecard_mark_reviewed(p_match_id INT)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE matches SET edited_at = NOW() WHERE id = p_match_id;
    UPDATE scorecards SET is_reviewed = true WHERE match_id = p_match_id;
END $$;

-- ===================================================================== stats
CREATE OR REPLACE FUNCTION fn_leaderboard_runs()
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, runs INT, innings INT) LANGUAGE sql STABLE AS $$
    SELECT p.id, p.name::text, p.photo_url::text, SUM(bs.runs)::int, COUNT(*)::int
    FROM batting_stats bs JOIN players p ON bs.player_id = p.id
    WHERE bs.match_id IN (SELECT id FROM matches WHERE in_records AND result <> 'Upcoming')
    GROUP BY p.id, p.name, p.photo_url ORDER BY SUM(bs.runs) DESC LIMIT 10
$$;

CREATE OR REPLACE FUNCTION fn_leaderboard_wickets()
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, wickets INT, innings INT) LANGUAGE sql STABLE AS $$
    SELECT p.id, p.name::text, p.photo_url::text, SUM(bw.wickets)::int, COUNT(*)::int
    FROM bowling_stats bw JOIN players p ON bw.player_id = p.id
    WHERE bw.match_id IN (SELECT id FROM matches WHERE in_records AND result <> 'Upcoming')
    GROUP BY p.id, p.name, p.photo_url ORDER BY SUM(bw.wickets) DESC LIMIT 10
$$;

CREATE OR REPLACE FUNCTION fn_leaderboard_strike_rate()
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, runs INT, balls INT, strike_rate DOUBLE PRECISION) LANGUAGE sql STABLE AS $$
    SELECT p.id, p.name::text, p.photo_url::text, SUM(bs.runs)::int, SUM(bs.balls_faced)::int,
           ROUND((SUM(bs.runs)::numeric / NULLIF(SUM(bs.balls_faced), 0)) * 100, 2)::double precision
    FROM batting_stats bs JOIN players p ON bs.player_id = p.id
    WHERE bs.match_id IN (SELECT id FROM matches WHERE in_records AND result <> 'Upcoming')
    GROUP BY p.id, p.name, p.photo_url HAVING SUM(bs.balls_faced) > 0
    ORDER BY 6 DESC NULLS LAST LIMIT 10
$$;

CREATE OR REPLACE FUNCTION fn_leaderboard_economy()
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, runs_conceded INT, overs DOUBLE PRECISION, economy DOUBLE PRECISION) LANGUAGE sql STABLE AS $$
    SELECT p.id, p.name::text, p.photo_url::text, SUM(bw.runs_conceded)::int, fn_balls_overs(SUM(fn_overs_balls(bw.overs))),
           ROUND((SUM(bw.runs_conceded)::numeric * 6 / NULLIF(SUM(fn_overs_balls(bw.overs)), 0)), 2)::double precision
    FROM bowling_stats bw JOIN players p ON bw.player_id = p.id
    WHERE bw.match_id IN (SELECT id FROM matches WHERE in_records AND result <> 'Upcoming')
    GROUP BY p.id, p.name, p.photo_url HAVING SUM(fn_overs_balls(bw.overs)) > 0
    ORDER BY 6 ASC NULLS LAST LIMIT 10
$$;

CREATE OR REPLACE FUNCTION fn_team_record()
RETURNS TABLE(result TEXT, count INT) LANGUAGE sql STABLE AS $$
    SELECT result::text, COUNT(*)::int FROM matches WHERE result != 'Upcoming' AND in_records GROUP BY result
$$;

-- Milestone watch on the home page: each player's career runs / wickets / sixes now, and what
-- they were before the latest two counted matches (newest by date, then id), so the server can
-- tell which milestones are close and which were just crossed.
CREATE OR REPLACE FUNCTION fn_milestone_totals()
RETURNS TABLE(id INT, name TEXT, runs INT, wickets INT, sixes INT, prev_runs INT, prev_wickets INT, prev_sixes INT)
LANGUAGE sql STABLE AS $$
    WITH counted AS (
        SELECT m.id, ROW_NUMBER() OVER (ORDER BY m.match_date DESC, m.id DESC) <= 2 AS latest
        FROM matches m WHERE m.in_records AND m.result IS DISTINCT FROM 'Upcoming'
          AND (EXISTS (SELECT 1 FROM batting_stats s WHERE s.match_id = m.id) OR EXISTS (SELECT 1 FROM bowling_stats s WHERE s.match_id = m.id))),
    bat AS (SELECT bs.player_id, SUM(bs.runs)::int AS runs, SUM(bs.sixes)::int AS sixes,
                   COALESCE(SUM(bs.runs) FILTER (WHERE NOT c.latest), 0)::int AS prev_runs,
                   COALESCE(SUM(bs.sixes) FILTER (WHERE NOT c.latest), 0)::int AS prev_sixes
            FROM batting_stats bs JOIN counted c ON c.id = bs.match_id GROUP BY bs.player_id),
    bowl AS (SELECT bw.player_id, SUM(bw.wickets)::int AS wickets,
                    COALESCE(SUM(bw.wickets) FILTER (WHERE NOT c.latest), 0)::int AS prev_wickets
             FROM bowling_stats bw JOIN counted c ON c.id = bw.match_id GROUP BY bw.player_id)
    SELECT p.id, p.name::text, COALESCE(bat.runs, 0), COALESCE(bowl.wickets, 0), COALESCE(bat.sixes, 0),
           COALESCE(bat.prev_runs, 0), COALESCE(bowl.prev_wickets, 0), COALESCE(bat.prev_sixes, 0)
    FROM players p
    LEFT JOIN bat ON bat.player_id = p.id
    LEFT JOIN bowl ON bowl.player_id = p.id
    WHERE bat.player_id IS NOT NULL OR bowl.player_id IS NOT NULL
    ORDER BY p.name
$$;

-- ---- leaderboard filter, single-innings boards, club records, player of the match
-- The matches a stat may count: in the records and played. p_tournament / p_year narrow it down
-- (0 or NULL = no filter), which is how the leaderboard's "All time / tournament / year" works.
CREATE OR REPLACE FUNCTION fn_counted_matches(p_tournament INT, p_year INT)
RETURNS TABLE(id INT, match_date DATE, opponent TEXT) LANGUAGE sql STABLE AS $$
    SELECT m.id, m.match_date, m.opponent::text FROM matches m
    WHERE m.in_records AND m.result IS DISTINCT FROM 'Upcoming'
      AND (COALESCE(p_tournament, 0) = 0 OR m.tournament_id = p_tournament)
      AND (COALESCE(p_year, 0) = 0 OR EXTRACT(YEAR FROM m.match_date)::int = p_year)
$$;

-- What the filter can offer: only tournaments and years that have a counted match.
CREATE OR REPLACE FUNCTION fn_leaderboard_filters()
RETURNS TABLE(kind TEXT, id INT, label TEXT) LANGUAGE sql STABLE AS $$
    SELECT f.kind, f.id, f.label FROM (
        SELECT 'tournament'::text AS kind, t.id, t.name::text AS label FROM tournaments t
        WHERE EXISTS (SELECT 1 FROM matches m WHERE m.tournament_id = t.id AND m.in_records AND m.result IS DISTINCT FROM 'Upcoming')
        UNION ALL
        SELECT DISTINCT 'year'::text, EXTRACT(YEAR FROM m.match_date)::int, EXTRACT(YEAR FROM m.match_date)::int::text
        FROM matches m WHERE m.in_records AND m.result IS DISTINCT FROM 'Upcoming'
    ) f ORDER BY f.kind, f.id DESC
$$;

-- One row per batter / bowler with the totals every leaderboard table is cut from (the server
-- sorts them and applies the minimums, see leaderboard.go). Bowling is totalled in balls.
CREATE OR REPLACE FUNCTION fn_leaderboard_batting(p_tournament INT, p_year INT)
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, innings INT, outs INT, runs INT, balls INT, fours INT, sixes INT)
LANGUAGE sql STABLE AS $$
    SELECT p.id, p.name::text, p.photo_url::text, COUNT(*)::int, (COUNT(*) FILTER (WHERE bs.is_out))::int,
           COALESCE(SUM(bs.runs), 0)::int, COALESCE(SUM(bs.balls_faced), 0)::int, COALESCE(SUM(bs.fours), 0)::int, COALESCE(SUM(bs.sixes), 0)::int
    FROM batting_stats bs JOIN players p ON p.id = bs.player_id
    WHERE bs.match_id IN (SELECT c.id FROM fn_counted_matches(p_tournament, p_year) c)
    GROUP BY p.id, p.name, p.photo_url
$$;

CREATE OR REPLACE FUNCTION fn_leaderboard_bowling(p_tournament INT, p_year INT)
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, innings INT, balls INT, runs_conceded INT, wickets INT, maidens INT)
LANGUAGE sql STABLE AS $$
    SELECT p.id, p.name::text, p.photo_url::text, COUNT(*)::int, COALESCE(SUM(fn_overs_balls(bw.overs)), 0)::int,
           COALESCE(SUM(bw.runs_conceded), 0)::int, COALESCE(SUM(bw.wickets), 0)::int, COALESCE(SUM(bw.maidens), 0)::int
    FROM bowling_stats bw JOIN players p ON p.id = bw.player_id
    WHERE bw.match_id IN (SELECT c.id FROM fn_counted_matches(p_tournament, p_year) c)
    GROUP BY p.id, p.name, p.photo_url
$$;

-- Each player's best single innings with the bat (a not-out beats the same score out, then
-- fewer balls), best first.
CREATE OR REPLACE FUNCTION fn_leaderboard_highest(p_tournament INT, p_year INT)
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, runs INT, balls INT, not_out BOOLEAN, match_id INT, opponent TEXT, match_date DATE)
LANGUAGE sql STABLE AS $$
    SELECT x.id, x.name, x.photo_url, x.runs, x.balls, x.not_out, x.match_id, x.opponent, x.match_date FROM (
        SELECT DISTINCT ON (p.id) p.id, p.name::text AS name, p.photo_url::text AS photo_url, bs.runs, bs.balls_faced AS balls,
               NOT COALESCE(bs.is_out, true) AS not_out, c.id AS match_id, c.opponent, c.match_date
        FROM batting_stats bs JOIN fn_counted_matches(p_tournament, p_year) c ON c.id = bs.match_id JOIN players p ON p.id = bs.player_id
        WHERE bs.runs > 0
        ORDER BY p.id, bs.runs DESC, COALESCE(bs.is_out, true) ASC, bs.balls_faced ASC, c.match_date DESC, c.id DESC
    ) x ORDER BY x.runs DESC, x.not_out DESC, x.balls ASC, x.name
$$;

-- Each player's best single-innings bowling figures (most wickets, then fewest runs), best first.
CREATE OR REPLACE FUNCTION fn_leaderboard_best_bowling(p_tournament INT, p_year INT)
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, wickets INT, runs_conceded INT, overs DOUBLE PRECISION, match_id INT, opponent TEXT, match_date DATE)
LANGUAGE sql STABLE AS $$
    SELECT x.id, x.name, x.photo_url, x.wickets, x.runs_conceded, x.overs, x.match_id, x.opponent, x.match_date FROM (
        SELECT DISTINCT ON (p.id) p.id, p.name::text AS name, p.photo_url::text AS photo_url, bw.wickets, bw.runs_conceded,
               bw.overs::double precision AS overs, c.id AS match_id, c.opponent, c.match_date
        FROM bowling_stats bw JOIN fn_counted_matches(p_tournament, p_year) c ON c.id = bw.match_id JOIN players p ON p.id = bw.player_id
        WHERE bw.wickets > 0
        ORDER BY p.id, bw.wickets DESC, bw.runs_conceded ASC, fn_overs_balls(bw.overs) ASC, c.match_date DESC, c.id DESC
    ) x ORDER BY x.wickets DESC, x.runs_conceded ASC, fn_overs_balls(x.overs) ASC, x.name
$$;

-- THE points formula, for one innings. Player of the match, the home page star and the MVP
-- table all go through this one function, so they can never disagree.
--   batting: 1 a run, +1 a four, +2 a six; bonus +10 for 30, +20 for 50, +40 for 100 (highest one only)
--   bowling: 20 a wicket, +5 a maiden; bonus +10 for 3 wickets, +25 for 5 (highest one only)
-- A batting row passes 0 for the bowling numbers and the other way round.
CREATE OR REPLACE FUNCTION fn_mvp_points(p_runs INT, p_fours INT, p_sixes INT, p_wickets INT, p_maidens INT)
RETURNS INT LANGUAGE sql IMMUTABLE AS $$
    SELECT (COALESCE(p_runs, 0) + COALESCE(p_fours, 0) + 2 * COALESCE(p_sixes, 0)
            + CASE WHEN COALESCE(p_runs, 0) >= 100 THEN 40 WHEN COALESCE(p_runs, 0) >= 50 THEN 20 WHEN COALESCE(p_runs, 0) >= 30 THEN 10 ELSE 0 END
            + 20 * COALESCE(p_wickets, 0) + 5 * COALESCE(p_maidens, 0)
            + CASE WHEN COALESCE(p_wickets, 0) >= 5 THEN 25 WHEN COALESCE(p_wickets, 0) >= 3 THEN 10 ELSE 0 END)::int
$$;

-- Everybody who batted or bowled in one match with their figures and points, best first.
-- (A two-innings match adds both innings; the bonuses are worked out per innings.)
CREATE OR REPLACE FUNCTION fn_match_points(p_match_id INT)
RETURNS TABLE(player_id INT, name TEXT, photo_url TEXT, batted BOOLEAN, runs INT, balls INT, fours INT, sixes INT, not_out BOOLEAN,
              bowled BOOLEAN, bowl_balls INT, maidens INT, runs_conceded INT, wickets INT, bat_points INT, bowl_points INT)
LANGUAGE sql STABLE AS $$
    WITH bat AS (SELECT bs.player_id, SUM(bs.runs)::int AS runs, SUM(bs.balls_faced)::int AS balls, SUM(bs.fours)::int AS fours, SUM(bs.sixes)::int AS sixes,
                        BOOL_AND(NOT COALESCE(bs.is_out, true)) AS not_out, SUM(fn_mvp_points(bs.runs, bs.fours, bs.sixes, 0, 0))::int AS pts
                 FROM batting_stats bs WHERE bs.match_id = p_match_id GROUP BY bs.player_id),
    bowl AS (SELECT bw.player_id, SUM(fn_overs_balls(bw.overs))::int AS balls, SUM(bw.maidens)::int AS maidens, SUM(bw.runs_conceded)::int AS runs_conceded,
                    SUM(bw.wickets)::int AS wickets, SUM(fn_mvp_points(0, 0, 0, bw.wickets, bw.maidens))::int AS pts
             FROM bowling_stats bw WHERE bw.match_id = p_match_id GROUP BY bw.player_id)
    SELECT p.id, p.name::text, p.photo_url::text,
           bat.player_id IS NOT NULL, COALESCE(bat.runs, 0), COALESCE(bat.balls, 0), COALESCE(bat.fours, 0), COALESCE(bat.sixes, 0), COALESCE(bat.not_out, false),
           bowl.player_id IS NOT NULL, COALESCE(bowl.balls, 0), COALESCE(bowl.maidens, 0), COALESCE(bowl.runs_conceded, 0), COALESCE(bowl.wickets, 0),
           COALESCE(bat.pts, 0), COALESCE(bowl.pts, 0)
    FROM players p LEFT JOIN bat ON bat.player_id = p.id LEFT JOIN bowl ON bowl.player_id = p.id
    WHERE bat.player_id IS NOT NULL OR bowl.player_id IS NOT NULL
    ORDER BY COALESCE(bat.pts, 0) + COALESCE(bowl.pts, 0) DESC, COALESCE(bowl.wickets, 0) DESC, COALESCE(bat.runs, 0) DESC, p.name
$$;

-- MVP table: the same points added up over the counted matches (with the leaderboard filter).
CREATE OR REPLACE FUNCTION fn_mvp(p_tournament INT, p_year INT)
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, points INT, bat_points INT, bowl_points INT, matches INT)
LANGUAGE sql STABLE AS $$
    WITH counted AS (SELECT c.id FROM fn_counted_matches(p_tournament, p_year) c),
    pts AS (
        SELECT bs.player_id, bs.match_id, fn_mvp_points(bs.runs, bs.fours, bs.sixes, 0, 0) AS bat, 0 AS bowl
        FROM batting_stats bs WHERE bs.match_id IN (SELECT id FROM counted)
        UNION ALL
        SELECT bw.player_id, bw.match_id, 0, fn_mvp_points(0, 0, 0, bw.wickets, bw.maidens)
        FROM bowling_stats bw WHERE bw.match_id IN (SELECT id FROM counted))
    SELECT p.id, p.name::text, p.photo_url::text, SUM(pts.bat + pts.bowl)::int, SUM(pts.bat)::int, SUM(pts.bowl)::int, COUNT(DISTINCT pts.match_id)::int
    FROM pts JOIN players p ON p.id = pts.player_id
    GROUP BY p.id, p.name, p.photo_url
    HAVING SUM(pts.bat + pts.bowl) > 0
    ORDER BY 4 DESC, 7 ASC, p.name
$$;

-- The newest counted match that has a scorecard: the home page's "Star of the last match".
CREATE OR REPLACE FUNCTION fn_last_scored_match()
RETURNS TABLE(id INT, opponent TEXT, match_date DATE, result TEXT) LANGUAGE sql STABLE AS $$
    SELECT m.id, m.opponent::text, m.match_date, m.result::text FROM matches m
    WHERE m.in_records AND m.result IS DISTINCT FROM 'Upcoming'
      AND (EXISTS (SELECT 1 FROM batting_stats bs WHERE bs.match_id = m.id) OR EXISTS (SELECT 1 FROM bowling_stats bw WHERE bw.match_id = m.id))
    ORDER BY m.match_date DESC, m.id DESC LIMIT 1
$$;

-- Club records set by one player in one innings: at most one row per kind (none when nobody
-- qualifies). n1..n3 and rate mean, per kind:
--   highest_score     n1 runs, n2 balls, flag = not out
--   best_bowling      n1 wickets, n2 runs conceded, n3 balls bowled
--   most_sixes        n1 sixes, n2 runs, n3 balls, flag = not out
--   best_strike_rate  rate, n1 runs, n2 balls (at least p_min_faced), flag = not out
--   best_economy      rate, n1 runs conceded, n2 wickets, n3 balls bowled (at least p_min_bowled)
CREATE OR REPLACE FUNCTION fn_records_innings(p_min_faced INT, p_min_bowled INT)
RETURNS TABLE(kind TEXT, player_id INT, name TEXT, photo_url TEXT, match_id INT, opponent TEXT, match_date DATE,
              n1 INT, n2 INT, n3 INT, rate DOUBLE PRECISION, flag BOOLEAN)
LANGUAGE sql STABLE AS $$
    WITH bat AS (SELECT p.id AS player_id, p.name::text AS name, p.photo_url::text AS photo_url, c.id AS match_id, c.opponent, c.match_date,
                        bs.runs, bs.balls_faced AS balls, bs.sixes, NOT COALESCE(bs.is_out, true) AS not_out
                 FROM batting_stats bs JOIN fn_counted_matches(0, 0) c ON c.id = bs.match_id JOIN players p ON p.id = bs.player_id),
    bowl AS (SELECT p.id AS player_id, p.name::text AS name, p.photo_url::text AS photo_url, c.id AS match_id, c.opponent, c.match_date,
                    bw.wickets, bw.runs_conceded, fn_overs_balls(bw.overs) AS balls
             FROM bowling_stats bw JOIN fn_counted_matches(0, 0) c ON c.id = bw.match_id JOIN players p ON p.id = bw.player_id)
    (SELECT 'highest_score'::text, b.player_id, b.name, b.photo_url, b.match_id, b.opponent, b.match_date, b.runs, b.balls, 0, 0::double precision, b.not_out
     FROM bat b WHERE b.runs > 0 ORDER BY b.runs DESC, b.not_out DESC, b.balls ASC, b.match_date ASC, b.match_id ASC LIMIT 1)
    UNION ALL
    (SELECT 'best_bowling', w.player_id, w.name, w.photo_url, w.match_id, w.opponent, w.match_date, w.wickets, w.runs_conceded, w.balls, 0, false
     FROM bowl w WHERE w.wickets > 0 ORDER BY w.wickets DESC, w.runs_conceded ASC, w.balls ASC, w.match_date ASC, w.match_id ASC LIMIT 1)
    UNION ALL
    (SELECT 'most_sixes', b.player_id, b.name, b.photo_url, b.match_id, b.opponent, b.match_date, b.sixes, b.runs, b.balls, 0, b.not_out
     FROM bat b WHERE b.sixes > 0 ORDER BY b.sixes DESC, b.balls ASC, b.match_date ASC, b.match_id ASC LIMIT 1)
    UNION ALL
    (SELECT 'best_strike_rate', b.player_id, b.name, b.photo_url, b.match_id, b.opponent, b.match_date, b.runs, b.balls, 0,
            ROUND(b.runs::numeric * 100 / b.balls, 2)::double precision, b.not_out
     FROM bat b WHERE b.balls >= GREATEST(p_min_faced, 1) AND b.runs > 0 ORDER BY b.runs::numeric / b.balls DESC, b.runs DESC, b.match_date ASC, b.match_id ASC LIMIT 1)
    UNION ALL
    (SELECT 'best_economy', w.player_id, w.name, w.photo_url, w.match_id, w.opponent, w.match_date, w.runs_conceded, w.wickets, w.balls,
            ROUND(w.runs_conceded::numeric * 6 / w.balls, 2)::double precision, false
     FROM bowl w WHERE w.balls >= GREATEST(p_min_bowled, 1) ORDER BY w.runs_conceded::numeric / w.balls ASC, w.wickets DESC, w.balls DESC, w.match_date ASC, w.match_id ASC LIMIT 1)
$$;

-- The counted matches with their score lines: the server reads the team records (highest
-- total, biggest wins) out of our_score and result_note (records.go).
CREATE OR REPLACE FUNCTION fn_records_matches()
RETURNS TABLE(id INT, opponent TEXT, match_date DATE, our_score TEXT, result TEXT, result_note TEXT) LANGUAGE sql STABLE AS $$
    SELECT m.id, m.opponent::text, m.match_date, m.our_score::text, m.result::text, m.result_note::text
    FROM matches m WHERE m.in_records AND m.result IS DISTINCT FROM 'Upcoming'
    ORDER BY m.match_date, m.id
$$;

-- ===================================================================== scorer (removed)
-- The ball-by-ball scorer is no longer part of the website. Its routines go; its table and the
-- matches scored with it stay (see schema.sql).
DROP FUNCTION IF EXISTS fn_scorer_live();
DROP FUNCTION IF EXISTS fn_scorer_history(BOOLEAN);
DROP FUNCTION IF EXISTS fn_scorer_match(INT);
DROP PROCEDURE IF EXISTS sp_scorer_create(TEXT, TEXT, JSONB, INT);
DROP PROCEDURE IF EXISTS sp_scorer_save(INT, TEXT, TEXT, JSONB, INT);
DROP PROCEDURE IF EXISTS sp_scorer_archive(INT, BOOLEAN, INT);
DROP PROCEDURE IF EXISTS sp_scorer_delete(INT);
DROP PROCEDURE IF EXISTS sp_scorer_finish(INT, INT, JSONB);

-- ===================================================================== translations
-- All texts of one language as a JSON object: {"k_home": "...", ...}. The scorer app's keys start
-- with k_sc_; each app gets only its own.
DROP FUNCTION IF EXISTS fn_translations(TEXT);
CREATE OR REPLACE FUNCTION fn_translations(p_lang TEXT, p_scorer BOOLEAN)
RETURNS JSONB LANGUAGE sql STABLE AS $$
    SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM translations
    WHERE lang = p_lang AND (key LIKE 'k\_sc\_%') = p_scorer
$$;

-- Adds missing rows from [{"key","lang","value"}, ...]; existing rows keep their (edited) wording.
-- Keys no longer in translations.txt are removed, so the table only holds texts still in use.
CREATE OR REPLACE PROCEDURE sp_translations_seed(p_rows TEXT)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM translations t
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(p_rows::jsonb) AS r(key TEXT, lang TEXT, value TEXT) WHERE r.key = t.key);
    INSERT INTO translations (key, lang, value)
    SELECT r.key, r.lang, r.value FROM jsonb_to_recordset(p_rows::jsonb) AS r(key TEXT, lang TEXT, value TEXT)
    ON CONFLICT (key, lang) DO UPDATE SET value = EXCLUDED.value
    WHERE translations.value IS DISTINCT FROM EXCLUDED.value; -- the file is the only source: a reworded text must replace the old one
END $$;

-- ===================================================================== club desk
-- Club details: name, tagline, founded year and About live in team_info (as before); the ground
-- address, map link and contact number are rows of club_settings. Always exactly one row.
CREATE OR REPLACE FUNCTION fn_club()
RETURNS TABLE(name TEXT, tagline TEXT, founded_year INT, about TEXT, ground_address TEXT, maps_url TEXT, whatsapp TEXT)
LANGUAGE sql STABLE AS $$
    SELECT ti.name::text, ti.tagline::text, ti.founded_year, ti.about::text,
           (SELECT value FROM club_settings WHERE key = 'ground_address'),
           (SELECT value FROM club_settings WHERE key = 'maps_url'),
           (SELECT value FROM club_settings WHERE key = 'whatsapp')
    FROM (SELECT 1) one
    LEFT JOIN LATERAL (SELECT * FROM team_info ORDER BY id LIMIT 1) ti ON TRUE
$$;

-- Saves all club details at once. The team logo is kept; a NULL setting removes its row.
CREATE OR REPLACE PROCEDURE sp_club_save(p_name TEXT, p_tagline TEXT, p_founded_year INT, p_about TEXT,
                                         p_ground TEXT, p_maps TEXT, p_whatsapp TEXT)
LANGUAGE plpgsql AS $$
DECLARE v_id INT;
BEGIN
    SELECT id INTO v_id FROM team_info ORDER BY id LIMIT 1;
    IF v_id IS NULL THEN
        INSERT INTO team_info (name, tagline, founded_year, about) VALUES (p_name, p_tagline, p_founded_year, p_about);
    ELSE
        UPDATE team_info SET name = p_name, tagline = p_tagline, founded_year = p_founded_year, about = p_about WHERE id = v_id;
    END IF;
    DELETE FROM club_settings WHERE key IN ('ground_address', 'maps_url', 'whatsapp');
    INSERT INTO club_settings (key, value)
    SELECT s.key, s.value FROM (VALUES ('ground_address', p_ground), ('maps_url', p_maps), ('whatsapp', p_whatsapp)) AS s(key, value)
    WHERE s.value IS NOT NULL;
END $$;

-- p_active: only notices still to be shown. One day of slack because the server clock is UTC
-- and the club is not; the website hides a notice by the visitor's own date.
CREATE OR REPLACE FUNCTION fn_club_notices(p_active BOOLEAN)
RETURNS TABLE(id INT, body TEXT, ends_on DATE) LANGUAGE sql STABLE AS $$
    SELECT id, body, ends_on FROM club_notices
    WHERE NOT p_active OR ends_on >= CURRENT_DATE - 1
    ORDER BY id DESC LIMIT 20
$$;

-- Notices that ended over a month ago are cleared out here, so the table stays tiny.
-- p_id comes back 0 when there are already 10 notices.
CREATE OR REPLACE PROCEDURE sp_club_notice_create(p_body TEXT, p_ends_on DATE, INOUT p_id INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM club_notices WHERE ends_on < CURRENT_DATE - 30;
    IF (SELECT COUNT(*) FROM club_notices) >= 10 THEN
        p_id := 0;
        RETURN;
    END IF;
    INSERT INTO club_notices (body, ends_on) VALUES (p_body, p_ends_on) RETURNING id INTO p_id;
END $$;

CREATE OR REPLACE PROCEDURE sp_club_notice_delete(p_id INT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM club_notices WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

CREATE OR REPLACE FUNCTION fn_club_sponsors()
RETURNS TABLE(id INT, name TEXT, link_url TEXT, logo_url TEXT) LANGUAGE sql STABLE AS $$
    SELECT id, name, link_url, logo_url FROM club_sponsors ORDER BY id LIMIT 8
$$;

-- Removes one uploaded file ("/uploads/<name>") and its resized copies ("w200-<name>").
CREATE OR REPLACE PROCEDURE sp_club_file_delete(p_url TEXT)
LANGUAGE plpgsql AS $$
DECLARE v_name TEXT;
BEGIN
    IF p_url IS NULL OR p_url NOT LIKE '/uploads/%' THEN
        RETURN;
    END IF;
    v_name := substr(p_url, 10);
    IF v_name !~ '^[0-9]+\.[a-z0-9]{1,5}$' THEN
        RETURN;
    END IF;
    DELETE FROM files WHERE name = v_name OR (right(name, length(v_name) + 1) = '-' || v_name AND name ~ '^w[0-9]+-');
END $$;

-- p_id comes back 0 when there are already 8 sponsors.
CREATE OR REPLACE PROCEDURE sp_club_sponsor_create(p_name TEXT, p_link TEXT, p_logo TEXT, INOUT p_id INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    LOCK TABLE club_sponsors IN SHARE ROW EXCLUSIVE MODE;
    IF (SELECT COUNT(*) FROM club_sponsors) >= 8 THEN
        p_id := 0;
        RETURN;
    END IF;
    INSERT INTO club_sponsors (name, link_url, logo_url) VALUES (p_name, p_link, p_logo) RETURNING id INTO p_id;
END $$;

-- p_logo NULL keeps the logo; p_drop_logo removes it. A replaced or removed logo file is deleted.
CREATE OR REPLACE PROCEDURE sp_club_sponsor_update(p_id INT, p_name TEXT, p_link TEXT, p_logo TEXT, p_drop_logo BOOLEAN,
                                                   INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
DECLARE v_old TEXT;
BEGIN
    SELECT logo_url INTO v_old FROM club_sponsors WHERE id = p_id;
    IF NOT FOUND THEN
        p_affected := 0;
        RETURN;
    END IF;
    UPDATE club_sponsors SET name = p_name, link_url = p_link,
           logo_url = CASE WHEN p_logo IS NOT NULL THEN p_logo WHEN p_drop_logo THEN NULL ELSE logo_url END
    WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
    IF v_old IS NOT NULL AND (p_logo IS NOT NULL OR p_drop_logo) THEN
        CALL sp_club_file_delete(v_old);
    END IF;
END $$;

CREATE OR REPLACE PROCEDURE sp_club_sponsor_delete(p_id INT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
DECLARE v_old TEXT;
BEGIN
    DELETE FROM club_sponsors WHERE id = p_id RETURNING logo_url INTO v_old;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
    CALL sp_club_file_delete(v_old);
END $$;

-- ===== Who is coming? (availability.go) =====
-- What the availability rules need to know about a match. No row: there is no such match.
CREATE OR REPLACE FUNCTION fn_av_match(p_match_id INT)
RETURNS TABLE(result TEXT, match_date DATE) LANGUAGE sql STABLE AS $$
    SELECT m.result::text, m.match_date FROM matches m WHERE m.id = p_match_id
$$;

-- The whole squad with each player's answer for one match ('' = no answer yet).
-- Those who answered come first, in the order they answered.
CREATE OR REPLACE FUNCTION fn_av_list(p_match_id INT)
RETURNS TABLE(player_id INT, name TEXT, photo_url TEXT, status TEXT) LANGUAGE sql STABLE AS $$
    SELECT p.id, p.name::text, p.photo_url::text, COALESCE(a.status, '')
    FROM players p LEFT JOIN match_availability a ON a.player_id = p.id AND a.match_id = p_match_id
    ORDER BY a.updated_at NULLS LAST, p.name, p.id
$$;

-- Counts for every fixture still to be played, and the size of the squad.
CREATE OR REPLACE FUNCTION fn_av_summary()
RETURNS TABLE(match_id INT, n_in INT, n_maybe INT, n_out INT, squad INT) LANGUAGE sql STABLE AS $$
    SELECT m.id,
           (COUNT(*) FILTER (WHERE a.status = 'in'))::int,
           (COUNT(*) FILTER (WHERE a.status = 'maybe'))::int,
           (COUNT(*) FILTER (WHERE a.status = 'out'))::int,
           (SELECT COUNT(*) FROM players)::int
    FROM matches m LEFT JOIN match_availability a ON a.match_id = m.id
    WHERE m.result = 'Upcoming'
    GROUP BY m.id ORDER BY m.id
$$;

-- Saves one answer. Nothing is saved (p_affected = 0) unless the match is still 'Upcoming', the
-- player is on the squad and the status is one of the three words. Tapping the same answer again
-- keeps the player's place in the list. Answers of matches played since are cleared out here.
CREATE OR REPLACE PROCEDURE sp_av_set(p_match_id INT, p_player_id INT, p_status TEXT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM match_availability a USING matches m
    WHERE m.id = a.match_id AND m.result IS DISTINCT FROM 'Upcoming';

    INSERT INTO match_availability AS cur (match_id, player_id, status, updated_at)
    SELECT m.id, p.id, p_status, NOW() FROM matches m, players p
    WHERE m.id = p_match_id AND m.result = 'Upcoming' AND p.id = p_player_id AND p_status IN ('in', 'maybe', 'out')
    ON CONFLICT (match_id, player_id) DO UPDATE
        SET updated_at = CASE WHEN cur.status = EXCLUDED.status THEN cur.updated_at ELSE EXCLUDED.updated_at END,
            status = EXCLUDED.status;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

-- Takes one answer away again (the admin's "clear").
CREATE OR REPLACE PROCEDURE sp_av_clear(p_match_id INT, p_player_id INT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM match_availability WHERE match_id = p_match_id AND player_id = p_player_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

-- ===================================================================== power cards, awards
-- Career numbers for the player ratings (ratings.go holds the formula): one row per player,
-- everybody when p_id is 0 or NULL. Counted matches only; bowling is totalled in balls.
-- scores20 = innings of 20 runs or more. highest / best_* = best single innings (a not-out
-- beats the same score out; most wickets, then fewest runs).
CREATE OR REPLACE FUNCTION fn_rating_inputs(p_id INT)
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, role TEXT, matches INT,
              bat_innings INT, outs INT, runs INT, balls INT, fours INT, sixes INT, scores20 INT,
              bowl_innings INT, bowl_balls INT, runs_conceded INT, wickets INT, maidens INT,
              highest INT, highest_not_out BOOLEAN, best_wickets INT, best_conceded INT, best_balls INT)
LANGUAGE sql STABLE AS $$
    WITH counted AS (SELECT c.id FROM fn_counted_matches(0, 0) c),
    bat AS (SELECT bs.player_id, COUNT(*)::int AS innings, (COUNT(*) FILTER (WHERE bs.is_out))::int AS outs,
                   COALESCE(SUM(bs.runs), 0)::int AS runs, COALESCE(SUM(bs.balls_faced), 0)::int AS balls,
                   COALESCE(SUM(bs.fours), 0)::int AS fours, COALESCE(SUM(bs.sixes), 0)::int AS sixes,
                   (COUNT(*) FILTER (WHERE bs.runs >= 20))::int AS scores20
            FROM batting_stats bs WHERE bs.match_id IN (SELECT c.id FROM counted c) GROUP BY bs.player_id),
    top AS (SELECT DISTINCT ON (bs.player_id) bs.player_id, COALESCE(bs.runs, 0) AS runs, NOT COALESCE(bs.is_out, true) AS not_out
            FROM batting_stats bs WHERE bs.match_id IN (SELECT c.id FROM counted c)
            ORDER BY bs.player_id, COALESCE(bs.runs, 0) DESC, COALESCE(bs.is_out, true) ASC),
    bowl AS (SELECT bw.player_id, COUNT(*)::int AS innings, COALESCE(SUM(fn_overs_balls(bw.overs)), 0)::int AS balls,
                    COALESCE(SUM(bw.runs_conceded), 0)::int AS runs_conceded, COALESCE(SUM(bw.wickets), 0)::int AS wickets,
                    COALESCE(SUM(bw.maidens), 0)::int AS maidens
             FROM bowling_stats bw WHERE bw.match_id IN (SELECT c.id FROM counted c) GROUP BY bw.player_id),
    spell AS (SELECT DISTINCT ON (bw.player_id) bw.player_id, COALESCE(bw.wickets, 0) AS wickets, COALESCE(bw.runs_conceded, 0) AS runs_conceded,
                     fn_overs_balls(bw.overs) AS balls
              FROM bowling_stats bw WHERE bw.match_id IN (SELECT c.id FROM counted c)
              ORDER BY bw.player_id, COALESCE(bw.wickets, 0) DESC, COALESCE(bw.runs_conceded, 0) ASC, fn_overs_balls(bw.overs) ASC),
    played AS (SELECT u.player_id, COUNT(DISTINCT u.match_id)::int AS matches
               FROM (SELECT bs.player_id, bs.match_id FROM batting_stats bs UNION ALL SELECT bw.player_id, bw.match_id FROM bowling_stats bw) u
               WHERE u.match_id IN (SELECT c.id FROM counted c) GROUP BY u.player_id)
    SELECT p.id, p.name::text, p.photo_url::text, p.role::text, COALESCE(played.matches, 0),
           COALESCE(bat.innings, 0), COALESCE(bat.outs, 0), COALESCE(bat.runs, 0), COALESCE(bat.balls, 0),
           COALESCE(bat.fours, 0), COALESCE(bat.sixes, 0), COALESCE(bat.scores20, 0),
           COALESCE(bowl.innings, 0), COALESCE(bowl.balls, 0), COALESCE(bowl.runs_conceded, 0), COALESCE(bowl.wickets, 0), COALESCE(bowl.maidens, 0),
           COALESCE(top.runs, 0)::int, COALESCE(top.not_out, false),
           COALESCE(spell.wickets, 0)::int, COALESCE(spell.runs_conceded, 0)::int, COALESCE(spell.balls, 0)::int
    FROM players p
    LEFT JOIN bat ON bat.player_id = p.id
    LEFT JOIN top ON top.player_id = p.id
    LEFT JOIN bowl ON bowl.player_id = p.id
    LEFT JOIN spell ON spell.player_id = p.id
    LEFT JOIN played ON played.player_id = p.id
    WHERE COALESCE(p_id, 0) = 0 OR p.id = p_id
    ORDER BY p.name, p.id
$$;

-- Season awards: how many times each player was Player of the Match in the counted matches of
-- a year (0 or NULL = all time). The winner of a match is the first row of fn_match_points,
-- the same automatic rule the match page uses; a match where nobody scored a point has none.
CREATE OR REPLACE FUNCTION fn_potm_counts(p_year INT)
RETURNS TABLE(id INT, name TEXT, photo_url TEXT, awards INT) LANGUAGE sql STABLE AS $$
    SELECT s.player_id, s.name, s.photo_url, COUNT(*)::int
    FROM fn_counted_matches(0, p_year) c
    CROSS JOIN LATERAL (SELECT mp.player_id, mp.name, mp.photo_url, mp.bat_points + mp.bowl_points AS pts
                        FROM fn_match_points(c.id) mp LIMIT 1) s
    WHERE s.pts > 0
    GROUP BY s.player_id, s.name, s.photo_url
    ORDER BY 4 DESC, s.name
$$;

-- ===== Live score link (internal/server/live.go) =====
-- The bcrypt hash of the live scoring code; NULL when live scoring is off.
CREATE OR REPLACE FUNCTION fn_live_code_hash()
RETURNS TEXT LANGUAGE sql STABLE AS $$
    SELECT (SELECT s.code_hash FROM live_settings s WHERE s.id = 1)
$$;

-- p_hash NULL switches live scoring off and ends every match that is live.
CREATE OR REPLACE PROCEDURE sp_live_code_set(p_hash TEXT)
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO live_settings (id, code_hash, updated_at) VALUES (1, p_hash, NOW())
    ON CONFLICT (id) DO UPDATE SET code_hash = EXCLUDED.code_hash, updated_at = NOW();
    -- A new code (or none) also ends every match and throws its token away: whoever started a
    -- match with the old code cannot push to it again.
    UPDATE live_feeds SET rev = rev + CASE WHEN ended THEN 0 ELSE 1 END,
        ended_at = COALESCE(ended_at, NOW()), ended = TRUE, token_hash = ''
    WHERE NOT open_link; -- open links never needed the code
END $$;

CREATE OR REPLACE FUNCTION fn_live_feed(p_id INT)
RETURNS TABLE(id INT, token_hash TEXT, title TEXT, team_a TEXT, team_b TEXT, snapshot TEXT, ended BOOLEAN, rev INT,
              created_at TIMESTAMPTZ, pushed_at TIMESTAMPTZ, ended_at TIMESTAMPTZ) LANGUAGE sql STABLE AS $$
    SELECT f.id, f.token_hash, f.title, f.team_a, f.team_b, f.snapshot::text, f.ended, f.rev, f.created_at, f.pushed_at, f.ended_at
    FROM live_feeds f WHERE f.id = p_id
$$;

-- p_live_after given: only the matches live now (not ended, pushed since then).
-- NULL: every stored match, newest first (admin).
CREATE OR REPLACE FUNCTION fn_live_feeds(p_live_after TIMESTAMPTZ)
RETURNS TABLE(id INT, token_hash TEXT, title TEXT, team_a TEXT, team_b TEXT, snapshot TEXT, ended BOOLEAN, rev INT,
              created_at TIMESTAMPTZ, pushed_at TIMESTAMPTZ, ended_at TIMESTAMPTZ) LANGUAGE sql STABLE AS $$
    SELECT f.id, ''::text, f.title, f.team_a, f.team_b, f.snapshot::text, f.ended, f.rev, f.created_at, f.pushed_at, f.ended_at
    FROM live_feeds f
    WHERE p_live_after IS NULL OR (NOT f.ended AND NOT f.open_link AND f.pushed_at >= p_live_after)
    ORDER BY f.open_link, f.pushed_at DESC, f.id DESC LIMIT 50
$$;

-- Starts a live match. Matches older than p_delete_before are cleared out here (no background
-- job). p_id comes back 0 when p_max matches are already live.
CREATE OR REPLACE PROCEDURE sp_live_create(p_token_hash TEXT, p_title TEXT, p_team_a TEXT, p_team_b TEXT, p_max INT,
                                           p_live_after TIMESTAMPTZ, p_delete_before TIMESTAMPTZ, INOUT p_id INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    LOCK TABLE live_feeds IN SHARE ROW EXCLUSIVE MODE;
    DELETE FROM live_feeds WHERE pushed_at < p_delete_before;
    IF (SELECT COUNT(*) FROM live_feeds WHERE NOT ended AND NOT open_link AND pushed_at >= p_live_after) >= p_max THEN
        p_id := 0;
        RETURN;
    END IF;
    INSERT INTO live_feeds (token_hash, title, team_a, team_b) VALUES (p_token_hash, p_title, p_team_a, p_team_b)
    RETURNING id INTO p_id;
END $$;

-- The same for anyone, without the club's code: an open link, with a cap (p_max) of its own.
CREATE OR REPLACE PROCEDURE sp_live_create_open(p_token_hash TEXT, p_title TEXT, p_team_a TEXT, p_team_b TEXT, p_max INT,
                                                p_live_after TIMESTAMPTZ, p_delete_before TIMESTAMPTZ, INOUT p_id INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    LOCK TABLE live_feeds IN SHARE ROW EXCLUSIVE MODE;
    DELETE FROM live_feeds WHERE pushed_at < p_delete_before;
    IF (SELECT COUNT(*) FROM live_feeds WHERE NOT ended AND open_link AND pushed_at >= p_live_after) >= p_max THEN
        p_id := 0;
        RETURN;
    END IF;
    INSERT INTO live_feeds (token_hash, title, team_a, team_b, open_link) VALUES (p_token_hash, p_title, p_team_a, p_team_b, TRUE)
    RETURNING id INTO p_id;
END $$;

-- Stores a new snapshot. p_result: 1 stored; 0 no such match or wrong token; 2 too late (no push
-- since p_live_after, or live scoring is switched off); 3 it had ended and p_max others are live.
-- A push to a match that ended a short while ago opens it again (the scorer undid the last ball).
CREATE OR REPLACE PROCEDURE sp_live_push(p_id INT, p_token_hash TEXT, p_snapshot TEXT, p_title TEXT, p_team_a TEXT, p_team_b TEXT,
                                         p_max INT, p_live_after TIMESTAMPTZ, INOUT p_result INT DEFAULT 0)
LANGUAGE plpgsql AS $$
DECLARE v_ended BOOLEAN; v_pushed TIMESTAMPTZ; v_open BOOLEAN;
BEGIN
    SELECT f.ended, f.pushed_at, f.open_link INTO v_ended, v_pushed, v_open FROM live_feeds f
    WHERE f.id = p_id AND f.token_hash = p_token_hash FOR UPDATE;
    IF NOT FOUND THEN
        p_result := 0;
        RETURN;
    END IF;
    IF v_pushed < p_live_after OR (NOT v_open AND (SELECT s.code_hash FROM live_settings s WHERE s.id = 1) IS NULL) THEN
        p_result := 2;
        RETURN;
    END IF;
    -- an open link that ended may come back while fewer than 40 of its kind are live (maxOpenLive in live.go)
    IF v_ended AND (SELECT COUNT(*) FROM live_feeds f WHERE NOT f.ended AND f.open_link = v_open AND f.pushed_at >= p_live_after)
                   >= (CASE WHEN v_open THEN 40 ELSE p_max END) THEN
        p_result := 3;
        RETURN;
    END IF;
    UPDATE live_feeds SET snapshot = p_snapshot::jsonb, title = p_title, team_a = p_team_a, team_b = p_team_b,
           ended = FALSE, ended_at = NULL, pushed_at = NOW(), rev = rev + 1
    WHERE id = p_id;
    p_result := 1;
END $$;

-- Marks a live match finished. Asking twice is fine. p_affected 0: no such match or wrong token.
CREATE OR REPLACE PROCEDURE sp_live_end(p_id INT, p_token_hash TEXT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE live_feeds SET rev = rev + CASE WHEN ended THEN 0 ELSE 1 END, ended_at = COALESCE(ended_at, NOW()), ended = TRUE
    WHERE id = p_id AND token_hash = p_token_hash;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

CREATE OR REPLACE PROCEDURE sp_live_delete(p_id INT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM live_feeds WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

-- ===================================================================== tournament points table
-- (internal/server/tournament_table.go; the arithmetic is in pointstable.go)

-- The tournament with its points rules. No settings row yet = the usual 2 / 1 / 1 / 0.
CREATE OR REPLACE FUNCTION fn_tt_tournament(p_id INT)
RETURNS TABLE(id INT, name TEXT, year INT, start_date DATE, end_date DATE,
              pts_win INT, pts_tie INT, pts_nr INT, pts_loss INT, overs_limit INT, qualify_n INT)
LANGUAGE sql STABLE AS $$
    SELECT t.id, t.name::text, t.year, t.start_date, t.end_date,
           COALESCE(s.pts_win, 2), COALESCE(s.pts_tie, 1), COALESCE(s.pts_nr, 1), COALESCE(s.pts_loss, 0),
           s.overs_limit, s.qualify_n
    FROM tournaments t LEFT JOIN tournament_table_settings s ON s.tournament_id = t.id
    WHERE t.id = p_id
$$;

-- Tournaments that have a table (at least one other team was added), newest first.
CREATE OR REPLACE FUNCTION fn_tt_tables()
RETURNS TABLE(id INT, name TEXT, year INT, start_date DATE, end_date DATE, teams INT) LANGUAGE sql STABLE AS $$
    SELECT t.id, t.name::text, t.year, t.start_date, t.end_date,
           (SELECT COUNT(*)::int FROM tournament_teams tt WHERE tt.tournament_id = t.id) + 1
    FROM tournaments t
    WHERE EXISTS (SELECT 1 FROM tournament_teams tt WHERE tt.tournament_id = t.id)
    ORDER BY COALESCE(t.start_date, CASE WHEN t.year BETWEEN 1 AND 9999 THEN make_date(t.year, 1, 1) END) DESC NULLS LAST, t.id DESC
$$;

CREATE OR REPLACE FUNCTION fn_tt_teams(p_tournament INT)
RETURNS TABLE(id INT, name TEXT) LANGUAGE sql STABLE AS $$
    SELECT tt.id, tt.name FROM tournament_teams tt WHERE tt.tournament_id = p_tournament ORDER BY tt.id
$$;

CREATE OR REPLACE FUNCTION fn_tt_aliases(p_tournament INT)
RETURNS TABLE(id INT, team_id INT, alias TEXT) LANGUAGE sql STABLE AS $$
    SELECT a.id, a.team_id, a.alias
    FROM tournament_team_aliases a JOIN tournament_teams tt ON tt.id = a.team_id
    WHERE tt.tournament_id = p_tournament ORDER BY a.id
$$;

CREATE OR REPLACE FUNCTION fn_tt_results(p_tournament INT)
RETURNS TABLE(id INT, team_a INT, team_b INT, match_date DATE, score_a TEXT, score_b TEXT, result TEXT) LANGUAGE sql STABLE AS $$
    SELECT r.id, r.team_a, r.team_b, r.match_date, r.score_a, r.score_b, r.result
    FROM tournament_results r WHERE r.tournament_id = p_tournament ORDER BY r.match_date, r.id
$$;

-- The club's own matches of the tournament: played ones for the table, fixtures for the list.
CREATE OR REPLACE FUNCTION fn_tt_matches(p_tournament INT)
RETURNS TABLE(id INT, opponent TEXT, match_date DATE, venue TEXT, our_score TEXT, opponent_score TEXT,
              result TEXT, in_records BOOLEAN, match_time TEXT) LANGUAGE sql STABLE AS $$
    SELECT m.id, m.opponent::text, m.match_date, m.venue::text, m.our_score::text, m.opponent_score::text,
           COALESCE(m.result, 'Upcoming')::text, COALESCE(m.in_records, TRUE), m.match_time::text
    FROM matches m WHERE m.tournament_id = p_tournament ORDER BY m.match_date, m.id
$$;

-- p_affected 0: no such tournament.
CREATE OR REPLACE PROCEDURE sp_tt_settings_save(p_tournament INT, p_win INT, p_tie INT, p_nr INT, p_loss INT,
    p_overs INT, p_qualify INT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM tournaments WHERE id = p_tournament) THEN
        p_affected := 0;
        RETURN;
    END IF;
    INSERT INTO tournament_table_settings (tournament_id, pts_win, pts_tie, pts_nr, pts_loss, overs_limit, qualify_n)
    VALUES (p_tournament, p_win, p_tie, p_nr, p_loss, p_overs, p_qualify)
    ON CONFLICT (tournament_id) DO UPDATE SET pts_win = EXCLUDED.pts_win, pts_tie = EXCLUDED.pts_tie, pts_nr = EXCLUDED.pts_nr,
        pts_loss = EXCLUDED.pts_loss, overs_limit = EXCLUDED.overs_limit, qualify_n = EXCLUDED.qualify_n;
    p_affected := 1;
END $$;

-- Is this name, in any letter case, already a team or another spelling of one in the tournament?
-- p_skip_team leaves one team's own name out (for renaming it).
CREATE OR REPLACE FUNCTION fn_tt_name_taken(p_tournament INT, p_name TEXT, p_skip_team INT)
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM tournament_teams tt
                   WHERE tt.tournament_id = p_tournament AND tt.id IS DISTINCT FROM p_skip_team AND lower(tt.name) = lower(p_name))
        OR EXISTS (SELECT 1 FROM tournament_team_aliases a JOIN tournament_teams tt ON tt.id = a.team_id
                   WHERE tt.tournament_id = p_tournament AND a.team_id IS DISTINCT FROM p_skip_team AND lower(a.alias) = lower(p_name))
$$;

-- p_id 0: no such tournament; -1: the name is taken; -2: the tournament is full (p_max teams).
CREATE OR REPLACE PROCEDURE sp_tt_team_create(p_tournament INT, p_name TEXT, p_max INT, INOUT p_id INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM tournaments WHERE id = p_tournament) THEN
        p_id := 0;
    ELSIF fn_tt_name_taken(p_tournament, p_name, NULL) THEN
        p_id := -1;
    ELSIF (SELECT COUNT(*) FROM tournament_teams WHERE tournament_id = p_tournament) >= p_max THEN
        p_id := -2;
    ELSE
        INSERT INTO tournament_teams (tournament_id, name) VALUES (p_tournament, p_name) RETURNING id INTO p_id;
    END IF;
END $$;

-- p_result 1: renamed; 0: no such team; -1: the name is taken.
CREATE OR REPLACE PROCEDURE sp_tt_team_rename(p_id INT, p_name TEXT, INOUT p_result INT DEFAULT 0)
LANGUAGE plpgsql AS $$
DECLARE v_tournament INT;
BEGIN
    SELECT tournament_id INTO v_tournament FROM tournament_teams WHERE id = p_id;
    IF v_tournament IS NULL THEN
        p_result := 0;
    ELSIF fn_tt_name_taken(v_tournament, p_name, p_id) THEN
        p_result := -1;
    ELSE
        UPDATE tournament_teams SET name = p_name WHERE id = p_id;
        p_result := 1;
    END IF;
END $$;

-- p_result 1: deleted (its other spellings go with it); 0: no such team; -1: it has results.
CREATE OR REPLACE PROCEDURE sp_tt_team_delete(p_id INT, INOUT p_result INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM tournament_teams WHERE id = p_id) THEN
        p_result := 0;
    ELSIF EXISTS (SELECT 1 FROM tournament_results WHERE team_a = p_id OR team_b = p_id) THEN
        p_result := -1;
    ELSE
        DELETE FROM tournament_teams WHERE id = p_id;
        p_result := 1;
    END IF;
END $$;

-- p_id 0: no such team; -1: the spelling is taken.
CREATE OR REPLACE PROCEDURE sp_tt_alias_create(p_team INT, p_alias TEXT, INOUT p_id INT DEFAULT 0)
LANGUAGE plpgsql AS $$
DECLARE v_tournament INT;
BEGIN
    SELECT tournament_id INTO v_tournament FROM tournament_teams WHERE id = p_team;
    IF v_tournament IS NULL THEN
        p_id := 0;
    ELSIF fn_tt_name_taken(v_tournament, p_alias, NULL) THEN
        p_id := -1;
    ELSE
        INSERT INTO tournament_team_aliases (team_id, alias) VALUES (p_team, p_alias) RETURNING id INTO p_id;
    END IF;
END $$;

CREATE OR REPLACE PROCEDURE sp_tt_alias_delete(p_id INT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM tournament_team_aliases WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;

-- p_id 0: a team is not of this tournament (or there is no such tournament); -2: full (p_max results).
CREATE OR REPLACE PROCEDURE sp_tt_result_create(p_tournament INT, p_team_a INT, p_team_b INT, p_match_date DATE,
    p_score_a TEXT, p_score_b TEXT, p_result TEXT, p_max INT, INOUT p_id INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    IF p_team_a = p_team_b
       OR (SELECT COUNT(*) FROM tournament_teams WHERE tournament_id = p_tournament AND id IN (p_team_a, p_team_b)) <> 2 THEN
        p_id := 0;
    ELSIF (SELECT COUNT(*) FROM tournament_results WHERE tournament_id = p_tournament) >= p_max THEN
        p_id := -2;
    ELSE
        INSERT INTO tournament_results (tournament_id, team_a, team_b, match_date, score_a, score_b, result)
        VALUES (p_tournament, p_team_a, p_team_b, p_match_date, p_score_a, p_score_b, p_result) RETURNING id INTO p_id;
    END IF;
END $$;

-- p_result 1: saved; 0: no such result; -1: a team is not of its tournament.
CREATE OR REPLACE PROCEDURE sp_tt_result_update(p_id INT, p_team_a INT, p_team_b INT, p_match_date DATE,
    p_score_a TEXT, p_score_b TEXT, p_result_code TEXT, INOUT p_result INT DEFAULT 0)
LANGUAGE plpgsql AS $$
DECLARE v_tournament INT;
BEGIN
    SELECT tournament_id INTO v_tournament FROM tournament_results WHERE id = p_id;
    IF v_tournament IS NULL THEN
        p_result := 0;
    ELSIF p_team_a = p_team_b
       OR (SELECT COUNT(*) FROM tournament_teams WHERE tournament_id = v_tournament AND id IN (p_team_a, p_team_b)) <> 2 THEN
        p_result := -1;
    ELSE
        UPDATE tournament_results SET team_a = p_team_a, team_b = p_team_b, match_date = p_match_date,
               score_a = p_score_a, score_b = p_score_b, result = p_result_code
        WHERE id = p_id;
        p_result := 1;
    END IF;
END $$;

CREATE OR REPLACE PROCEDURE sp_tt_result_delete(p_id INT, INOUT p_affected INT DEFAULT 0)
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM tournament_results WHERE id = p_id;
    GET DIAGNOSTICS p_affected = ROW_COUNT;
END $$;
