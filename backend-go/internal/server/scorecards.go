package server

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"challenger-cc-backend/internal/pdfparser"
)

// POST /api/scorecards/:matchId/upload (admin only, multipart "scorecard" PDF)
// Extracts text, suggests batting/bowling rows, and tries to match player names.
// Nothing is saved to batting_stats/bowling_stats here — the admin reviews the
// suggestions in the UI and confirms via PUT /api/matches/:id/stats.
func (s *Server) UploadScorecard(c *gin.Context) {
	matchID := c.Param("matchId")

	file, _, err := c.Request.FormFile("scorecard")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "No PDF file uploaded"})
		return
	}
	defer file.Close()

	fileBytes, err := io.ReadAll(file)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read uploaded file"})
		return
	}

	pdfURL, err := s.storePDF(fileBytes)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to save uploaded file: " + err.Error()})
		return
	}

	result, err := pdfparser.Parse(fileBytes, int64(len(fileBytes)))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to parse scorecard PDF. You can enter stats manually instead."})
		return
	}

	if _, err := s.DB.Exec(`CALL sp_scorecard_insert($1, $2, $3, false, NULL)`, matchID, pdfURL, result.RawText); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to save scorecard record"})
		return
	}

	// Fuzzy-match suggested names to existing players (case-insensitive substring match).
	rows, err := s.DB.Query(`SELECT * FROM fn_player_names()`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to load players for matching"})
		return
	}
	defer rows.Close()

	type playerRef struct {
		ID   int
		Name string
	}
	var players []playerRef
	for rows.Next() {
		var p playerRef
		if err := rows.Scan(&p.ID, &p.Name); err == nil {
			players = append(players, p)
		}
	}

	matchPlayer := func(name string) *playerRef {
		lower := strings.ToLower(name)
		for _, p := range players {
			pl := strings.ToLower(p.Name)
			if pl == lower || strings.Contains(pl, lower) || strings.Contains(lower, pl) {
				return &p
			}
		}
		return nil
	}

	batting := make([]gin.H, 0, len(result.SuggestedBatting))
	for _, row := range result.SuggestedBatting {
		match := matchPlayer(row.Name)
		var playerID, matchedName interface{}
		if match != nil {
			playerID, matchedName = match.ID, match.Name
		}
		batting = append(batting, gin.H{
			"name": row.Name, "runs": row.Runs, "balls_faced": row.BallsFaced,
			"fours": row.Fours, "sixes": row.Sixes,
			"player_id": playerID, "matched_name": matchedName,
		})
	}

	bowling := make([]gin.H, 0, len(result.SuggestedBowling))
	for _, row := range result.SuggestedBowling {
		match := matchPlayer(row.Name)
		var playerID, matchedName interface{}
		if match != nil {
			playerID, matchedName = match.ID, match.Name
		}
		bowling = append(bowling, gin.H{
			"name": row.Name, "overs": row.Overs, "maidens": row.Maidens,
			"runs_conceded": row.RunsConceded, "wickets": row.Wickets,
			"player_id": playerID, "matched_name": matchedName,
		})
	}

	c.JSON(http.StatusOK, gin.H{
		"pdf_url":          pdfURL,
		"message":          "PDF parsed. Please review the suggested stats below and correct any unmatched players before saving.",
		"suggestedBatting": batting,
		"suggestedBowling": bowling,
	})
}

