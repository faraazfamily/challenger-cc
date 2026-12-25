package server

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// GET /api/matches
func (s *Server) GetMatches(c *gin.Context) {
	rows, err := s.DB.Query(`SELECT * FROM fn_matches()`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch matches"})
		return
	}
	defer rows.Close()

	matches := []gin.H{}
	for rows.Next() {
		var id int
		var tournamentID sql.NullInt32
		var opponent, result string
		var inRecords bool
		var matchDate sql.NullTime
		var venue, ourScore, oppScore, tournamentName, matchTime sql.NullString
		if err := rows.Scan(&id, &tournamentID, &opponent, &matchDate, &venue, &ourScore, &oppScore, &result, &tournamentName, &inRecords, &matchTime); err != nil {
			continue
		}
		matches = append(matches, gin.H{
			"id": id, "tournament_id": nullableInt(tournamentID), "opponent": opponent,
			"match_date": nullableDate(matchDate), "venue": nullableString(venue),
			"our_score": nullableString(ourScore), "opponent_score": nullableString(oppScore),
			"result": result, "tournament_name": nullableString(tournamentName), "in_records": inRecords,
			"match_time": nullableString(matchTime),
		})
	}
	c.JSON(http.StatusOK, matches)
}

// GET /api/matches/:id — includes its batting/bowling scorecard rows.
func (s *Server) GetMatch(c *gin.Context) {
	id := c.Param("id")

	var mid int
	var tournamentID sql.NullInt32
	var opponent, result string
	var matchDate sql.NullTime
	var venue, ourScore, oppScore, tournamentName, noteVal, matchTime sql.NullString
	var inRecords bool

	err := s.DB.QueryRow(`SELECT * FROM fn_match($1)`, id).
		Scan(&mid, &tournamentID, &opponent, &matchDate, &venue, &ourScore, &oppScore, &result, &tournamentName, &noteVal, &inRecords, &matchTime)
	if err == sql.ErrNoRows {
		c.JSON(http.StatusNotFound, gin.H{"error": "Match not found"})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch match"})
		return
	}

	battingRows, err := s.DB.Query(`SELECT * FROM fn_match_batting($1)`, id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch batting stats"})
		return
	}
	defer battingRows.Close()

	batting := []gin.H{}
	for battingRows.Next() {
		var bid, playerID, runs, balls, fours, sixes, inningsNo int
		var name string
		var isOut bool
		var dismissal sql.NullString
		if err := battingRows.Scan(&bid, &playerID, &name, &runs, &balls, &fours, &sixes, &isOut, &dismissal, &inningsNo); err != nil {
			continue
		}
		batting = append(batting, gin.H{
			"id": bid, "player_id": playerID, "player_name": name, "runs": runs, "balls_faced": balls,
			"fours": fours, "sixes": sixes, "is_out": isOut, "dismissal_type": nullableString(dismissal), "innings_no": inningsNo,
		})
	}

	bowlingRows, err := s.DB.Query(`SELECT * FROM fn_match_bowling($1)`, id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch bowling stats"})
		return
	}
	defer bowlingRows.Close()

	bowling := []gin.H{}
	for bowlingRows.Next() {
		var bid, playerID, maidens, runsConceded, wickets, inningsNo int
		var overs float64
		var name string
		if err := bowlingRows.Scan(&bid, &playerID, &name, &overs, &maidens, &runsConceded, &wickets, &inningsNo); err != nil {
			continue
		}
		bowling = append(bowling, gin.H{
			"id": bid, "player_id": playerID, "player_name": name, "overs": overs,
			"maidens": maidens, "runs_conceded": runsConceded, "wickets": wickets, "innings_no": inningsNo,
		})
	}

	c.JSON(http.StatusOK, gin.H{
		"id": mid, "tournament_id": nullableInt(tournamentID), "opponent": opponent,
		"match_date": nullableDate(matchDate), "venue": nullableString(venue),
		"our_score": nullableString(ourScore), "opponent_score": nullableString(oppScore),
		"result": result, "tournament_name": nullableString(tournamentName),
		"batting": batting, "bowling": bowling, "result_note": nullableString(noteVal), "in_records": inRecords,
		"match_time": nullableString(matchTime), "potm": s.matchStars(mid),
	})
}

