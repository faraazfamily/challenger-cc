package server

import (
	"database/sql"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// Team records are read out of the score lines the matches already carry:
//
//	our_score    "182/6 (20)" or "120-4 (20.0)"  -> 182, 120
//	result_note  "Asad won by 20 runs" / "The Challengers won by 5 wickets"
var (
	scoreTotal  = regexp.MustCompile(`^\s*(\d{1,4})(?:\D|$)`)
	wonByRuns   = regexp.MustCompile(`(?i)\bwon by (\d{1,4}) runs?\b`)
	wonByWicket = regexp.MustCompile(`(?i)\bwon by (\d{1,2}) (?:wickets?|wkts?)\b`)
)

// A one-ball innings or a single tidy over is not a record: the two rate records need this many balls.
const (
	recordMinBallsFaced  = 15
	recordMinBallsBowled = 12
)

type recordMatch struct {
	ID                                     int
	Opponent, Date, OurScore, Result, Note string
}

func firstNumber(re *regexp.Regexp, text string) (int, bool) {
	m := re.FindStringSubmatch(text)
	if m == nil {
		return 0, false
	}
	n, err := strconv.Atoi(m[1])
	return n, err == nil
}

// teamRecords picks the highest team total and the biggest wins (by runs, by wickets) out of
// the counted matches. A kind with nothing to show is simply left out. On a tie the earlier
// match keeps the record (matches arrive oldest first).
func teamRecords(matches []recordMatch) []gin.H {
	var total, byRuns, byWickets *recordMatch
	var totalN, runsN, wicketsN int
	for i := range matches {
		m := &matches[i]
		// a two-innings match prints both scores, "120-10 (30.0) & 190-4 (40.0)": each is a total of its own
		for _, score := range strings.Split(m.OurScore, "&") {
			if n, ok := firstNumber(scoreTotal, score); ok && n > 0 && n > totalN {
				best := *m
				best.OurScore = strings.TrimSpace(score)
				total, totalN = &best, n
			}
		}
		if m.Result != "Won" {
			continue
		}
		if n, ok := firstNumber(wonByRuns, m.Note); ok && n > 0 && n > runsN {
			byRuns, runsN = m, n
		}
		if n, ok := firstNumber(wonByWicket, m.Note); ok && n > 0 && n <= 10 && n > wicketsN {
			byWickets, wicketsN = m, n
		}
	}
	out := []gin.H{}
	add := func(kind string, m *recordMatch, n int) {
		if m != nil {
			out = append(out, gin.H{"kind": kind, "player": nil, "match_id": m.ID, "opponent": m.Opponent, "date": m.Date, "n": n, "score": m.OurScore})
		}
	}
	add("highest_total", total, totalN)
	add("win_runs", byRuns, runsN)
	add("win_wickets", byWickets, wicketsN)
	return out
}

// GET /api/stats/records — the club record book: one entry per record that exists.
func (s *Server) GetRecords(c *gin.Context) {
	fail := func() { c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch records"}) }

	records := []gin.H{}
	rows, err := s.DB.Query(`SELECT * FROM fn_records_innings($1, $2)`, recordMinBallsFaced, recordMinBallsBowled)
	if err != nil {
		fail()
		return
	}
	for rows.Next() {
		var kind, name, opponent string
		var playerID, matchID, n1, n2, n3 int
		var photo sql.NullString
		var date time.Time
		var rate float64
		var flag bool
		if err := rows.Scan(&kind, &playerID, &name, &photo, &matchID, &opponent, &date, &n1, &n2, &n3, &rate, &flag); err != nil {
			rows.Close()
			fail()
			return
		}
		r := gin.H{
			"kind": kind, "player": gin.H{"id": playerID, "name": name, "photo_url": nullableString(photo)},
			"match_id": matchID, "opponent": opponent, "date": date.Format("2006-01-02"),
		}
		switch kind {
		case "highest_score":
			r["runs"], r["balls"], r["not_out"] = n1, n2, flag
		case "best_bowling":
			r["wickets"], r["runs"], r["overs"] = n1, n2, ballsToOvers(n3)
		case "most_sixes":
			r["sixes"], r["runs"], r["balls"], r["not_out"] = n1, n2, n3, flag
		case "best_strike_rate":
			r["rate"], r["runs"], r["balls"], r["not_out"], r["min_balls"] = rate, n1, n2, flag, recordMinBallsFaced
		case "best_economy":
			r["rate"], r["runs"], r["wickets"], r["overs"], r["min_balls"] = rate, n1, n2, ballsToOvers(n3), recordMinBallsBowled
		default:
			continue
		}
		records = append(records, r)
	}
	rows.Close()

	matches := []recordMatch{}
	rows, err = s.DB.Query(`SELECT * FROM fn_records_matches()`)
	if err != nil {
		fail()
		return
	}
	for rows.Next() {
		var m recordMatch
		var date time.Time
		var score, note sql.NullString
		if err := rows.Scan(&m.ID, &m.Opponent, &date, &score, &m.Result, &note); err != nil {
			rows.Close()
			fail()
			return
		}
		m.Date, m.OurScore, m.Note = date.Format("2006-01-02"), score.String, note.String
		matches = append(matches, m)
	}
	rows.Close()

	c.JSON(http.StatusOK, gin.H{"records": append(records, teamRecords(matches)...)})
}
