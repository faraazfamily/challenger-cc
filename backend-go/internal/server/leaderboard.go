package server

import (
	"database/sql"
	"math"
	"net/http"
	"sort"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
)

// Fair minimums for the rate tables, so one lucky over or a 6 off the only ball faced does not
// top the club. The page prints these under the table (they travel in the answer as "rules").
const (
	minBallsFaced    = 30 // strike rate
	minBallsBowled   = 30 // economy
	minInningsForAvg = 3  // batting average
	boardSize        = 10
)

type batTotals struct {
	ID                                       int
	Name                                     string
	Photo                                    interface{}
	Innings, Outs, Runs, Balls, Fours, Sixes int
}

type bowlTotals struct {
	ID                                     int
	Name                                   string
	Photo                                  interface{}
	Innings, Balls, Runs, Wickets, Maidens int
}

func round2(v float64) float64 { return math.Round(v*100) / 100 }

// statFilter reads ?tournament=, ?year= and ?player= (all optional, 0 = not given).
func statFilter(c *gin.Context) (tournament, year, player int, ok bool) {
	read := func(key string, max int) (int, bool) {
		v := c.Query(key)
		if v == "" {
			return 0, true
		}
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 || n > max {
			return 0, false
		}
		return n, true
	}
	var a, b, d bool
	tournament, a = read("tournament", math.MaxInt32)
	year, b = read("year", 9999)
	player, d = read("player", math.MaxInt32)
	return tournament, year, player, a && b && d
}

// topRows numbers rows that are already in table order and keeps the first ten. When the page
// asks for one player (?player=) who sits further down, that row is kept as well, with its
// real rank, so "where am I?" always has an answer.
func topRows(rows []gin.H, player int) []gin.H {
	out := []gin.H{}
	for i, r := range rows {
		if i < boardSize || (player != 0 && r["id"] == player) {
			r["rank"] = i + 1
			out = append(out, r)
		}
	}
	return out
}

// buildBoards cuts the seven "totals" tables out of the per-player totals.
func buildBoards(bat []batTotals, bowl []bowlTotals, player int) gin.H {
	batRows := func(keep func(batTotals) bool, less func(a, b batTotals) bool, row func(batTotals) gin.H) []gin.H {
		list := []batTotals{}
		for _, b := range bat {
			if keep(b) {
				list = append(list, b)
			}
		}
		sort.SliceStable(list, func(i, j int) bool {
			if less(list[i], list[j]) {
				return true
			}
			if less(list[j], list[i]) {
				return false
			}
			return list[i].Name < list[j].Name
		})
		rows := make([]gin.H, 0, len(list))
		for _, b := range list {
			r := row(b)
			r["id"], r["name"], r["photo_url"] = b.ID, b.Name, b.Photo
			rows = append(rows, r)
		}
		return topRows(rows, player)
	}
	bowlRows := func(keep func(bowlTotals) bool, less func(a, b bowlTotals) bool, row func(bowlTotals) gin.H) []gin.H {
		list := []bowlTotals{}
		for _, b := range bowl {
			if keep(b) {
				list = append(list, b)
			}
		}
		sort.SliceStable(list, func(i, j int) bool {
			if less(list[i], list[j]) {
				return true
			}
			if less(list[j], list[i]) {
				return false
			}
			return list[i].Name < list[j].Name
		})
		rows := make([]gin.H, 0, len(list))
		for _, b := range list {
			r := row(b)
			r["id"], r["name"], r["photo_url"] = b.ID, b.Name, b.Photo
			rows = append(rows, r)
		}
		return topRows(rows, player)
	}

	strikeRate := func(b batTotals) float64 { return float64(b.Runs) * 100 / float64(b.Balls) }
	average := func(b batTotals) float64 { return float64(b.Runs) / float64(b.Outs) }
	economy := func(b bowlTotals) float64 { return float64(b.Runs) * 6 / float64(b.Balls) }

	return gin.H{
		"mostRuns": batRows(
			func(b batTotals) bool { return b.Runs > 0 },
			func(a, b batTotals) bool {
				if a.Runs != b.Runs {
					return a.Runs > b.Runs
				}
				return a.Innings < b.Innings
			},
			func(b batTotals) gin.H { return gin.H{"runs": b.Runs, "innings": b.Innings} }),
		"mostSixes": batRows(
			func(b batTotals) bool { return b.Sixes > 0 },
			func(a, b batTotals) bool {
				if a.Sixes != b.Sixes {
					return a.Sixes > b.Sixes
				}
				return a.Innings < b.Innings
			},
			func(b batTotals) gin.H { return gin.H{"sixes": b.Sixes, "innings": b.Innings} }),
		"mostFours": batRows(
			func(b batTotals) bool { return b.Fours > 0 },
			func(a, b batTotals) bool {
				if a.Fours != b.Fours {
					return a.Fours > b.Fours
				}
				return a.Innings < b.Innings
			},
			func(b batTotals) gin.H { return gin.H{"fours": b.Fours, "innings": b.Innings} }),
		// A batter who was never out has no average yet, so cannot be ranked by it.
		"bestAverage": batRows(
			func(b batTotals) bool { return b.Innings >= minInningsForAvg && b.Outs > 0 },
			func(a, b batTotals) bool {
				if average(a) != average(b) {
					return average(a) > average(b)
				}
				return a.Runs > b.Runs
			},
			func(b batTotals) gin.H {
				return gin.H{"average": round2(average(b)), "runs": b.Runs, "innings": b.Innings}
			}),
		"bestStrikeRate": batRows(
			func(b batTotals) bool { return b.Balls >= minBallsFaced },
			func(a, b batTotals) bool {
				if strikeRate(a) != strikeRate(b) {
					return strikeRate(a) > strikeRate(b)
				}
				return a.Runs > b.Runs
			},
			func(b batTotals) gin.H {
				return gin.H{"strike_rate": round2(strikeRate(b)), "runs": b.Runs, "balls": b.Balls}
			}),
		"mostWickets": bowlRows(
			func(b bowlTotals) bool { return b.Wickets > 0 },
			func(a, b bowlTotals) bool {
				if a.Wickets != b.Wickets {
					return a.Wickets > b.Wickets
				}
				return a.Runs < b.Runs
			},
			func(b bowlTotals) gin.H { return gin.H{"wickets": b.Wickets, "innings": b.Innings} }),
		"bestEconomy": bowlRows(
			func(b bowlTotals) bool { return b.Balls >= minBallsBowled },
			func(a, b bowlTotals) bool {
				if economy(a) != economy(b) {
					return economy(a) < economy(b)
				}
				return a.Balls > b.Balls
			},
			func(b bowlTotals) gin.H {
				return gin.H{"economy": round2(economy(b)), "overs": ballsToOvers(b.Balls), "runs_conceded": b.Runs}
			}),
	}
}

