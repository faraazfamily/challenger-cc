package server

import (
	"time"

	"github.com/gin-gonic/gin"
)

// playerMatchLog is the match-by-match list on a player's profile: one entry per innings the
// player batted or bowled in, newest first. It rides along in GET /api/players/:id, and the
// browser works the badges, form strip and extra tiles out from these same rows.
func (s *Server) playerMatchLog(id interface{}) ([]gin.H, error) {
	rows, err := s.DB.Query(`SELECT * FROM fn_player_match_log($1)`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	log := []gin.H{}
	for rows.Next() {
		var matchID, inningsNo, runs, balls, fours, sixes, maidens, conceded, wickets int
		var date time.Time
		var opponent string
		var twoInnings, batted, isOut, bowled bool
		var overs float64
		if err := rows.Scan(&matchID, &date, &opponent, &inningsNo, &twoInnings,
			&batted, &runs, &balls, &fours, &sixes, &isOut,
			&bowled, &overs, &maidens, &conceded, &wickets); err != nil {
			return nil, err
		}
		entry := gin.H{
			"match_id": matchID, "date": date.Format("2006-01-02"), "opponent": opponent,
			"inn": inningsNo, "two": twoInnings, "bat": nil, "bowl": nil,
		}
		if batted {
			entry["bat"] = gin.H{"runs": runs, "balls": balls, "fours": fours, "sixes": sixes, "out": isOut}
		}
		if bowled {
			entry["bowl"] = gin.H{"overs": overs, "maidens": maidens, "runs": conceded, "wickets": wickets}
		}
		log = append(log, entry)
	}
	return log, rows.Err()
}
