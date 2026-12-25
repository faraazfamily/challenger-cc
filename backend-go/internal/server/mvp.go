package server

import (
	"database/sql"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

// matchPoints lists everybody who batted or bowled in a match with their figures and points,
// best first. The points themselves come from fn_mvp_points in the database (the one place the
// formula lives), so the match banner, the home page star and the MVP table always agree.
func (s *Server) matchPoints(matchID interface{}) ([]gin.H, error) {
	rows, err := s.DB.Query(`SELECT * FROM fn_match_points($1)`, matchID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := []gin.H{}
	for rows.Next() {
		var id, runs, balls, fours, sixes, bowlBalls, maidens, conceded, wickets, batPts, bowlPts int
		var name string
		var photo sql.NullString
		var batted, notOut, bowled bool
		if err := rows.Scan(&id, &name, &photo, &batted, &runs, &balls, &fours, &sixes, &notOut,
			&bowled, &bowlBalls, &maidens, &conceded, &wickets, &batPts, &bowlPts); err != nil {
			return nil, err
		}
		p := gin.H{"id": id, "name": name, "photo_url": nullableString(photo), "points": batPts + bowlPts, "bat": nil, "bowl": nil}
		if batted {
			p["bat"] = gin.H{"runs": runs, "balls": balls, "fours": fours, "sixes": sixes, "not_out": notOut}
		}
		if bowled {
			p["bowl"] = gin.H{"overs": ballsToOvers(bowlBalls), "maidens": maidens, "runs": conceded, "wickets": wickets}
		}
		list = append(list, p)
	}
	return list, rows.Err()
}

// topPerformers keeps the best n of a match, and nobody who scored no points at all.
func topPerformers(list []gin.H, n int) []gin.H {
	out := []gin.H{}
	for _, p := range list {
		if len(out) == n {
			break
		}
		if pts, _ := p["points"].(int); pts > 0 {
			out = append(out, p)
		}
	}
	return out
}

// matchStars is the "Player of the Match" block of GET /api/matches/:id: the winner first, then
// the next two. Empty when the match has no scorecard; never fails the match page.
func (s *Server) matchStars(matchID interface{}) []gin.H {
	list, err := s.matchPoints(matchID)
	if err != nil {
		return []gin.H{}
	}
	return topPerformers(list, 3)
}

// GET /api/stats/mvp?tournament=&year=&player=
// The MVP table (points added up over the counted matches) and, for the home page, the star of
// the newest match that has a scorecard.
func (s *Server) GetMvp(c *gin.Context) {
	tournament, year, player, ok := statFilter(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid filter"})
		return
	}
	rows, err := s.DB.Query(`SELECT * FROM fn_mvp($1, $2)`, tournament, year)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to build leaderboard"})
		return
	}
	players := []gin.H{}
	for rows.Next() {
		var id, points, batPts, bowlPts, matches int
		var name string
		var photo sql.NullString
		if err := rows.Scan(&id, &name, &photo, &points, &batPts, &bowlPts, &matches); err != nil {
			rows.Close()
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to build leaderboard"})
			return
		}
		players = append(players, gin.H{
			"id": id, "name": name, "photo_url": nullableString(photo),
			"points": points, "bat_points": batPts, "bowl_points": bowlPts, "matches": matches,
		})
	}
	rows.Close()

	c.JSON(http.StatusOK, gin.H{"players": topRows(players, player), "star": s.lastMatchStar()})
}

// lastMatchStar is nil while no counted match has a scorecard (or nobody in it scored points).
func (s *Server) lastMatchStar() interface{} {
	var id int
	var opponent, result string
	var date time.Time
	if err := s.DB.QueryRow(`SELECT * FROM fn_last_scored_match()`).Scan(&id, &opponent, &date, &result); err != nil {
		return nil
	}
	top := s.matchStars(id)
	if len(top) == 0 {
		return nil
	}
	return gin.H{"match_id": id, "opponent": opponent, "date": date.Format("2006-01-02"), "result": result, "player": top[0]}
}