type matchRequest struct {
	TournamentID  *int   `json:"tournament_id"`
	Opponent      string `json:"opponent"`
	MatchDate     string `json:"match_date"`
	Venue         string `json:"venue"`
	OurScore      string `json:"our_score"`
	OpponentScore string `json:"opponent_score"`
	Result        string `json:"result"`
	MatchTime     string `json:"match_time"`
}

// POST /api/matches (admin only)
// Without a result this adds a fixture: a match still to be played, with an optional start time.
func (s *Server) CreateMatch(c *gin.Context) {
	var req matchRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request body"})
		return
	}
	if req.Result == "" {
		req.Result = "Upcoming"
	}
	if req.TournamentID != nil && *req.TournamentID <= 0 {
		req.TournamentID = nil
	}
	f := matchFields{
		TournamentID: req.TournamentID, Opponent: clip(req.Opponent, 150), MatchDate: strings.TrimSpace(req.MatchDate),
		Venue: clip(req.Venue, 150), OurScore: clip(req.OurScore, 50), OpponentScore: clip(req.OpponentScore, 50),
		Result: req.Result, MatchTime: req.MatchTime,
	}
	if msg := checkMatchFields(&f); msg != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": msg})
		return
	}

	var id int
	var err error
	if f.Result == "Upcoming" {
		err = s.DB.QueryRow(`CALL sp_fixture_create($1, $2, $3, $4, $5, NULL)`,
			f.TournamentID, f.Opponent, f.MatchDate, nullify(f.Venue), nullify(f.MatchTime)).Scan(&id)
	} else {
		err = s.DB.QueryRow(
			`CALL sp_match_create($1, $2, $3, $4, $5, $6, $7, NULL, TRUE, NULL)`,
			f.TournamentID, f.Opponent, f.MatchDate, nullify(f.Venue), nullify(f.OurScore), nullify(f.OpponentScore), f.Result,
		).Scan(&id)
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create match"})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

// savedMatch reads the editable fields of one match. sql.ErrNoRows when there is no such match.
func (s *Server) savedMatch(id interface{}) (matchFields, error) {
	var f matchFields
	var tournamentID sql.NullInt32
	var matchDate sql.NullTime
	var venue, ourScore, oppScore, note, matchTime sql.NullString
	err := s.DB.QueryRow(
		`SELECT tournament_id, opponent, match_date, venue, our_score, opponent_score, result, result_note, match_time FROM fn_match($1)`, id,
	).Scan(&tournamentID, &f.Opponent, &matchDate, &venue, &ourScore, &oppScore, &f.Result, &note, &matchTime)
	if err != nil {
		return f, err
	}
	if tournamentID.Valid {
		tid := int(tournamentID.Int32)
		f.TournamentID = &tid
	}
	if matchDate.Valid {
		f.MatchDate = matchDate.Time.Format("2006-01-02")
	}
	f.Venue, f.OurScore, f.OpponentScore, f.ResultNote, f.MatchTime = venue.String, ourScore.String, oppScore.String, note.String, matchTime.String
	return f, nil
}

// PUT /api/matches/:id (admin only)
// Changes only the fields that are in the request: {"tournament_id": 3} moves the match into a
// tournament and leaves the date, ground, scores, result line and start time as they were.
func (s *Server) UpdateMatch(c *gin.Context) {
	var body map[string]json.RawMessage
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request body"})
		return
	}
	cur, err := s.savedMatch(c.Param("id"))
	if err == sql.ErrNoRows {
		c.JSON(http.StatusNotFound, gin.H{"error": "Match not found"})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update match"})
		return
	}
	f, msg := applyMatchPatch(cur, body)
	if msg != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": msg})
		return
	}

	var affected int
	err = s.DB.QueryRow(
		`CALL sp_match_update($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0)`,
		c.Param("id"), f.TournamentID, f.Opponent, f.MatchDate, nullify(f.Venue), nullify(f.OurScore), nullify(f.OpponentScore), f.Result,
		nullify(f.ResultNote), nullify(f.MatchTime),
	).Scan(&affected)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update match"})
		return
	}
	if affected == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "Match not found"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}

