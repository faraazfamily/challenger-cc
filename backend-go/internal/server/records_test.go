package server

import "testing"

func TestHighestTotalLooksAtBothInnings(t *testing.T) {
	got := teamRecords([]recordMatch{
		{ID: 1, OurScore: "150-6 (20.0)", Result: "Lost"},
		{ID: 2, OurScore: "120-10 (30.0) & 190-4 (40.0)", Result: "Draw"},
	})
	if len(got) != 1 || got[0]["match_id"] != 2 || got[0]["n"] != 190 || got[0]["score"] != "190-4 (40.0)" {
		t.Fatalf("records = %+v", got)
	}
}
