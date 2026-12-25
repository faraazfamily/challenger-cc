package server

import (
	"database/sql"
	"math"
	"net/http"
	"sort"

	"github.com/gin-gonic/gin"
)

// Player power cards: one rating out of 99 with six sub-ratings, worked out from career numbers
// (counted matches only). This file is the ONE place the formula lives; ratePlayer is pure.
//
// Every sub-rating is built the same way:
//
//  1. a raw mark from 0 to 1 out of the player's own rates (each rate is placed on a fixed
//     scale, e.g. runs per innings 5 -> 0 and 35 -> 1, and clamped);
//  2. stretched to 1..99;
//  3. pulled towards 50 by how little there is to go on:
//     rating = 50 + (raw - 50) * n / (n + k)
//     n is the sample (innings batted, or balls bowled), k says how much sample is "enough".
//     One match moves a player a few points off 50, twenty matches almost all the way.
//
// The six:
//
//	batting      60% runs per innings (5..35) + 40% strike rate (60..160)        n = innings, k = 5
//	power        50% share of runs in boundaries (20%..75%) + 50% sixes per
//	             innings (0..1.5)                                                n = innings, k = 5
//	consistency  60% average, runs per dismissal (8..40; never out = one
//	             dismissal) + 40% share of innings of 20 or more (0..60%)        n = innings, k = 6
//	bowling      50% wickets per innings (0.2..2.5) + 50% balls per wicket
//	             (30..8, fewer is better; no wicket = 0)                         n = balls, k = 72
//	control      90% economy (10..3, lower is better) + 10% maidens per
//	             over (0..15%)                                                   n = balls, k = 72
//	experience   30 + 69 * matches / (matches + 15)   (not pulled: it IS the sample)
//
// A discipline the player has no numbers in has no rating at all (null, shown as "-"), it is
// never counted as a bad one.
//
// Overall:
//
//	bat  = 50% batting + 25% consistency + 25% power
//	bowl = 60% bowling + 40% control
//	main = the player's own discipline: the role's side (Bowler -> bowl, Batsman and
//	       Wicketkeeper -> bat, All-rounder -> the better one). The other side takes over only
//	       when it is better AND has a real sample (5 innings batted / 60 balls bowled), so one
//	       tidy over does not turn a batter into a "bowler". A side without numbers is skipped.
//	bonus = a quarter of every point the other side is above 50 (all-rounders are rewarded,
//	        a pure bowler is never punished for not batting)
//	overall = 90% (main + bonus) + 10% experience, kept inside 1..99
//
// Tier (the look of the card): special 84+, gold 72+, silver 60+, bronze below.
// A player with no counted innings is "not rated"; under 5 matches the rating is "provisional".
const (
	ratingBase        = 50.0
	ratingBatK        = 5.0
	ratingSteadyK     = 6.0
	ratingBowlK       = 72.0
	ratingMinInnings  = 5  // batting sample that may overrule the role
	ratingMinBalls    = 60 // bowling sample that may overrule the role
	ratingProvisional = 5  // matches below which a rating is marked provisional
	tierSpecial       = 84
	tierGold          = 72
	tierSilver        = 60
)

type ratingInput struct {
	ID                                                         int
	Name, Role                                                 string
	Photo                                                      interface{}
	Matches                                                    int
	BatInnings, Outs, Runs, BallsFaced, Fours, Sixes, Scores20 int
	BowlInnings, BowlBalls, Conceded, Wickets, Maidens         int
	Highest, BestWickets, BestConceded, BestBowlBalls          int
	HighestNotOut                                              bool
}

type subRating struct {
	Key   string `json:"key"`
	Value *int   `json:"value"` // nil: no numbers in this discipline
}

type playerRating struct {
	Rated       bool        `json:"rated"`
	Overall     int         `json:"overall"`
	Tier        string      `json:"tier"`
	Provisional bool        `json:"provisional"`
	Best        string      `json:"best"` // "batting" or "bowling": the side the overall is built on
	Subs        []subRating `json:"subs"`
}

// unit places v on the scale lo..hi as 0..1 (clamped). hi < lo turns the scale round: lower is better.
func unit(v, lo, hi float64) float64 {
	if hi == lo || math.IsNaN(v) {
		return 0
	}
	u := (v - lo) / (hi - lo)
	return math.Max(0, math.Min(1, u))
}