// GET /api/stats/leaderboard?tournament=&year=&player=
// Every table of the leaderboard in one answer, for all time or one tournament / one year.
func (s *Server) GetLeaderboard(c *gin.Context) {
	tournament, year, player, ok := statFilter(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid filter"})
		return
	}
	fail := func() { c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to build leaderboard"}) }

	bat := []batTotals{}
	rows, err := s.DB.Query(`SELECT * FROM fn_leaderboard_batting($1, $2)`, tournament, year)
	if err != nil {
		fail()
		return
	}
	for rows.Next() {
		var b batTotals
		var photo sql.NullString
		if err := rows.Scan(&b.ID, &b.Name, &photo, &b.Innings, &b.Outs, &b.Runs, &b.Balls, &b.Fours, &b.Sixes); err != nil {
			rows.Close()
			fail()
			return
		}
		b.Photo = nullableString(photo)
		bat = append(bat, b)
	}
	rows.Close()

	bowl := []bowlTotals{}
	rows, err = s.DB.Query(`SELECT * FROM fn_leaderboard_bowling($1, $2)`, tournament, year)
	if err != nil {
		fail()
		return
	}
	for rows.Next() {
		var b bowlTotals
		var photo sql.NullString
		if err := rows.Scan(&b.ID, &b.Name, &photo, &b.Innings, &b.Balls, &b.Runs, &b.Wickets, &b.Maidens); err != nil {
			rows.Close()
			fail()
			return
		}
		b.Photo = nullableString(photo)
		bowl = append(bowl, b)
	}
	rows.Close()

	out := buildBoards(bat, bowl, player)

	highest := []gin.H{}
	rows, err = s.DB.Query(`SELECT * FROM fn_leaderboard_highest($1, $2)`, tournament, year)
	if err != nil {
		fail()
		return
	}
	for rows.Next() {
		var id, runs, balls, matchID int
		var name, opponent string
		var photo sql.NullString
		var notOut bool
		var date time.Time
		if err := rows.Scan(&id, &name, &photo, &runs, &balls, &notOut, &matchID, &opponent, &date); err != nil {
			rows.Close()
			fail()
			return
		}
		highest = append(highest, gin.H{
			"id": id, "name": name, "photo_url": nullableString(photo), "runs": runs, "balls": balls, "not_out": notOut,
			"match_id": matchID, "opponent": opponent, "date": date.Format("2006-01-02"),
		})
	}
	rows.Close()
	out["highestScore"] = topRows(highest, player)

	best := []gin.H{}
	rows, err = s.DB.Query(`SELECT * FROM fn_leaderboard_best_bowling($1, $2)`, tournament, year)
	if err != nil {
		fail()
		return
	}
	for rows.Next() {
		var id, wickets, conceded, matchID int
		var name, opponent string
		var photo sql.NullString
		var overs float64
		var date time.Time
		if err := rows.Scan(&id, &name, &photo, &wickets, &conceded, &overs, &matchID, &opponent, &date); err != nil {
			rows.Close()
			fail()
			return
		}
		best = append(best, gin.H{
			"id": id, "name": name, "photo_url": nullableString(photo), "wickets": wickets, "runs_conceded": conceded, "overs": overs,
			"match_id": matchID, "opponent": opponent, "date": date.Format("2006-01-02"),
		})
	}
	rows.Close()
	out["bestBowling"] = topRows(best, player)

	tournaments, years := []gin.H{}, []int{}
	rows, err = s.DB.Query(`SELECT * FROM fn_leaderboard_filters()`)
	if err != nil {
		fail()
		return
	}
	for rows.Next() {
		var kind, label string
		var id int
		if err := rows.Scan(&kind, &id, &label); err != nil {
			continue
		}
		if kind == "tournament" {
			tournaments = append(tournaments, gin.H{"id": id, "name": label})
		} else {
			years = append(years, id)
		}
	}
	rows.Close()

	out["filters"] = gin.H{"tournaments": tournaments, "years": years}
	out["rules"] = gin.H{"min_balls_faced": minBallsFaced, "min_balls_bowled": minBallsBowled, "min_innings": minInningsForAvg}
	c.JSON(http.StatusOK, out)
}
