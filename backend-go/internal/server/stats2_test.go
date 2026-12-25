package server

import (
	"testing"

	"github.com/gin-gonic/gin"
)

func ids(rows []gin.H) []int {
	out := []int{}
	for _, r := range rows {
		out = append(out, r["id"].(int))
	}
	return out
}

func sameInts(a, b []int) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func TestBuildBoardsMinimums(t *testing.T) {
	bat := []batTotals{
		{ID: 1, Name: "Asad", Innings: 4, Outs: 3, Runs: 90, Balls: 60, Fours: 8, Sixes: 2},    // avg 30, SR 150
		{ID: 2, Name: "Bilal", Innings: 1, Outs: 0, Runs: 12, Balls: 2, Fours: 0, Sixes: 2},    // SR 600 off 2 balls: not ranked
		{ID: 3, Name: "Chand", Innings: 3, Outs: 0, Runs: 70, Balls: 35, Fours: 5, Sixes: 0},   // never out: no average; SR 200
		{ID: 4, Name: "Danish", Innings: 2, Outs: 2, Runs: 100, Balls: 29, Fours: 9, Sixes: 1}, // 2 innings, 29 balls: neither
		{ID: 5, Name: "Ehsan", Innings: 3, Outs: 1, Runs: 0, Balls: 30},                        // SR 0 still qualifies, no runs board
	}
	bowl := []bowlTotals{
		{ID: 1, Name: "Asad", Innings: 3, Balls: 30, Runs: 30, Wickets: 2},  // econ 6.00
		{ID: 2, Name: "Bilal", Innings: 1, Balls: 6, Runs: 1, Wickets: 1},   // econ 1.00 off one over: not ranked
		{ID: 3, Name: "Chand", Innings: 5, Balls: 53, Runs: 40, Wickets: 2}, // econ 4.53, 8.5 overs
		{ID: 4, Name: "Danish", Innings: 2, Balls: 29, Runs: 10, Wickets: 0},
	}
	b := buildBoards(bat, bowl, 0)

	check := func(board string, want ...int) {
		t.Helper()
		if got := ids(b[board].([]gin.H)); !sameInts(got, want) {
			t.Errorf("%s = %v, want %v", board, got, want)
		}
	}
	check("mostRuns", 4, 1, 3, 2)
	check("bestStrikeRate", 3, 1, 5)
	check("bestAverage", 1, 5)
	check("mostSixes", 2, 1, 4) // 2 sixes each: fewer innings first
	check("mostFours", 4, 1, 3)
	check("mostWickets", 1, 3, 2) // Asad and Chand 2 each: fewer runs conceded first
	check("bestEconomy", 3, 1)

	sr := b["bestStrikeRate"].([]gin.H)[1]
	if sr["strike_rate"] != 150.0 || sr["rank"] != 2 {
		t.Errorf("strike rate row = %v", sr)
	}
	eco := b["bestEconomy"].([]gin.H)[0]
	if eco["economy"] != 4.53 || eco["overs"] != 8.5 {
		t.Errorf("economy row = %v (overs must be cricket notation)", eco)
	}
	if avg := b["bestAverage"].([]gin.H)[0]["average"]; avg != 30.0 {
		t.Errorf("average = %v", avg)
	}
}

func TestMostWicketsTieBreak(t *testing.T) {
	b := buildBoards(nil, []bowlTotals{
		{ID: 3, Name: "Chand", Balls: 53, Runs: 40, Wickets: 2},
		{ID: 1, Name: "Asad", Balls: 30, Runs: 30, Wickets: 2},
		{ID: 2, Name: "Bilal", Balls: 6, Runs: 1, Wickets: 3},
	}, 0)
	if got := ids(b["mostWickets"].([]gin.H)); !sameInts(got, []int{2, 1, 3}) {
		t.Errorf("mostWickets = %v", got)
	}
}

