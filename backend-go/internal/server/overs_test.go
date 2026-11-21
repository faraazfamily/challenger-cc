package server

import "testing"

func TestOversNotation(t *testing.T) {
	cases := []struct {
		o     float64
		balls int
	}{{0, 0}, {0.1, 1}, {0.5, 5}, {1, 6}, {8.5, 53}, {20, 120}, {3.4, 22}}
	for _, c := range cases {
		if got := oversToBalls(c.o); got != c.balls {
			t.Errorf("oversToBalls(%v) = %d, want %d", c.o, got, c.balls)
		}
		if got := ballsToOvers(c.balls); got != c.o {
			t.Errorf("ballsToOvers(%d) = %v, want %v", c.balls, got, c.o)
		}
	}
	if got := addOvers(3.4, 2.4); got != 6.2 {
		t.Errorf("addOvers(3.4, 2.4) = %v, want 6.2", got)
	}
	if got := addOvers(0.5, 0.5); got != 1.4 {
		t.Errorf("addOvers(0.5, 0.5) = %v, want 1.4", got)
	}
}