// POST /api/scorecards/upload (admin only)
// Reads both teams from the PDF ("X v/s Y"), creates the match, and saves
// stats only for names that exactly match the squad. The lines it could not
// place come back as "unmatched", for the admin to check in the match editor.
// With the form field fixture_id the scorecard fills that upcoming fixture
// instead of creating a new match. A fixture is only ever linked when the
// admin picked it: nothing here guesses which fixture a scorecard belongs to.
func (s *Server) ImportScorecard(c *gin.Context) {
	file, _, err := c.Request.FormFile("scorecard")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "No PDF file uploaded"})
		return
	}
	defer file.Close()

	fileBytes, err := io.ReadAll(file)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read uploaded file"})
		return
	}
	result, err := pdfparser.Parse(fileBytes, int64(len(fileBytes)))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Could not read this PDF."})
		return
	}
	sum := sha256.Sum256(fileBytes)
	contentHash := hex.EncodeToString(sum[:])
	var already int
	if err := s.DB.QueryRow(`SELECT fn_scorecard_hash_count($1)`, contentHash).Scan(&already); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to check for a duplicate scorecard"})
		return
	}
	if already > 0 {
		c.JSON(http.StatusConflict, gin.H{"error": "This scorecard PDF was already uploaded. It was not saved again."})
		return
	}

	prows, err := s.DB.Query(`SELECT * FROM fn_player_names()`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to load players"})
		return
	}
	defer prows.Close()

	type playerRef struct {
		ID   int
		Name string
	}
	var squad []playerRef
	var squadNames []string
	for prows.Next() {
		var p playerRef
		if err := prows.Scan(&p.ID, &p.Name); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read players"})
			return
		}
		squad = append(squad, p)
		squadNames = append(squadNames, p.Name)
	}
	if err := prows.Err(); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read players"})
		return
	}

	ours, opponent, ok := pdfparser.OurSide(result.Fixture, squadNames)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Could not read both teams from this PDF."})
		return
	}
	ourScore, oppScore := result.Fixture.ScoreB, result.Fixture.ScoreA
	if ours == result.Fixture.SideA {
		ourScore, oppScore = result.Fixture.ScoreA, result.Fixture.ScoreB
	}
	matchResult := resultFor(result, ours, opponent)

	idByName := map[string]int{}
	for _, p := range squad {
		idByName[strings.ToLower(strings.TrimSpace(p.Name))] = p.ID
	}
	batting, bowling := squadRows(result, squadNames, idByName)
	if len(batting) == 0 && len(bowling) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "None of the names on this scorecard are on the squad."})
		return
	}

	// The fixture the admin said this scorecard belongs to, if any.
	fixtureID := 0
	var fixture matchFields
	if raw := strings.TrimSpace(c.PostForm("fixture_id")); raw != "" && raw != "0" {
		id, err := strconv.Atoi(raw)
		if err != nil || id < 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "That fixture was not found."})
			return
		}
		fixture, err = s.savedMatch(id)
		if err == sql.ErrNoRows {
			c.JSON(http.StatusBadRequest, gin.H{"error": "That fixture was not found."})
			return
		}
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to load the fixture"})
			return
		}
		if fixture.Result != "Upcoming" {
			c.JSON(http.StatusConflict, gin.H{"error": "That fixture already has a result. Save this scorecard as a new match."})
			return
		}
		fixtureID = id
	}

	pdfURL, err := s.storePDF(fileBytes)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to save uploaded file: " + err.Error()})
		return
	}

	tx, err := s.DB.Begin()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to start transaction"})
		return
	}
	defer tx.Rollback()

	// The date and ground printed on the scorecard; without a date the match is dated today.
	matchDate := result.Meta.Date
	if matchDate == "" {
		matchDate = time.Now().Format("2006-01-02")
	}
	venue := result.Meta.Venue
	var matchID int
	if fixtureID > 0 {
		// Fill the fixture: the scorecard's date and ground when it prints them, else the fixture's.
		// The opponent, tournament and start time the admin entered for the fixture stay.
		var affected int
		err = tx.QueryRow(
			`CALL sp_fixture_fill($1, $2, $3, $4, $5, $6, $7, 0)`,
			fixtureID, nullify(result.Meta.Date), nullify(result.Meta.Venue), nullify(ourScore), nullify(oppScore), matchResult, nullify(result.Meta.ResultNote),
		).Scan(&affected)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to save the result of the fixture"})
			return
		}
		if affected == 0 {
			c.JSON(http.StatusConflict, gin.H{"error": "That fixture already has a result. Save this scorecard as a new match."})
			return
		}
		matchID, opponent = fixtureID, fixture.Opponent
		if result.Meta.Date == "" {
			matchDate = fixture.MatchDate
		}
		if venue == "" {
			venue = fixture.Venue
		}
	} else {
		err = tx.QueryRow(
			`CALL sp_match_create(NULL, $1, $2, $3, $4, $5, $6, $7, TRUE, NULL)`,
			opponent, matchDate, nullify(result.Meta.Venue), nullify(ourScore), nullify(oppScore), matchResult, nullify(result.Meta.ResultNote),
		).Scan(&matchID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create match from the PDF"})
			return
		}
	}
	if _, err := tx.Exec(`CALL sp_scorecard_insert($1, $2, $3, true, $4)`, matchID, pdfURL, result.RawText, contentHash); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to save scorecard record"})
		return
	}
	if err := insertStatRows(tx, matchID, batting, bowling); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to save match stats"})
		return
	}
	if err := tx.Commit(); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to commit scorecard"})
		return
	}

	saved := []gin.H{}
	for _, row := range batting {
		saved = append(saved, gin.H{"name": row.Name, "kind": "batting", "runs": row.Runs, "balls": row.Balls, "not_out": !row.IsOut, "innings": row.Innings})
	}
	for _, row := range bowling {
		saved = append(saved, gin.H{"name": row.Name, "kind": "bowling", "overs": row.Overs, "wickets": row.Wickets, "innings": row.Innings})
	}
	c.JSON(http.StatusOK, gin.H{
		"match_id":       matchID,
		"our_team":       ours,
		"opponent":       opponent,
		"result":         matchResult,
		"result_note":    result.Meta.ResultNote,
		"our_score":      ourScore,
		"opponent_score": oppScore,
		"match_date":     matchDate,
		"venue":          venue,
		"saved":          saved,
		"unmatched":      unmatchedRows(result, squadNames),
		"linked_fixture": fixtureID > 0,
		"tournament_id":  fixture.TournamentID,
	})
}

