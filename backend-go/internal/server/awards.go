package server

import (
	"database/sql"
	"net/http"
	"sort"
	"time"

	"github.com/gin-gonic/gin"
)

// Season awards (GET /api/stats/awards?year=): the caps and trophies of one year, or of all
// time. Everything is cut from the same totals as the leaderboard (counted matches only), so an
// award can never disagree with a table. The two rate awards use the leaderboard's minimums.
//
// Ties share an award: everybody level on the award's own number wins it together, and the
// runners-up are everybody level on the next number. An award nobody qualifies for is left out.

type mvpTotals struct {
	ID              int
	Name            string
	Photo           interface{}
	Points, Matches int
}

type potmTotals struct {
	ID     int
	Name   string
	Photo  interface{}
	Awards int
}

type bestInnings struct {
	ID                   int
	Name                 string
	Photo                interface{}
	Runs, Balls, MatchID int
	NotOut               bool
	Opponent, Date       string
}

type bestSpell struct {
	ID                                int
	Name                              string
	Photo                             interface{}
	Wickets, Conceded, Balls, MatchID int
	Opponent, Date                    string
}

type awardData struct {
	Bat     []batTotals
	Bowl    []bowlTotals
	Mvp     []mvpTotals
	Potm    []potmTotals
	Innings []bestInnings // one per player: that player's best innings of the period
	Spells  []bestSpell   // one per player: that player's best spell of the period
}

// leaders sorts list best first (better says a is strictly better than b; names break the rest)
// and returns the group level at the top and the group level right behind it.
func leaders[T any](list []T, better func(a, b T) bool, name func(T) string) (winners, runners []T) {
	sorted := append([]T{}, list...)
	sort.SliceStable(sorted, func(i, j int) bool {
		if better(sorted[i], sorted[j]) {
			return true
		}
		if better(sorted[j], sorted[i]) {
			return false
		}
		return name(sorted[i]) < name(sorted[j])
	})
	level := func(a, b T) bool { return !better(a, b) && !better(b, a) }
	i := 0
	for ; i < len(sorted) && level(sorted[0], sorted[i]); i++ {
		winners = append(winners, sorted[i])
	}
	for j := i; j < len(sorted) && level(sorted[i], sorted[j]); j++ {
		runners = append(runners, sorted[j])
	}
	return winners, runners
}

func keep[T any](list []T, ok func(T) bool) []T {
	out := []T{}
	for _, v := range list {
		if ok(v) {
			out = append(out, v)
		}
	}
	return out
}

// oneAward builds the JSON of one award, or nil when nobody qualifies.
func oneAward[T any](kind string, list []T, better func(a, b T) bool, name func(T) string, row func(T) gin.H) gin.H {
	winners, runners := leaders(list, better, name)
	if len(winners) == 0 {
		return nil
	}
	rows := func(group []T) []gin.H {
		out := make([]gin.H, 0, len(group))
		for _, v := range group {
			out = append(out, row(v))
		}
		return out
	}
	return gin.H{"kind": kind, "winners": rows(winners), "runners_up": rows(runners)}
}