// shrunk stretches a 0..1 mark to 1..99 and pulls it towards 50 for a small sample.
func shrunk(raw01, n, k float64) float64 {
	raw := 1 + 98*math.Max(0, math.Min(1, raw01))
	if n <= 0 {
		return ratingBase
	}
	return ratingBase + (raw-ratingBase)*n/(n+k)
}

func ratingInt(v float64) int {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return int(ratingBase)
	}
	return int(math.Round(math.Max(1, math.Min(99, v))))
}

func ratingTier(overall int) string {
	switch {
	case overall >= tierSpecial:
		return "special"
	case overall >= tierGold:
		return "gold"
	case overall >= tierSilver:
		return "silver"
	}
	return "bronze"
}

// ratePlayer is the whole formula (see the top of this file). Pure: same numbers, same card.
func ratePlayer(in ratingInput) playerRating {
	clean := func(n int) float64 { return math.Max(0, float64(n)) } // a negative number in the data counts as 0
	inn, balls := clean(in.BatInnings), clean(in.BowlBalls)
	hasBat, hasBowl := inn > 0, balls > 0

	var batting, power, steady, bowling, control float64
	if hasBat {
		runs := clean(in.Runs)
		strike := 0.5 // no balls recorded for the runs: neither good nor bad
		if faced := clean(in.BallsFaced); faced > 0 {
			strike = unit(runs*100/faced, 60, 160)
		}
		batting = shrunk(0.6*unit(runs/inn, 5, 35)+0.4*strike, inn, ratingBatK)

		share := 0.0
		if runs > 0 {
			share = (4*clean(in.Fours) + 6*clean(in.Sixes)) / runs
		}
		power = shrunk(0.5*unit(share, 0.20, 0.75)+0.5*unit(clean(in.Sixes)/inn, 0, 1.5), inn, ratingBatK)

		average := runs / math.Max(1, clean(in.Outs))
		steady = shrunk(0.6*unit(average, 8, 40)+0.4*unit(clean(in.Scores20)/inn, 0, 0.6), inn, ratingSteadyK)
	}
	if hasBowl {
		wickets := clean(in.Wickets)
		strike := 0.0
		if wickets > 0 {
			strike = unit(balls/wickets, 30, 8)
		}
		spells := math.Max(1, clean(in.BowlInnings))
		bowling = shrunk(0.5*unit(wickets/spells, 0.2, 2.5)+0.5*strike, balls, ratingBowlK)

		economy := clean(in.Conceded) * 6 / balls
		control = shrunk(0.9*unit(economy, 10, 3)+0.1*unit(clean(in.Maidens)*6/balls, 0, 0.15), balls, ratingBowlK)
	}
	matches := clean(in.Matches)
	experience := 30 + 69*matches/(matches+15)

	val := func(has bool, v float64) *int {
		if !has {
			return nil
		}
		n := ratingInt(v)
		return &n
	}
	out := playerRating{Subs: []subRating{
		{"batting", val(hasBat, batting)},
		{"power", val(hasBat, power)},
		{"consistency", val(hasBat, steady)},
		{"bowling", val(hasBowl, bowling)},
		{"control", val(hasBowl, control)},
		{"experience", val(matches > 0, experience)},
	}}
	if !hasBat && !hasBowl {
		out.Tier = "none"
		return out
	}

	bat := 0.5*batting + 0.25*steady + 0.25*power
	bowl := 0.6*bowling + 0.4*control
	best := "batting"
	switch {
	case !hasBat:
		best = "bowling"
	case !hasBowl:
		best = "batting"
	case in.Role == "Bowler":
		best = "bowling"
		if bat > bowl && inn >= ratingMinInnings {
			best = "batting"
		}
	case in.Role == "All-rounder":
		// a real sample beats a handful of balls or innings; otherwise the better side wins
		batReal, bowlReal := inn >= ratingMinInnings, balls >= ratingMinBalls
		switch {
		case bowlReal && !batReal:
			best = "bowling"
		case batReal && !bowlReal:
			best = "batting"
		case bowl > bat:
			best = "bowling"
		}
	default: // Batsman, Wicketkeeper
		if bowl > bat && balls >= ratingMinBalls {
			best = "bowling"
		}
	}
	main, other, hasOther := bat, bowl, hasBowl
	if best == "bowling" {
		main, other, hasOther = bowl, bat, hasBat
	}
	if hasOther && other > ratingBase {
		main += (other - ratingBase) * 0.25
	}
	out.Rated = true
	out.Best = best
	out.Overall = ratingInt(0.9*main + 0.1*experience)
	out.Tier = ratingTier(out.Overall)
	out.Provisional = in.Matches < ratingProvisional
	return out
}