// resultFor turns what the scorecard says into the club's result for the match.
func resultFor(result *pdfparser.ParseResult, ours, opponent string) string {
	switch {
	case result.Fixture.Winner != "" && result.Fixture.Winner == ours:
		return "Won"
	case result.Fixture.Winner != "" && result.Fixture.Winner == opponent:
		return "Lost"
	case result.Meta.Tied:
		return "Tied"
	case result.Meta.Drawn:
		return "Draw"
	}
	return "No Result"
}

// One saved line of a player's batting or bowling in one innings.
type battingStat struct {
	PlayerID, Innings         int
	Name                      string
	Runs, Balls, Fours, Sixes int
	IsOut                     bool
	Dismissal                 string
}

type bowlingStat struct {
	PlayerID, Innings              int
	Name                           string
	Overs                          float64
	Maidens, RunsConceded, Wickets int
}

// squadRows keeps the scorecard rows whose name is exactly a squad name: one row per player per
// innings. If the same name comes up twice in one innings the two rows are added together.
func squadRows(result *pdfparser.ParseResult, squadNames []string, idByName map[string]int) ([]battingStat, []bowlingStat) {
	type key struct{ id, innings int }
	batAt := map[key]int{}
	var batting []battingStat
	for _, row := range result.SuggestedBatting {
		canonical, how, matched := pdfparser.SquadBatsman(row, squadNames)
		if !matched {
			continue
		}
		id := idByName[strings.ToLower(strings.TrimSpace(canonical))]
		if row.NotOut && strings.EqualFold(strings.TrimSpace(how), "not out") {
			how = "Not Out"
		}
		k := key{id, row.Innings}
		i, seen := batAt[k]
		if !seen {
			batAt[k] = len(batting)
			batting = append(batting, battingStat{
				PlayerID: id, Innings: row.Innings, Name: canonical, Runs: row.Runs, Balls: row.BallsFaced,
				Fours: row.Fours, Sixes: row.Sixes, IsOut: !row.NotOut, Dismissal: clip(how, 50),
			})
			continue
		}
		b := &batting[i]
		b.Runs += row.Runs
		b.Balls += row.BallsFaced
		b.Fours += row.Fours
		b.Sixes += row.Sixes
		if !row.NotOut && !b.IsOut {
			b.IsOut, b.Dismissal = true, clip(how, 50)
		}
	}
	bowlAt := map[key]int{}
	var bowling []bowlingStat
	for _, row := range result.SuggestedBowling {
		canonical, matched := pdfparser.SquadName(row.Name, squadNames)
		if !matched {
			continue
		}
		id := idByName[strings.ToLower(strings.TrimSpace(canonical))]
		k := key{id, row.Innings}
		i, seen := bowlAt[k]
		if !seen {
			bowlAt[k] = len(bowling)
			bowling = append(bowling, bowlingStat{
				PlayerID: id, Innings: row.Innings, Name: canonical, Overs: row.Overs,
				Maidens: row.Maidens, RunsConceded: row.RunsConceded, Wickets: row.Wickets,
			})
			continue
		}
		b := &bowling[i]
		b.Overs = addOvers(b.Overs, row.Overs) // 3.4 + 2.4 overs is 6.2, not 6.8
		b.Maidens += row.Maidens
		b.RunsConceded += row.RunsConceded
		b.Wickets += row.Wickets
	}
	return batting, bowling
}