// buildAwards is the whole award logic, free of the database so it can be tested.
// Rates are compared as fractions (cross-multiplied), so 150.00 and 150.00 are a real tie and
// nothing is decided by rounding.
func buildAwards(d awardData) []gin.H {
	who := func(id int, name string, photo interface{}) gin.H {
		return gin.H{"id": id, "name": name, "photo_url": photo}
	}
	with := func(base gin.H, more gin.H) gin.H {
		for k, v := range more {
			base[k] = v
		}
		return base
	}
	batName := func(b batTotals) string { return b.Name }
	bowlName := func(b bowlTotals) string { return b.Name }

	out := []gin.H{}
	add := func(a gin.H, extra gin.H) {
		if a != nil {
			out = append(out, with(a, extra))
		}
	}

	add(oneAward("orange_cap", keep(d.Bat, func(b batTotals) bool { return b.Runs > 0 }),
		func(a, b batTotals) bool { return a.Runs > b.Runs }, batName,
		func(b batTotals) gin.H {
			return with(who(b.ID, b.Name, b.Photo), gin.H{"runs": b.Runs, "innings": b.Innings})
		}), nil)

	add(oneAward("purple_cap", keep(d.Bowl, func(b bowlTotals) bool { return b.Wickets > 0 }),
		func(a, b bowlTotals) bool { return a.Wickets > b.Wickets }, bowlName,
		func(b bowlTotals) gin.H {
			return with(who(b.ID, b.Name, b.Photo), gin.H{"wickets": b.Wickets, "innings": b.Innings})
		}), nil)

	add(oneAward("mvp", keep(d.Mvp, func(m mvpTotals) bool { return m.Points > 0 }),
		func(a, b mvpTotals) bool { return a.Points > b.Points }, func(m mvpTotals) string { return m.Name },
		func(m mvpTotals) gin.H {
			return with(who(m.ID, m.Name, m.Photo), gin.H{"points": m.Points, "matches": m.Matches})
		}), nil)

	add(oneAward("best_strike_rate", keep(d.Bat, func(b batTotals) bool { return b.Balls >= minBallsFaced && b.Runs > 0 }),
		func(a, b batTotals) bool { return a.Runs*b.Balls > b.Runs*a.Balls }, batName,
		func(b batTotals) gin.H {
			return with(who(b.ID, b.Name, b.Photo), gin.H{"rate": round2(float64(b.Runs) * 100 / float64(b.Balls)), "runs": b.Runs, "balls": b.Balls})
		}), gin.H{"min_balls": minBallsFaced})

	add(oneAward("best_economy", keep(d.Bowl, func(b bowlTotals) bool { return b.Balls >= minBallsBowled }),
		func(a, b bowlTotals) bool { return a.Runs*b.Balls < b.Runs*a.Balls }, bowlName,
		func(b bowlTotals) gin.H {
			return with(who(b.ID, b.Name, b.Photo), gin.H{"rate": round2(float64(b.Runs) * 6 / float64(b.Balls)), "overs": ballsToOvers(b.Balls), "runs": b.Runs, "wickets": b.Wickets})
		}), gin.H{"min_balls": minBallsBowled})

	add(oneAward("most_sixes", keep(d.Bat, func(b batTotals) bool { return b.Sixes > 0 }),
		func(a, b batTotals) bool { return a.Sixes > b.Sixes }, batName,
		func(b batTotals) gin.H {
			return with(who(b.ID, b.Name, b.Photo), gin.H{"sixes": b.Sixes, "innings": b.Innings})
		}), nil)

	// the same score not out is the better innings (as on the leaderboard and in the record book)
	add(oneAward("best_innings", keep(d.Innings, func(b bestInnings) bool { return b.Runs > 0 }),
		func(a, b bestInnings) bool {
			if a.Runs != b.Runs {
				return a.Runs > b.Runs
			}
			return a.NotOut && !b.NotOut
		}, func(b bestInnings) string { return b.Name },
		func(b bestInnings) gin.H {
			return with(who(b.ID, b.Name, b.Photo), gin.H{"runs": b.Runs, "balls": b.Balls, "not_out": b.NotOut,
				"match_id": b.MatchID, "opponent": b.Opponent, "date": b.Date})
		}), nil)

	add(oneAward("best_bowling", keep(d.Spells, func(b bestSpell) bool { return b.Wickets > 0 }),
		func(a, b bestSpell) bool {
			if a.Wickets != b.Wickets {
				return a.Wickets > b.Wickets
			}
			return a.Conceded < b.Conceded
		}, func(b bestSpell) string { return b.Name },
		func(b bestSpell) gin.H {
			return with(who(b.ID, b.Name, b.Photo), gin.H{"wickets": b.Wickets, "runs": b.Conceded, "overs": ballsToOvers(b.Balls),
				"match_id": b.MatchID, "opponent": b.Opponent, "date": b.Date})
		}), nil)

	add(oneAward("most_potm", keep(d.Potm, func(p potmTotals) bool { return p.Awards > 0 }),
		func(a, b potmTotals) bool { return a.Awards > b.Awards }, func(p potmTotals) string { return p.Name },
		func(p potmTotals) gin.H { return with(who(p.ID, p.Name, p.Photo), gin.H{"awards": p.Awards}) }), nil)

	return out
}