// ratingInputs reads the career numbers the formula needs: every player (id 0) or one.
func (s *Server) ratingInputs(id interface{}) ([]ratingInput, error) {
	rows, err := s.DB.Query(`SELECT * FROM fn_rating_inputs($1)`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []ratingInput{}
	for rows.Next() {
		var in ratingInput
		var photo sql.NullString
		if err := rows.Scan(&in.ID, &in.Name, &photo, &in.Role, &in.Matches,
			&in.BatInnings, &in.Outs, &in.Runs, &in.BallsFaced, &in.Fours, &in.Sixes, &in.Scores20,
			&in.BowlInnings, &in.BowlBalls, &in.Conceded, &in.Wickets, &in.Maidens,
			&in.Highest, &in.HighestNotOut, &in.BestWickets, &in.BestConceded, &in.BestBowlBalls); err != nil {
			return nil, err
		}
		in.Photo = nullableString(photo)
		list = append(list, in)
	}
	return list, rows.Err()
}

// attachRating adds "rating" (and the few totals the compare page needs) to one player's answer.
// A failure here never fails the profile: the card is simply left out.
func (s *Server) attachRating(player gin.H, id interface{}) {
	list, err := s.ratingInputs(id)
	if err != nil || len(list) != 1 {
		return
	}
	in := list[0]
	player["rating"] = ratePlayer(in)
	player["card_totals"] = ratingTotals(in)
}

// attachRatings adds "rating" to every player of the squad list (GET /api/players), for the
// small badge on the squad cards. Players it cannot rate are left as they are.
func (s *Server) attachRatings(players []gin.H) {
	list, err := s.ratingInputs(0)
	if err != nil {
		return
	}
	byID := map[int]playerRating{}
	for _, in := range list {
		byID[in.ID] = ratePlayer(in)
	}
	for _, p := range players {
		if id, ok := p["id"].(int); ok {
			if r, found := byID[id]; found {
				p["rating"] = r
			}
		}
	}
}

// ratingTotals: the plain career numbers that travel with a rating (compare page, share card).
// best_bowling is nil until the player has taken a wicket; highest carries its not-out star flag.
func ratingTotals(in ratingInput) gin.H {
	out := gin.H{
		"matches": in.Matches, "innings": in.BatInnings, "runs": in.Runs, "fours": in.Fours, "sixes": in.Sixes,
		"highest": in.Highest, "highest_not_out": in.HighestNotOut && in.BatInnings > 0,
		"wickets": in.Wickets, "overs": ballsToOvers(in.BowlBalls), "best_bowling": nil,
	}
	if in.BestWickets > 0 {
		out["best_bowling"] = gin.H{"wickets": in.BestWickets, "runs": in.BestConceded, "overs": ballsToOvers(in.BestBowlBalls)}
	}
	return out
}

// GET /api/stats/ratings — every player's power-card rating, best first (unrated players last).
func (s *Server) GetRatings(c *gin.Context) {
	list, err := s.ratingInputs(0)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to build ratings"})
		return
	}
	type row struct {
		in ratingInput
		r  playerRating
	}
	rated := make([]row, 0, len(list))
	for _, in := range list {
		rated = append(rated, row{in, ratePlayer(in)})
	}
	sort.SliceStable(rated, func(i, j int) bool {
		a, b := rated[i], rated[j]
		if a.r.Rated != b.r.Rated {
			return a.r.Rated
		}
		if a.r.Overall != b.r.Overall {
			return a.r.Overall > b.r.Overall
		}
		if a.in.Matches != b.in.Matches {
			return a.in.Matches > b.in.Matches
		}
		return a.in.Name < b.in.Name
	})
	players := make([]gin.H, 0, len(rated))
	for _, x := range rated {
		players = append(players, gin.H{
			"id": x.in.ID, "name": x.in.Name, "photo_url": x.in.Photo, "role": x.in.Role,
			"rating": x.r, "card_totals": ratingTotals(x.in),
		})
	}
	c.JSON(http.StatusOK, gin.H{
		"players": players,
		"rules": gin.H{
			"base": int(ratingBase), "provisional_matches": ratingProvisional,
			"tiers": gin.H{"special": tierSpecial, "gold": tierGold, "silver": tierSilver},
		},
	})
}
