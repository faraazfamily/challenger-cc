package server

import (
	"testing"

	"github.com/gin-gonic/gin"
)

func awardOf(list []gin.H, kind string) gin.H {
	for _, a := range list {
		if a["kind"] == kind {
			return a
		}
	}
	return nil
}

func awardIDs(a gin.H, key string) []int {
	out := []int{}
	for _, r := range a[key].([]gin.H) {
		out = append(out, r["id"].(int))
	}
	return out
}

func TestAwardsWinnersAndRunnersUp(t *testing.T) {
	d := awardData{
		Bat: []batTotals{
			{ID: 1, Name: "Asad", Innings: 5, Outs: 4, Runs: 210, Balls: 150, Fours: 20, Sixes: 9},
			{ID: 2, Name: "Bilal", Innings: 5, Outs: 5, Runs: 180, Balls: 100, Fours: 15, Sixes: 12},
			{ID: 3, Name: "Chand", Innings: 1, Outs: 0, Runs: 24, Balls: 6, Fours: 0, Sixes: 4}, // SR 400 off 6 balls: below the minimum
			{ID: 4, Name: "Danish", Innings: 2, Outs: 2, Runs: 0, Balls: 40},
		},
		Bowl: []bowlTotals{
			{ID: 1, Name: "Asad", Innings: 4, Balls: 96, Runs: 110, Wickets: 6},
			{ID: 4, Name: "Danish", Innings: 5, Balls: 120, Runs: 100, Wickets: 11},
			{ID: 3, Name: "Chand", Innings: 1, Balls: 6, Runs: 1, Wickets: 1}, // economy 1.00 off one over: below the minimum
		},
		Mvp:  []mvpTotals{{ID: 4, Name: "Danish", Points: 300, Matches: 5}, {ID: 1, Name: "Asad", Points: 280, Matches: 5}},
		Potm: []potmTotals{{ID: 4, Name: "Danish", Awards: 3}, {ID: 1, Name: "Asad", Awards: 2}},
		Innings: []bestInnings{
			{ID: 1, Name: "Asad", Runs: 80, Balls: 50, NotOut: false, MatchID: 7, Opponent: "Lions", Date: "2026-03-01"},
			{ID: 2, Name: "Bilal", Runs: 80, Balls: 40, NotOut: true, MatchID: 8, Opponent: "Tigers", Date: "2026-03-08"},
		},
		Spells: []bestSpell{
			{ID: 4, Name: "Danish", Wickets: 4, Conceded: 18, Balls: 24, MatchID: 7, Opponent: "Lions", Date: "2026-03-01"},
			{ID: 1, Name: "Asad", Wickets: 4, Conceded: 22, Balls: 23, MatchID: 8, Opponent: "Tigers", Date: "2026-03-08"},
		},
	}
	got := buildAwards(d)
	want := []string{"orange_cap", "purple_cap", "mvp", "best_strike_rate", "best_economy", "most_sixes", "best_innings", "best_bowling", "most_potm"}
	if len(got) != len(want) {
		t.Fatalf("got %d awards, want %d: %+v", len(got), len(want), got)
	}
	for i, kind := range want {
		if got[i]["kind"] != kind {
			t.Fatalf("award %d is %v, want %s", i, got[i]["kind"], kind)
		}
	}

	check := func(kind string, winners, runners []int) {
		t.Helper()
		a := awardOf(got, kind)
		if !sameInts(awardIDs(a, "winners"), winners) || !sameInts(awardIDs(a, "runners_up"), runners) {
			t.Errorf("%s: winners %v runners-up %v, want %v and %v", kind, awardIDs(a, "winners"), awardIDs(a, "runners_up"), winners, runners)
		}
	}
	check("orange_cap", []int{1}, []int{2})
	check("purple_cap", []int{4}, []int{1})
	check("mvp", []int{4}, []int{1})
	check("best_strike_rate", []int{2}, []int{1}) // Chand's 400 does not count; Danish (0 runs) is not a candidate
	check("best_economy", []int{4}, []int{1})     // Chand's single over does not count
	check("most_sixes", []int{2}, []int{1})
	check("best_innings", []int{2}, []int{1}) // 80* beats 80
	check("best_bowling", []int{4}, []int{1}) // 4/18 beats 4/22
	check("most_potm", []int{4}, []int{1})

	sr := awardOf(got, "best_strike_rate")
	if sr["min_balls"] != minBallsFaced || sr["winners"].([]gin.H)[0]["rate"] != 180.0 {
		t.Errorf("strike rate award = %+v", sr)
	}
	eco := awardOf(got, "best_economy")
	if eco["min_balls"] != minBallsBowled || eco["winners"].([]gin.H)[0]["rate"] != 5.0 || eco["winners"].([]gin.H)[0]["overs"] != 20.0 {
		t.Errorf("economy award = %+v", eco)
	}
	if bb := awardOf(got, "best_bowling")["runners_up"].([]gin.H)[0]; bb["overs"] != 3.5 {
		t.Errorf("23 balls are 3.5 overs, got %v", bb["overs"])
	}
	if in := awardOf(got, "best_innings")["winners"].([]gin.H)[0]; in["not_out"] != true || in["match_id"] != 8 {
		t.Errorf("best innings = %+v", in)
	}
}

func TestAwardsTiesShareAndEmptyOnesAreLeftOut(t *testing.T) {
	d := awardData{
		Bat: []batTotals{
			{ID: 1, Name: "Zaid", Innings: 3, Outs: 3, Runs: 90, Balls: 60},  // SR 150
			{ID: 2, Name: "Asad", Innings: 2, Outs: 1, Runs: 90, Balls: 45},  // SR 200
			{ID: 3, Name: "Bilal", Innings: 3, Outs: 2, Runs: 60, Balls: 40}, // SR 150
			{ID: 4, Name: "Chand", Innings: 3, Outs: 2, Runs: 60, Balls: 50},
		},
		Potm: []potmTotals{{ID: 1, Name: "Zaid", Awards: 1}, {ID: 2, Name: "Asad", Awards: 1}},
	}
	got := buildAwards(d)

	cap := awardOf(got, "orange_cap")
	if !sameInts(awardIDs(cap, "winners"), []int{2, 1}) { // level on 90: shared, in name order
		t.Errorf("orange cap winners = %v", awardIDs(cap, "winners"))
	}
	if !sameInts(awardIDs(cap, "runners_up"), []int{3, 4}) {
		t.Errorf("orange cap runners-up = %v", awardIDs(cap, "runners_up"))
	}
	sr := awardOf(got, "best_strike_rate")
	if !sameInts(awardIDs(sr, "winners"), []int{2}) || !sameInts(awardIDs(sr, "runners_up"), []int{3, 1}) {
		t.Errorf("strike rate: %v then %v", awardIDs(sr, "winners"), awardIDs(sr, "runners_up"))
	}
	potm := awardOf(got, "most_potm")
	if !sameInts(awardIDs(potm, "winners"), []int{2, 1}) || len(awardIDs(potm, "runners_up")) != 0 {
		t.Errorf("player of the match: %v then %v", awardIDs(potm, "winners"), awardIDs(potm, "runners_up"))
	}
	// nobody bowled, hit a six or has points: those awards do not exist this season
	for _, kind := range []string{"purple_cap", "best_economy", "most_sixes", "mvp", "best_innings", "best_bowling"} {
		if awardOf(got, kind) != nil {
			t.Errorf("%s should be left out", kind)
		}
	}
	if len(buildAwards(awardData{})) != 0 {
		t.Error("a season with no numbers has no awards")
	}
}