func TestTopRowsKeepsAskedPlayer(t *testing.T) {
	mk := func() []gin.H {
		rows := []gin.H{}
		for i := 1; i <= 14; i++ {
			rows = append(rows, gin.H{"id": i})
		}
		return rows
	}
	if got := topRows(mk(), 0); len(got) != 10 || got[9]["rank"] != 10 {
		t.Errorf("plain top ten = %v", got)
	}
	got := topRows(mk(), 13)
	if len(got) != 11 || got[10]["id"] != 13 || got[10]["rank"] != 13 {
		t.Errorf("asked player outside the ten = %v", got)
	}
	if got := topRows(mk(), 4); len(got) != 10 {
		t.Errorf("asked player inside the ten should not be doubled: %v", got)
	}
	if got := topRows(nil, 4); got == nil || len(got) != 0 {
		t.Errorf("empty must be [] not null: %v", got)
	}
}

func TestTopPerformers(t *testing.T) {
	list := []gin.H{{"id": 1, "points": 60}, {"id": 2, "points": 25}, {"id": 3, "points": 0}, {"id": 4, "points": 0}}
	if got := ids(topPerformers(list, 3)); !sameInts(got, []int{1, 2}) {
		t.Errorf("zero-point players must not be named: %v", got)
	}
	if got := topPerformers(nil, 3); got == nil || len(got) != 0 {
		t.Errorf("no scorecard = %v", got)
	}
}

func TestTeamRecords(t *testing.T) {
	matches := []recordMatch{
		{ID: 1, Opponent: "Hamid XI", Date: "2026-01-05", OurScore: "120-4 (20.0)", Result: "Won", Note: "Asad won by 20 runs"},
		{ID: 2, Opponent: "Salman XI", Date: "2026-02-01", OurScore: "182/6 (20)", Result: "Lost", Note: "Salman XI won by 45 runs"}, // their win: total counts, margin does not
		{ID: 3, Opponent: "Ubaid XI", Date: "2026-02-08", OurScore: "90-2 (11.3)", Result: "Won", Note: "The Challengers won by 8 wickets"},
		{ID: 4, Opponent: "Late XI", Date: "2026-03-01", OurScore: "182-3 (18.0)", Result: "Won", Note: "The Challengers Won By 8 Wkts"}, // ties keep the earlier match
		{ID: 5, Opponent: "Odd XI", Date: "2026-03-02", OurScore: "", Result: "Won", Note: "won by 1 run"},
		{ID: 6, Opponent: "Tie XI", Date: "2026-03-03", OurScore: "abc", Result: "Tied", Note: "Match tied"},
		{ID: 7, Opponent: "Bad XI", Date: "2026-03-04", OurScore: "50", Result: "Won", Note: "won by 14 wickets"}, // impossible margin
	}
	got := teamRecords(matches)
	if len(got) != 3 {
		t.Fatalf("records = %v", got)
	}
	want := []struct {
		kind string
		id   int
		n    int
	}{{"highest_total", 2, 182}, {"win_runs", 1, 20}, {"win_wickets", 3, 8}}
	for i, w := range want {
		if got[i]["kind"] != w.kind || got[i]["match_id"] != w.id || got[i]["n"] != w.n {
			t.Errorf("record %d = %v, want %v", i, got[i], w)
		}
	}

	// Nothing parses: no cards at all.
	if got := teamRecords([]recordMatch{{ID: 1, Result: "Won", Note: "Walkover"}, {ID: 2, Result: "Lost", OurScore: "0/0"}}); len(got) != 0 {
		t.Errorf("unparsable matches gave %v", got)
	}
	// A win by wickets only: the runs card is skipped.
	only := teamRecords([]recordMatch{{ID: 9, OurScore: "101/1", Result: "Won", Note: "X won by 9 wickets"}})
	if len(only) != 2 || only[1]["kind"] != "win_wickets" {
		t.Errorf("wickets-only = %v", only)
	}
}
