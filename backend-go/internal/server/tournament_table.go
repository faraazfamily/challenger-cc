package server

import (
	"database/sql"
	"fmt"
	"net/http"
	"sort"
	"time"

	"github.com/gin-gonic/gin"
)

// Tournament points table: the handlers. The club's own played matches of the tournament are
// read from the matches table (never typed twice); the other teams, the points rules and the
// games between two other teams are what the admin adds. All arithmetic is in pointstable.go.
// Every refusal is a fixed English sentence that is also in translations.txt.

type ttMatchRow struct {
	ID        int
	Opponent  string
	Date      string
	Venue     string
	OurScore  string
	OppScore  string
	Result    string
	InRecords bool
	Time      string
}

type ttResultRow struct {
	ID     int
	A, B   int
	Date   string
	ScoreA string
	ScoreB string
	Result string
}

// ttClubName is the club's name as the club desk has it.
func (s *Server) ttClubName() string {
	var name sql.NullString
	if err := s.DB.QueryRow(`SELECT name FROM fn_club()`).Scan(&name); err != nil || oneLine(name.String) == "" {
		return ttDefaultClub
	}
	return oneLine(name.String)
}

func ttNRRText(v float64) string {
	if v == 0 { // also turns -0 into +0.000
		return "+0.000"
	}
	return fmt.Sprintf("%+.3f", v)
}

// ttAssemble turns the stored rows into the answer of GET /api/tournaments/:id/table.
// Pure: no database, so the tests can feed it directly.
func ttAssemble(clubName string, set ttSettings, typed []ttTeam, results []ttResultRow, matches []ttMatchRow) gin.H {
	teams := append([]ttTeam{{ID: 0, Name: clubName, Club: true}}, typed...)

	type shown struct {
		kind    string
		id      int
		matchID interface{}
	}
	games := []ttGame{}
	meta := []shown{}
	fixtures := []gin.H{}
	for _, m := range matches {
		if m.Result == "Upcoming" {
			fixtures = append(fixtures, gin.H{
				"id": m.ID, "opponent": m.Opponent, "match_date": m.Date,
				"match_time": nullify(m.Time), "venue": nullify(m.Venue),
			})
			continue
		}
		res, ok := ttClubResult(m.Result)
		if !ok || !m.InRecords { // only matches that count in the club's records
			continue
		}
		var opp int
		teams, opp = ttResolveOpponent(teams, m.Opponent)
		games = append(games, ttGame{A: 0, B: opp, Date: m.Date, Seq: len(games), ScoreA: m.OurScore, ScoreB: m.OppScore, Result: res})
		meta = append(meta, shown{kind: "club", id: m.ID, matchID: m.ID})
	}
	for _, r := range results {
		games = append(games, ttGame{A: r.A, B: r.B, Date: r.Date, Seq: len(games), ScoreA: r.ScoreA, ScoreB: r.ScoreB, Result: r.Result})
		meta = append(meta, shown{kind: "other", id: r.ID})
	}

	rows, status := ttBuild(teams, games, set.Rules, set.Overs, set.Qualify)

	names := map[int]string{}
	teamList := []gin.H{}
	for _, tm := range teams {
		names[tm.ID] = tm.Name
		aliases := []gin.H{}
		for _, a := range tm.Aliases {
			aliases = append(aliases, gin.H{"id": a.ID, "name": a.Name})
		}
		teamList = append(teamList, gin.H{"id": tm.ID, "name": tm.Name, "club": tm.Club, "implicit": tm.Implicit, "aliases": aliases})
	}

	rowList := []gin.H{}
	for _, r := range rows {
		rowList = append(rowList, gin.H{
			"rank": r.Rank, "team_id": r.TeamID, "name": r.Name, "club": r.Club, "implicit": r.Implicit,
			"played": r.Played, "won": r.Won, "lost": r.Lost, "tied": r.Tied, "no_result": r.NoResult,
			"points": r.Points, "nrr": r.NRR, "nrr_text": ttNRRText(r.NRR),
			"runs_for": r.RunsFor, "overs_for": ttOversText(r.BallsFor),
			"runs_against": r.RunsAgainst, "overs_against": ttOversText(r.BallsAgainst),
			"form": r.Form, "qualifies": r.Qualifies,
		})
	}

	// newest first for the results list
	gameList := []gin.H{}
	order := make([]int, len(games))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(x, y int) bool {
		a, b := games[order[x]], games[order[y]]
		if a.Date != b.Date {
			return a.Date > b.Date
		}
		return a.Seq > b.Seq
	})
	for _, gi := range order {
		g, m := games[gi], meta[gi]
		gameList = append(gameList, gin.H{
			"kind": m.kind, "id": m.id, "match_id": m.matchID, "date": g.Date,
			"team_a": g.A, "team_b": g.B, "name_a": names[g.A], "name_b": names[g.B],
			"score_a": nullify(g.ScoreA), "score_b": nullify(g.ScoreB),
			"result": g.Result, "status": status[gi],
		})
	}

	var overs, qualify interface{}
	if set.Overs > 0 {
		overs = set.Overs
	}
	if set.Qualify > 0 {
		qualify = set.Qualify
	}
	return gin.H{
		"has_table": len(typed) > 0,
		"club_name": clubName,
		"rules":     gin.H{"win": set.Rules.Win, "tie": set.Rules.Tie, "no_result": set.Rules.NoResult, "loss": set.Rules.Loss},
		"overs":     overs,
		"qualify":   qualify,
		"teams":     teamList,
		"rows":      rowList,
		"games":     gameList,
		"fixtures":  fixtures,
	}
}