// awardData reads the totals of one year (0 = all time).
func (s *Server) awardData(year int) (awardData, error) {
	var d awardData
	each := func(query string, scan func(*sql.Rows) error) error {
		rows, err := s.DB.Query(query, year)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			if err := scan(rows); err != nil {
				return err
			}
		}
		return rows.Err()
	}

	if err := each(`SELECT * FROM fn_leaderboard_batting(0, $1)`, func(r *sql.Rows) error {
		var b batTotals
		var photo sql.NullString
		if err := r.Scan(&b.ID, &b.Name, &photo, &b.Innings, &b.Outs, &b.Runs, &b.Balls, &b.Fours, &b.Sixes); err != nil {
			return err
		}
		b.Photo = nullableString(photo)
		d.Bat = append(d.Bat, b)
		return nil
	}); err != nil {
		return d, err
	}
	if err := each(`SELECT * FROM fn_leaderboard_bowling(0, $1)`, func(r *sql.Rows) error {
		var b bowlTotals
		var photo sql.NullString
		if err := r.Scan(&b.ID, &b.Name, &photo, &b.Innings, &b.Balls, &b.Runs, &b.Wickets, &b.Maidens); err != nil {
			return err
		}
		b.Photo = nullableString(photo)
		d.Bowl = append(d.Bowl, b)
		return nil
	}); err != nil {
		return d, err
	}
	if err := each(`SELECT * FROM fn_mvp(0, $1)`, func(r *sql.Rows) error {
		var m mvpTotals
		var photo sql.NullString
		var batPts, bowlPts int
		if err := r.Scan(&m.ID, &m.Name, &photo, &m.Points, &batPts, &bowlPts, &m.Matches); err != nil {
			return err
		}
		m.Photo = nullableString(photo)
		d.Mvp = append(d.Mvp, m)
		return nil
	}); err != nil {
		return d, err
	}
	if err := each(`SELECT * FROM fn_leaderboard_highest(0, $1)`, func(r *sql.Rows) error {
		var b bestInnings
		var photo sql.NullString
		var date time.Time
		if err := r.Scan(&b.ID, &b.Name, &photo, &b.Runs, &b.Balls, &b.NotOut, &b.MatchID, &b.Opponent, &date); err != nil {
			return err
		}
		b.Photo, b.Date = nullableString(photo), date.Format("2006-01-02")
		d.Innings = append(d.Innings, b)
		return nil
	}); err != nil {
		return d, err
	}
	if err := each(`SELECT * FROM fn_leaderboard_best_bowling(0, $1)`, func(r *sql.Rows) error {
		var b bestSpell
		var photo sql.NullString
		var overs float64
		var date time.Time
		if err := r.Scan(&b.ID, &b.Name, &photo, &b.Wickets, &b.Conceded, &overs, &b.MatchID, &b.Opponent, &date); err != nil {
			return err
		}
		b.Photo, b.Balls, b.Date = nullableString(photo), oversToBalls(overs), date.Format("2006-01-02")
		d.Spells = append(d.Spells, b)
		return nil
	}); err != nil {
		return d, err
	}
	err := each(`SELECT * FROM fn_potm_counts($1)`, func(r *sql.Rows) error {
		var p potmTotals
		var photo sql.NullString
		if err := r.Scan(&p.ID, &p.Name, &photo, &p.Awards); err != nil {
			return err
		}
		p.Photo = nullableString(photo)
		d.Potm = append(d.Potm, p)
		return nil
	})
	return d, err
}

// GET /api/stats/awards?year=  (no year, or 0: all time)
func (s *Server) GetAwards(c *gin.Context) {
	_, year, _, ok := statFilter(c)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid filter"})
		return
	}
	fail := func() { c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to build awards"}) }

	d, err := s.awardData(year)
	if err != nil {
		fail()
		return
	}

	// the years the switch can offer: those with a counted match, newest first
	years := []int{}
	rows, err := s.DB.Query(`SELECT * FROM fn_leaderboard_filters()`)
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
		if kind == "year" {
			years = append(years, id)
		}
	}
	rows.Close()

	c.JSON(http.StatusOK, gin.H{
		"year": year, "years": years, "awards": buildAwards(d),
		"rules": gin.H{"min_balls_faced": minBallsFaced, "min_balls_bowled": minBallsBowled},
	})
}
