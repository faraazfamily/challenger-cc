package server

import (
	"encoding/json"
	"math/rand"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func sub(r playerRating, key string) *int {
	for _, s := range r.Subs {
		if s.Key == key {
			return s.Value
		}
	}
	return nil
}

func TestNewPlayerIsNotRated(t *testing.T) {
	r := ratePlayer(ratingInput{Role: "Batsman"})
	if r.Rated || r.Overall != 0 || r.Tier != "none" {
		t.Fatalf("no innings should be unrated: %+v", r)
	}
	for _, s := range r.Subs {
		if s.Value != nil {
			t.Fatalf("%s should have no value", s.Key)
		}
	}
	// "Not rated yet" must reach the browser as plain JSON, never NaN
	b, err := json.Marshal(r)
	if err != nil || strings.Contains(string(b), "NaN") {
		t.Fatalf("json = %s, %v", b, err)
	}
}

func TestOneGreatMatchIsNotAStar(t *testing.T) {
	// 100 not out off 40 balls and 5 for 10 in the only match played
	r := ratePlayer(ratingInput{Role: "All-rounder", Matches: 1,
		BatInnings: 1, Outs: 0, Runs: 100, BallsFaced: 40, Fours: 8, Sixes: 8, Scores20: 1,
		BowlInnings: 1, BowlBalls: 24, Conceded: 10, Wickets: 5, Maidens: 1})
	if !r.Rated || !r.Provisional {
		t.Fatalf("should be rated and provisional: %+v", r)
	}
	if r.Overall >= tierGold {
		t.Fatalf("one match must not reach gold, got %d", r.Overall)
	}
	if b := sub(r, "batting"); b == nil || *b >= 70 {
		t.Fatalf("batting after one innings = %v", b)
	}
	if r.Overall <= 50 {
		t.Fatalf("a great first match should still lift the card above the base, got %d", r.Overall)
	}
}

func TestProvenStarIsSpecial(t *testing.T) {
	r := ratePlayer(ratingInput{Role: "Batsman", Matches: 40,
		BatInnings: 40, Outs: 30, Runs: 1400, BallsFaced: 900, Fours: 130, Sixes: 60, Scores20: 26})
	if r.Tier != "special" || r.Provisional || r.Best != "batting" {
		t.Fatalf("40 matches at 35 a go, strike rate 155: %+v", r)
	}
	if sub(r, "bowling") != nil || sub(r, "control") != nil {
		t.Fatal("never bowled: no bowling ratings")
	}
}

func TestPureBowlerIsNotPunishedForNotBatting(t *testing.T) {
	bowlOnly := ratingInput{Role: "Bowler", Matches: 20, BowlInnings: 20, BowlBalls: 420, Conceded: 400, Wickets: 34, Maidens: 4}
	a := ratePlayer(bowlOnly)
	if !a.Rated || a.Best != "bowling" || sub(a, "batting") != nil {
		t.Fatalf("bowler who never batted: %+v", a)
	}
	// the same bowler who also bats badly at number eleven
	tail := bowlOnly
	tail.BatInnings, tail.Outs, tail.Runs, tail.BallsFaced = 15, 12, 20, 60
	b := ratePlayer(tail)
	if b.Overall != a.Overall {
		t.Fatalf("poor batting changed a bowler's overall: %d -> %d", a.Overall, b.Overall)
	}
	if a.Overall < tierSilver {
		t.Fatalf("34 wickets in 70 overs at 5.7 should be a good card, got %d", a.Overall)
	}
}

func TestAllRounderGetsCreditForTheSecondSkill(t *testing.T) {
	bat := ratingInput{Role: "All-rounder", Matches: 25, BatInnings: 25, Outs: 20, Runs: 700, BallsFaced: 520, Fours: 70, Sixes: 25, Scores20: 14}
	both := bat
	both.BowlInnings, both.BowlBalls, both.Conceded, both.Wickets, both.Maidens = 25, 500, 480, 35, 3
	if a, b := ratePlayer(bat), ratePlayer(both); b.Overall <= a.Overall {
		t.Fatalf("adding good bowling should lift the overall: %d -> %d", a.Overall, b.Overall)
	}
}

func TestRoleDecidesUnlessTheOtherSideIsProven(t *testing.T) {
	// a batter who bowled a single tidy over stays a batter
	in := ratingInput{Role: "Batsman", Matches: 10, BatInnings: 10, Outs: 9, Runs: 120, BallsFaced: 140, Fours: 10, Sixes: 1, Scores20: 2,
		BowlInnings: 1, BowlBalls: 6, Conceded: 2, Wickets: 1}
	if r := ratePlayer(in); r.Best != "batting" {
		t.Fatalf("one over made a batter a bowler: %+v", r)
	}
	// ...but with a real bowling record the better side wins
	in.BowlInnings, in.BowlBalls, in.Conceded, in.Wickets = 10, 200, 170, 18
	if r := ratePlayer(in); r.Best != "bowling" {
		t.Fatalf("a proven bowling record should take over: %+v", r)
	}
}

func TestBetterNumbersNeverRateLower(t *testing.T) {
	base := ratingInput{Role: "All-rounder", Matches: 12, BatInnings: 12, Outs: 10, Runs: 240, BallsFaced: 220, Fours: 20, Sixes: 6, Scores20: 5,
		BowlInnings: 12, BowlBalls: 240, Conceded: 300, Wickets: 12, Maidens: 1}
	val := func(in ratingInput, key string) int { return *sub(ratePlayer(in), key) }

	more := base
	more.Runs += 120
	if val(more, "batting") <= val(base, "batting") || val(more, "consistency") < val(base, "consistency") {
		t.Fatal("more runs in the same innings must not rate lower")
	}
	tidy := base
	tidy.Conceded -= 80
	if val(tidy, "control") <= val(base, "control") {
		t.Fatal("a lower economy must rate higher on control")
	}
	strike := base
	strike.Wickets += 8
	if val(strike, "bowling") <= val(base, "bowling") {
		t.Fatal("more wickets in the same balls must rate higher")
	}
	hitter := base
	hitter.Sixes += 10
	if val(hitter, "power") <= val(base, "power") {
		t.Fatal("more sixes must rate higher on power")
	}
	old := base
	old.Matches = 60
	if val(old, "experience") <= val(base, "experience") {
		t.Fatal("more matches must rate higher on experience")
	}
}

// Whatever the database holds (zeros, odd rows, more boundaries than runs), every number on
// the card stays inside 1..99 and the JSON is clean.
func TestRatingsStayInRange(t *testing.T) {
	rng := rand.New(rand.NewSource(7))
	roles := []string{"Batsman", "Bowler", "All-rounder", "Wicketkeeper", ""}
	n := func(max int) int { return rng.Intn(max+3) - 2 } // now and then negative
	for i := 0; i < 5000; i++ {
		in := ratingInput{Role: roles[rng.Intn(len(roles))], Matches: n(80),
			BatInnings: n(80), Outs: n(80), Runs: n(3000), BallsFaced: n(2500), Fours: n(300), Sixes: n(200), Scores20: n(80),
			BowlInnings: n(80), BowlBalls: n(1500), Conceded: n(2500), Wickets: n(150), Maidens: n(30)}
		r := ratePlayer(in)
		if r.Rated && (r.Overall < 1 || r.Overall > 99) {
			t.Fatalf("overall %d out of range for %+v", r.Overall, in)
		}
		if !r.Rated && (in.BatInnings > 0 || in.BowlBalls > 0) {
			t.Fatalf("has numbers but is unrated: %+v", in)
		}
		for _, s := range r.Subs {
			if s.Value != nil && (*s.Value < 1 || *s.Value > 99) {
				t.Fatalf("%s = %d out of range for %+v", s.Key, *s.Value, in)
			}
		}
		if r.Rated && r.Tier != ratingTier(r.Overall) {
			t.Fatalf("tier %q does not match overall %d", r.Tier, r.Overall)
		}
	}
}

func TestRatingTiers(t *testing.T) {
	for overall, want := range map[int]string{99: "special", 84: "special", 83: "gold", 72: "gold", 71: "silver", 60: "silver", 59: "bronze", 1: "bronze"} {
		if got := ratingTier(overall); got != want {
			t.Errorf("tier(%d) = %s, want %s", overall, got, want)
		}
	}
}

func TestRatingTotalsBestBowling(t *testing.T) {
	none := ratingTotals(ratingInput{BowlBalls: 12})
	if none["best_bowling"] != nil {
		t.Fatal("no wicket yet: no best bowling")
	}
	got := ratingTotals(ratingInput{BowlBalls: 53, BestWickets: 3, BestConceded: 14, BestBowlBalls: 23})
	if got["overs"] != 8.5 {
		t.Fatalf("53 balls are 8.5 overs, got %v", got["overs"])
	}
	if bb := got["best_bowling"].(gin.H); bb["wickets"] != 3 || bb["runs"] != 14 || bb["overs"] != 3.5 {
		t.Fatalf("best bowling = %+v", bb)
	}
}
