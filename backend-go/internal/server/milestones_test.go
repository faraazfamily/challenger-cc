package server

import "testing"

func totals(id int, name string, runs, wickets, sixes, prevRuns, prevWickets, prevSixes int) playerTotals {
	return playerTotals{ID: id, Name: name,
		Now:  map[string]int{"runs": runs, "wickets": wickets, "sixes": sixes},
		Prev: map[string]int{"runs": prevRuns, "wickets": prevWickets, "sixes": prevSixes}}
}

func TestNextStep(t *testing.T) {
	steps := []int{50, 100, 250}
	for _, c := range []struct {
		current, want int
		ok            bool
	}{{0, 50, true}, {49, 50, true}, {50, 100, true}, {227, 250, true}, {250, 0, false}, {900, 0, false}} {
		got, ok := nextStep(steps, c.current)
		if got != c.want || ok != c.ok {
			t.Errorf("nextStep(%d) = %d, %v; want %d, %v", c.current, got, ok, c.want, c.ok)
		}
	}
}

func TestCrossedStep(t *testing.T) {
	steps := []int{50, 100, 250}
	for _, c := range []struct{ prev, now, want int }{
		{40, 49, 0},   // nothing crossed
		{49, 50, 50},  // landing exactly on it counts
		{50, 60, 0},   // already had it before
		{0, 120, 100}, // two crossed at once: only the bigger one
		{240, 400, 250},
		{260, 400, 0},
	} {
		if got := crossedStep(steps, c.prev, c.now); got != c.want {
			t.Errorf("crossedStep(%d -> %d) = %d, want %d", c.prev, c.now, got, c.want)
		}
	}
}

func TestBuildMilestones(t *testing.T) {
	up, reached := buildMilestones([]playerTotals{
		totals(1, "Asad", 227, 3, 2, 227, 3, 2),       // 227/250 runs beats 3/5 wickets and 2/10 sixes
		totals(2, "Bilal", 30, 9, 0, 30, 4, 0),        // 9/10 wickets; crossed 5 wickets
		totals(3, "Chirag", 0, 0, 0, 0, 0, 0),         // nothing started: no line
		totals(4, "Dev", 3000, 120, 60, 1900, 99, 49), // past every step; crossed 2000, 100, 50
	})
	if len(up) != 2 {
		t.Fatalf("upcoming = %+v, want 2 lines", up)
	}
	if up[0].Name != "Asad" || up[0].Kind != "runs" || up[0].Target != 250 || up[0].Need != 23 || up[0].Current != 227 {
		t.Errorf("first upcoming = %+v", up[0])
	}
	if up[1].Name != "Bilal" || up[1].Kind != "wickets" || up[1].Target != 10 || up[1].Need != 1 {
		t.Errorf("second upcoming = %+v", up[1])
	}
	want := []reachedMilestone{
		{ID: 4, Name: "Dev", Kind: "runs", Target: 2000},
		{ID: 4, Name: "Dev", Kind: "wickets", Target: 100},
		{ID: 2, Name: "Bilal", Kind: "wickets", Target: 5},
		{ID: 4, Name: "Dev", Kind: "sixes", Target: 50},
	}
	if len(reached) != len(want) {
		t.Fatalf("reached = %+v, want %+v", reached, want)
	}
	for i := range want {
		if reached[i] != want[i] {
			t.Errorf("reached[%d] = %+v, want %+v", i, reached[i], want[i])
		}
	}
}

func TestBuildMilestonesLimitsAndEmpty(t *testing.T) {
	up, reached := buildMilestones(nil)
	if up == nil || reached == nil || len(up) != 0 || len(reached) != 0 {
		t.Errorf("empty squad should give two empty (non-nil) lists, got %v %v", up, reached)
	}

	many := []playerTotals{}
	for i := 0; i < 9; i++ {
		many = append(many, totals(i+1, string(rune('A'+i)), 40+i, 0, 0, 0, 0, 0)) // 40..48 of 50
	}
	up, reached = buildMilestones(many)
	if len(up) != maxUpcomingMilestones {
		t.Fatalf("upcoming has %d lines, want %d", len(up), maxUpcomingMilestones)
	}
	for i := 1; i < len(up); i++ {
		if up[i-1].Need > up[i].Need {
			t.Errorf("upcoming not closest first: %+v", up)
		}
	}
	if up[0].Need != 2 {
		t.Errorf("closest should need 2, got %+v", up[0])
	}
	if len(reached) != 0 {
		t.Errorf("nobody crossed 50, got %+v", reached)
	}
}