// ttLoad reads everything one tournament's table needs. found=false: there is no such tournament.
func (s *Server) ttLoad(id string) (out gin.H, found bool, err error) {
	var tid int
	var name string
	var year, overs, qualify sql.NullInt32
	var start, end sql.NullTime
	set := ttSettings{}
	err = s.DB.QueryRow(`SELECT * FROM fn_tt_tournament($1)`, id).Scan(&tid, &name, &year, &start, &end,
		&set.Rules.Win, &set.Rules.Tie, &set.Rules.NoResult, &set.Rules.Loss, &overs, &qualify)
	if err == sql.ErrNoRows {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	set.Overs, set.Qualify = int(overs.Int32), int(qualify.Int32)

	typed := []ttTeam{}
	at := map[int]int{}
	rows, err := s.DB.Query(`SELECT * FROM fn_tt_teams($1)`, tid)
	if err != nil {
		return nil, false, err
	}
	for rows.Next() {
		var tm ttTeam
		if err = rows.Scan(&tm.ID, &tm.Name); err != nil {
			rows.Close()
			return nil, false, err
		}
		at[tm.ID] = len(typed)
		typed = append(typed, tm)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, false, err
	}

	rows, err = s.DB.Query(`SELECT * FROM fn_tt_aliases($1)`, tid)
	if err != nil {
		return nil, false, err
	}
	for rows.Next() {
		var a ttAlias
		var team int
		if err = rows.Scan(&a.ID, &team, &a.Name); err != nil {
			rows.Close()
			return nil, false, err
		}
		if i, ok := at[team]; ok {
			typed[i].Aliases = append(typed[i].Aliases, a)
		}
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, false, err
	}

	results := []ttResultRow{}
	rows, err = s.DB.Query(`SELECT * FROM fn_tt_results($1)`, tid)
	if err != nil {
		return nil, false, err
	}
	for rows.Next() {
		var r ttResultRow
		var day time.Time
		var sa, sb sql.NullString
		if err = rows.Scan(&r.ID, &r.A, &r.B, &day, &sa, &sb, &r.Result); err != nil {
			rows.Close()
			return nil, false, err
		}
		r.Date, r.ScoreA, r.ScoreB = day.Format(ttDateLayout), sa.String, sb.String
		results = append(results, r)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, false, err
	}

	matches := []ttMatchRow{}
	rows, err = s.DB.Query(`SELECT * FROM fn_tt_matches($1)`, tid)
	if err != nil {
		return nil, false, err
	}
	for rows.Next() {
		var m ttMatchRow
		var day time.Time
		var venue, our, opp, clock sql.NullString
		if err = rows.Scan(&m.ID, &m.Opponent, &day, &venue, &our, &opp, &m.Result, &m.InRecords, &clock); err != nil {
			rows.Close()
			return nil, false, err
		}
		m.Date, m.Venue, m.OurScore, m.OppScore, m.Time = day.Format(ttDateLayout), venue.String, our.String, opp.String, clock.String
		matches = append(matches, m)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, false, err
	}

	out = ttAssemble(s.ttClubName(), set, typed, results, matches)
	out["tournament"] = gin.H{
		"id": tid, "name": name, "year": nullableInt(year),
		"start_date": nullableDate(start), "end_date": nullableDate(end),
	}
	return out, true, nil
}

// GET /api/tournaments/:id/table: teams, table rows, rules, the games used and the fixtures.
func (s *Server) GetTournamentTable(c *gin.Context) {
	out, found, err := s.ttLoad(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Request failed"})
		return
	}
	if !found {
		c.JSON(http.StatusNotFound, gin.H{"error": errTTNotFound})
		return
	}
	c.JSON(http.StatusOK, out)
}

// GET /api/tournament-tables: the tournaments that have a table, newest first.
func (s *Server) GetTournamentTables(c *gin.Context) {
	rows, err := s.DB.Query(`SELECT * FROM fn_tt_tables()`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Request failed"})
		return
	}
	defer rows.Close()
	list := []gin.H{}
	for rows.Next() {
		var id, teams int
		var name string
		var year sql.NullInt32
		var start, end sql.NullTime
		if err := rows.Scan(&id, &name, &year, &start, &end, &teams); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Request failed"})
			return
		}
		list = append(list, gin.H{
			"id": id, "name": name, "year": nullableInt(year),
			"start_date": nullableDate(start), "end_date": nullableDate(end), "teams": teams,
		})
	}
	c.JSON(http.StatusOK, list)
}