// DELETE /api/matches/:id (admin only)
func (s *Server) DeleteMatch(c *gin.Context) {
	if _, err := s.DB.Exec(`CALL sp_match_delete($1)`, c.Param("id")); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to delete match"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}

type battingStatInput struct {
	PlayerID      int    `json:"player_id"`
	Runs          int    `json:"runs"`
	BallsFaced    int    `json:"balls_faced"`
	Fours         int    `json:"fours"`
	Sixes         int    `json:"sixes"`
	IsOut         *bool  `json:"is_out"`
	DismissalType string `json:"dismissal_type"`
	InningsNo     int    `json:"innings_no"` // 1 when left out
}

type bowlingStatInput struct {
	PlayerID     int     `json:"player_id"`
	Overs        float64 `json:"overs"`
	Maidens      int     `json:"maidens"`
	RunsConceded int     `json:"runs_conceded"`
	Wickets      int     `json:"wickets"`
	InningsNo    int     `json:"innings_no"` // 1 when left out
}

type saveStatsRequest struct {
	Batting []battingStatInput `json:"batting"`
	Bowling []bowlingStatInput `json:"bowling"`
}

// PUT /api/matches/:id/stats (admin only) — overwrites this match's batting/bowling
// rows inside a transaction. Each row may carry innings_no (1 when left out); the rows are
// checked first (see checkStats) and nothing is saved when one of them is wrong. Career averages on player profiles are computed live
// from these rows, so saving here is what makes stats show up everywhere else.
func (s *Server) SaveMatchStats(c *gin.Context) {
	matchID := c.Param("id")
	var req saveStatsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request body"})
		return
	}

	saved, err := s.savedMatch(matchID)
	if err == sql.ErrNoRows {
		c.JSON(http.StatusNotFound, gin.H{"error": "Match not found"})
		return
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to save match stats"})
		return
	}
	if saved.Result == "Upcoming" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Set the result of this match before saving its scorecard."})
		return
	}
	known, err := s.squadIDs()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to load players"})
		return
	}
	if msg := checkStats(&req, known); msg != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": msg})
		return
	}

	tx, err := s.DB.Begin()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to start transaction"})
		return
	}

	fail := func(msg string) {
		tx.Rollback()
		c.JSON(http.StatusInternalServerError, gin.H{"error": msg})
	}

	if _, err := tx.Exec(`CALL sp_match_stats_clear($1)`, matchID); err != nil {
		fail("Failed to save match stats")
		return
	}

	for _, b := range req.Batting {
		isOut := true
		if b.IsOut != nil {
			isOut = *b.IsOut
		}
		if _, err := tx.Exec(`CALL sp_batting_insert($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
			matchID, b.PlayerID, b.InningsNo, b.Runs, b.BallsFaced, b.Fours, b.Sixes, isOut, nullify(b.DismissalType)); err != nil {
			fail("Failed to save match stats")
			return
		}
	}

	for _, bw := range req.Bowling {
		if _, err := tx.Exec(`CALL sp_bowling_insert($1, $2, $3, $4, $5, $6, $7)`,
			matchID, bw.PlayerID, bw.InningsNo, bw.Overs, bw.Maidens, bw.RunsConceded, bw.Wickets); err != nil {
			fail("Failed to save match stats")
			return
		}
	}

	if _, err := tx.Exec(`CALL sp_scorecard_mark_reviewed($1)`, matchID); err != nil {
		fail("Failed to save match stats")
		return
	}

	if err := tx.Commit(); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to commit transaction"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true})
}

// squadIDs is the id of every player on the squad.
func (s *Server) squadIDs() (map[int]bool, error) {
	rows, err := s.DB.Query(`SELECT id FROM fn_player_names()`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	known := map[int]bool{}
	for rows.Next() {
		var id int
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		known[id] = true
	}
	return known, rows.Err()
}

// PUT /api/matches/:id/in-records
// Switches a saved match in or out of the club records. Nothing is deleted: the match and its
// scorecard stay, but while it is switched off every stat query (player career, leaderboard,
// compare, team record) ignores it. Switch it back on and everything returns.
func (s *Server) SetMatchInRecords(c *gin.Context) {
	var req struct {
		InRecords bool `json:"in_records"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "in_records (true/false) is required"})
		return
	}
	var affected int
	if err := s.DB.QueryRow(`CALL sp_match_set_in_records($1, $2, 0)`, c.Param("id"), req.InRecords).Scan(&affected); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update the match"})
		return
	}
	if affected == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "Match not found"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "in_records": req.InRecords})
}