// clip shortens text to what the column holds.
func clip(s string, max int) string {
	s = strings.TrimSpace(s)
	if r := []rune(s); len(r) > max {
		return strings.TrimSpace(string(r[:max]))
	}
	return s
}

func insertStatRows(tx *sql.Tx, matchID int, batting []battingStat, bowling []bowlingStat) error {
	for _, row := range batting {
		if _, err := tx.Exec(`CALL sp_batting_insert($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
			matchID, row.PlayerID, row.Innings, row.Runs, row.Balls, row.Fours, row.Sixes, row.IsOut, nullify(row.Dismissal)); err != nil {
			return err
		}
	}
	for _, row := range bowling {
		if _, err := tx.Exec(`CALL sp_bowling_insert($1, $2, $3, $4, $5, $6, $7)`,
			matchID, row.PlayerID, row.Innings, row.Overs, row.Maidens, row.RunsConceded, row.Wickets); err != nil {
			return err
		}
	}
	return nil
}

// POST /api/scorecards/reread (admin only)
// Reads the saved text of every imported scorecard again and repairs what older imports left out:
// the match date and ground, a tie or draw, who was not out, and the innings of a two-innings
// match. A match whose saved numbers no longer add up to the scorecard (someone changed them, or
// the squad changed) keeps its stats as they are and is reported back.
func (s *Server) RereadScorecards(c *gin.Context) {
	names, err := s.DB.Query(`SELECT * FROM fn_player_names()`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to load players"})
		return
	}
	var squadNames []string
	idByName := map[string]int{}
	for names.Next() {
		var id int
		var name string
		if err := names.Scan(&id, &name); err != nil {
			names.Close()
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read players"})
			return
		}
		squadNames = append(squadNames, name)
		idByName[strings.ToLower(strings.TrimSpace(name))] = id
	}
	names.Close()
	if err := names.Err(); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read players"})
		return
	}

	type card struct {
		matchID   int
		opponent  string
		matchDate sql.NullTime
		rawText   string
	}
	rows, err := s.DB.Query(`SELECT * FROM fn_scorecards_imported()`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to load the saved scorecards"})
		return
	}
	var cards []card
	for rows.Next() {
		var cd card
		if err := rows.Scan(&cd.matchID, &cd.opponent, &cd.matchDate, &cd.rawText); err != nil {
			rows.Close()
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read the saved scorecards"})
			return
		}
		cards = append(cards, cd)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read the saved scorecards"})
		return
	}

	updated := 0
	skipped := []gin.H{}
	for _, cd := range cards {
		changed, statsKept, date, err := s.rereadOne(cd.matchID, cd.rawText, squadNames, idByName)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to re-read the scorecards"})
			return
		}
		if changed {
			updated++
		}
		if statsKept {
			var when interface{} = nullableDate(cd.matchDate)
			if date != "" {
				when = date
			}
			skipped = append(skipped, gin.H{"match_id": cd.matchID, "opponent": cd.opponent, "match_date": when})
		}
	}
	c.JSON(http.StatusOK, gin.H{"checked": len(cards), "updated": updated, "skipped": skipped})
}

// rereadOne repairs one match from its scorecard text, all or nothing.
// statsKept is true when the saved stats did not add up to the scorecard and were left alone;
// date is the match date printed on the scorecard, "" when it has none.
func (s *Server) rereadOne(matchID int, rawText string, squadNames []string, idByName map[string]int) (changed, statsKept bool, date string, err error) {
	result := pdfparser.ParseText(rawText)
	date = result.Meta.Date
	batting, bowling := squadRows(result, squadNames, idByName)

	tx, err := s.DB.Begin()
	if err != nil {
		return false, false, date, err
	}
	defer tx.Rollback()

	// corrected by hand in the match editor: the admin's version stands
	var edited bool
	if err := tx.QueryRow(`SELECT fn_match_edited($1)`, matchID).Scan(&edited); err != nil {
		return false, false, date, err
	}
	if edited {
		return false, true, "", nil
	}

	oldBat, oldBowl, err := savedStatRows(tx, matchID)
	if err != nil {
		return false, false, date, err
	}
	switch {
	case sameRows(oldBat, batting) && sameBowlRows(oldBowl, bowling):
		// already as the scorecard says
	case sameTotals(oldBat, batting) && sameBowlTotals(oldBowl, bowling):
		if _, err := tx.Exec(`CALL sp_match_stats_clear($1)`, matchID); err != nil {
			return false, false, date, err
		}
		if err := insertStatRows(tx, matchID, batting, bowling); err != nil {
			return false, false, date, err
		}
		changed = true
	default:
		statsKept = true
	}

	parsedResult := ""
	if result.Fixture.Winner == "" {
		if result.Meta.Tied {
			parsedResult = "Tied"
		} else if result.Meta.Drawn {
			parsedResult = "Draw"
		}
	}
	var affected int
	if err := tx.QueryRow(`CALL sp_match_reread($1, $2, $3, $4, $5, 0)`,
		matchID, nullify(result.Meta.Date), nullify(result.Meta.Venue), nullify(parsedResult), nullify(result.Meta.ResultNote),
	).Scan(&affected); err != nil {
		return false, false, date, err
	}
	if affected > 0 {
		changed = true
	}
	if err := tx.Commit(); err != nil {
		return false, false, date, err
	}
	return changed, statsKept, date, nil
}

func savedStatRows(tx *sql.Tx, matchID int) ([]battingStat, []bowlingStat, error) {
	var batting []battingStat
	rows, err := tx.Query(`SELECT * FROM fn_match_batting($1)`, matchID)
	if err != nil {
		return nil, nil, err
	}
	for rows.Next() {
		var id int
		var b battingStat
		var how sql.NullString
		if err := rows.Scan(&id, &b.PlayerID, &b.Name, &b.Runs, &b.Balls, &b.Fours, &b.Sixes, &b.IsOut, &how, &b.Innings); err != nil {
			rows.Close()
			return nil, nil, err
		}
		b.Dismissal = how.String
		batting = append(batting, b)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}

	var bowling []bowlingStat
	rows, err = tx.Query(`SELECT * FROM fn_match_bowling($1)`, matchID)
	if err != nil {
		return nil, nil, err
	}
	for rows.Next() {
		var id int
		var b bowlingStat
		if err := rows.Scan(&id, &b.PlayerID, &b.Name, &b.Overs, &b.Maidens, &b.RunsConceded, &b.Wickets, &b.Innings); err != nil {
			rows.Close()
			return nil, nil, err
		}
		bowling = append(bowling, b)
	}
	rows.Close()
	return batting, bowling, rows.Err()
}

// sameRows: the saved batting rows are exactly the scorecard's, row for row.
func sameRows(a, b []battingStat) bool {
	if len(a) != len(b) {
		return false
	}
	type key struct{ id, innings int }
	seen := map[key]battingStat{}
	for _, r := range a {
		seen[key{r.PlayerID, r.Innings}] = r
	}
	for _, r := range b {
		o, ok := seen[key{r.PlayerID, r.Innings}]
		if !ok || o.Runs != r.Runs || o.Balls != r.Balls || o.Fours != r.Fours || o.Sixes != r.Sixes || o.IsOut != r.IsOut || o.Dismissal != r.Dismissal {
			return false
		}
	}
	return true
}

func sameBowlRows(a, b []bowlingStat) bool {
	if len(a) != len(b) {
		return false
	}
	type key struct{ id, innings int }
	seen := map[key]bowlingStat{}
	for _, r := range a {
		seen[key{r.PlayerID, r.Innings}] = r
	}
	for _, r := range b {
		o, ok := seen[key{r.PlayerID, r.Innings}]
		if !ok || oversToBalls(o.Overs) != oversToBalls(r.Overs) || o.Maidens != r.Maidens || o.RunsConceded != r.RunsConceded || o.Wickets != r.Wickets {
			return false
		}
	}
	return true
}

// sameTotals: each player's saved batting adds up to what the scorecard gives him. That is how
// rows saved by an older import look, and what tells them from rows somebody changed.
func sameTotals(a, b []battingStat) bool {
	sum := func(rows []battingStat) map[int][4]int {
		out := map[int][4]int{}
		for _, r := range rows {
			t := out[r.PlayerID]
			out[r.PlayerID] = [4]int{t[0] + r.Runs, t[1] + r.Balls, t[2] + r.Fours, t[3] + r.Sixes}
		}
		return out
	}
	x, y := sum(a), sum(b)
	if len(x) != len(y) {
		return false
	}
	for id, v := range x {
		if w, ok := y[id]; !ok || w != v {
			return false
		}
	}
	return true
}

func sameBowlTotals(a, b []bowlingStat) bool {
	sum := func(rows []bowlingStat) map[int][4]int {
		out := map[int][4]int{}
		for _, r := range rows {
			t := out[r.PlayerID]
			out[r.PlayerID] = [4]int{t[0] + oversToBalls(r.Overs), t[1] + r.Maidens, t[2] + r.RunsConceded, t[3] + r.Wickets}
		}
		return out
	}
	x, y := sum(a), sum(b)
	if len(x) != len(y) {
		return false
	}
	for id, v := range x {
		if w, ok := y[id]; !ok || w != v {
			return false
		}
	}
	return true
}

// GET /api/scorecards/:matchId
func (s *Server) GetScorecards(c *gin.Context) {
	rows, err := s.DB.Query(`SELECT * FROM fn_scorecards($1)`, c.Param("matchId"))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch scorecards"})
		return
	}
	defer rows.Close()

	result := []gin.H{}
	for rows.Next() {
		var id, matchID int
		var pdfURL string
		var isReviewed bool
		var uploadedAt time.Time
		if err := rows.Scan(&id, &matchID, &pdfURL, &isReviewed, &uploadedAt); err != nil {
			continue
		}
		result = append(result, gin.H{
			"id": id, "match_id": matchID, "pdf_url": pdfURL,
			"is_reviewed": isReviewed, "uploaded_at": uploadedAt,
		})
	}
	c.JSON(http.StatusOK, result)
}