// PUT /api/tournaments/:id/table-settings (admin only): points rules, overs per innings, top N.
func (s *Server) SaveTournamentTableSettings(c *gin.Context) {
	var req ttSettingsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": errTTPoints})
		return
	}
	set, problem := cleanTTSettings(req)
	if problem != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": problem})
		return
	}
	var overs, qualify interface{}
	if set.Overs > 0 {
		overs = set.Overs
	}
	if set.Qualify > 0 {
		qualify = set.Qualify
	}
	var affected int
	if err := s.DB.QueryRow(`CALL sp_tt_settings_save($1, $2, $3, $4, $5, $6, $7, 0)`, c.Param("id"),
		set.Rules.Win, set.Rules.Tie, set.Rules.NoResult, set.Rules.Loss, overs, qualify).Scan(&affected); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errTTSave})
		return
	}
	if affected == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": errTTNotFound})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}

// ttNameFromBody reads {"name": "..."} and checks it. ok=false: already answered.
func (s *Server) ttNameFromBody(c *gin.Context, emptyProblem string) (string, bool) {
	var req struct {
		Name string `json:"name"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": emptyProblem})
		return "", false
	}
	// length first (no database needed), then against the club's own name
	name, problem := cleanTTName(req.Name, "", emptyProblem)
	if problem == "" {
		name, problem = cleanTTName(name, s.ttClubName(), emptyProblem)
	}
	if problem != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": problem})
		return "", false
	}
	return name, true
}

// POST /api/tournaments/:id/teams (admin only)
func (s *Server) CreateTournamentTeam(c *gin.Context) {
	name, ok := s.ttNameFromBody(c, errTTName)
	if !ok {
		return
	}
	var id int
	if err := s.DB.QueryRow(`CALL sp_tt_team_create($1, $2, $3, 0)`, c.Param("id"), name, ttMaxTeams).Scan(&id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errTTSave})
		return
	}
	switch {
	case id == 0:
		c.JSON(http.StatusNotFound, gin.H{"error": errTTNotFound})
	case id == -1:
		c.JSON(http.StatusConflict, gin.H{"error": errTTDup})
	case id < 0:
		c.JSON(http.StatusConflict, gin.H{"error": errTTTeamsFull})
	default:
		c.JSON(http.StatusCreated, gin.H{"id": id, "name": name})
	}
}

// PUT /api/tournament-teams/:id (admin only): rename
func (s *Server) RenameTournamentTeam(c *gin.Context) {
	name, ok := s.ttNameFromBody(c, errTTName)
	if !ok {
		return
	}
	var result int
	if err := s.DB.QueryRow(`CALL sp_tt_team_rename($1, $2, 0)`, c.Param("id"), name).Scan(&result); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errTTSave})
		return
	}
	switch result {
	case 1:
		c.JSON(http.StatusOK, gin.H{"success": true, "name": name})
	case -1:
		c.JSON(http.StatusConflict, gin.H{"error": errTTDup})
	default:
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
	}
}

// DELETE /api/tournament-teams/:id (admin only): refused while the team has results.
func (s *Server) DeleteTournamentTeam(c *gin.Context) {
	var result int
	if err := s.DB.QueryRow(`CALL sp_tt_team_delete($1, 0)`, c.Param("id")).Scan(&result); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errTTSave})
		return
	}
	switch result {
	case 1:
		c.JSON(http.StatusOK, gin.H{"success": true})
	case -1:
		c.JSON(http.StatusConflict, gin.H{"error": errTTHasGames})
	default:
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
	}
}

// POST /api/tournament-teams/:id/aliases (admin only): "this opponent spelling is that team".
func (s *Server) CreateTournamentTeamAlias(c *gin.Context) {
	name, ok := s.ttNameFromBody(c, errTTAlias)
	if !ok {
		return
	}
	var id int
	if err := s.DB.QueryRow(`CALL sp_tt_alias_create($1, $2, 0)`, c.Param("id"), name).Scan(&id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errTTSave})
		return
	}
	switch {
	case id == 0:
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
	case id < 0:
		c.JSON(http.StatusConflict, gin.H{"error": errTTAliasDup})
	default:
		c.JSON(http.StatusCreated, gin.H{"id": id, "name": name})
	}
}

// DELETE /api/tournament-aliases/:id (admin only)
func (s *Server) DeleteTournamentTeamAlias(c *gin.Context) {
	s.ttDelete(c, `CALL sp_tt_alias_delete($1, 0)`)
}

func (s *Server) ttDelete(c *gin.Context, call string) {
	var affected int
	if err := s.DB.QueryRow(call, c.Param("id")).Scan(&affected); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errTTSave})
		return
	}
	if affected == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}

// ttResultFromBody reads and checks a game between two other teams. ok=false: already answered.
func ttResultFromBody(c *gin.Context) (ttResultRequest, bool) {
	var req ttResultRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": errTTResult})
		return req, false
	}
	clean, problem := cleanTTResult(req, time.Now().UTC())
	if problem != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": problem})
		return req, false
	}
	return clean, true
}

// POST /api/tournaments/:id/results (admin only)
func (s *Server) CreateTournamentResult(c *gin.Context) {
	req, ok := ttResultFromBody(c)
	if !ok {
		return
	}
	var id int
	if err := s.DB.QueryRow(`CALL sp_tt_result_create($1, $2, $3, $4, $5, $6, $7, $8, 0)`, c.Param("id"),
		req.TeamA, req.TeamB, req.Date, nullify(req.ScoreA), nullify(req.ScoreB), req.Result, ttMaxResults).Scan(&id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errTTSave})
		return
	}
	switch {
	case id == 0:
		c.JSON(http.StatusBadRequest, gin.H{"error": errTTNotHere})
	case id < 0:
		c.JSON(http.StatusConflict, gin.H{"error": errTTFull})
	default:
		c.JSON(http.StatusCreated, gin.H{"id": id})
	}
}

// PUT /api/tournament-results/:id (admin only)
func (s *Server) UpdateTournamentResult(c *gin.Context) {
	req, ok := ttResultFromBody(c)
	if !ok {
		return
	}
	var result int
	if err := s.DB.QueryRow(`CALL sp_tt_result_update($1, $2, $3, $4, $5, $6, $7, 0)`, c.Param("id"),
		req.TeamA, req.TeamB, req.Date, nullify(req.ScoreA), nullify(req.ScoreB), req.Result).Scan(&result); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errTTSave})
		return
	}
	switch result {
	case 1:
		c.JSON(http.StatusOK, gin.H{"success": true})
	case -1:
		c.JSON(http.StatusBadRequest, gin.H{"error": errTTNotHere})
	default:
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
	}
}

// DELETE /api/tournament-results/:id (admin only)
func (s *Server) DeleteTournamentResult(c *gin.Context) {
	s.ttDelete(c, `CALL sp_tt_result_delete($1, 0)`)
}
