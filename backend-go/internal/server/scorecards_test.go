package server

import (
	"testing"

	"challenger-cc-backend/internal/pdfparser"
)

const twoInnings = "Asad v/s Hamid\nTest · 2026-12-01 · Azad Maidan\nAsad won the toss and opted to Bat first.\nMatch drawn\n" +
	"1st innings\nAsad 20-1 (3.0)\nBatsmanRB4s6sSR\nAsad\nnot out\n 12 9 2 0 133.33\nExtras (4)b 0, lb 0, wd 4, nb 0, p 0\nTotal 20-1 (3.0)RR 6.67\nBowlerOMRWER\nHamid 2.0 0 12 1 6.00\n" +
	"1st innings\nHamid 15-2 (3.0)\nBatsmanRB4s6sSR\nHamid\nb Asad\n 9 8 1 0 112.50\nExtras (0)b 0, lb 0, wd 0, nb 0, p 0\nTotal 15-2 (3.0)RR 5.00\nBowlerOMRWER\nAsad 1.4 0 7 2 4.20\n" +
	"2nd innings\nAsad 8-1 (1.0)\nBatsmanRB4s6sSR\nAsad\nlbw b Hamid\n 8 6 2 0 133.33\nExtras (0)b 0, lb 0, wd 0, nb 0, p 0\nTotal 8-1 (1.0)RR 8.00\nBowlerOMRWER\nHamid 1.0 0 8 1 8.00\n" +
	"2nd innings\nHamid 5-0 (1.0)\nBatsmanRB4s6sSR\nHamid\nnot out\n 5 6 1 0 83.33\nExtras (0)b 0, lb 0, wd 0, nb 0, p 0\nTotal 5-0 (1.0)RR 5.00\nBowlerOMRWER\nAsad 0.4 0 5 0 7.50\n"

func TestSquadRowsKeepInningsAndNotOut(t *testing.T) {
	res := pdfparser.ParseText(twoInnings)
	bat, bowl := squadRows(res, []string{"Asad"}, map[string]int{"asad": 7})
	if len(bat) != 2 || len(bowl) != 2 {
		t.Fatalf("rows = %+v / %+v", bat, bowl)
	}
	if bat[0].Innings != 1 || bat[0].IsOut || bat[0].Dismissal != "Not Out" || bat[0].Runs != 12 {
		t.Fatalf("1st innings = %+v", bat[0])
	}
	if bat[1].Innings != 2 || !bat[1].IsOut || bat[1].Dismissal != "lbw b Hamid" || bat[1].Runs != 8 {
		t.Fatalf("2nd innings = %+v", bat[1])
	}
	if bowl[0].Innings != 1 || bowl[0].Overs != 1.4 || bowl[1].Innings != 2 || bowl[1].Overs != 0.4 {
		t.Fatalf("bowling = %+v", bowl)
	}
	if got := resultFor(res, "Asad", "Hamid"); got != "Draw" {
		t.Fatalf("result = %q", got)
	}
}

// What an older import saved for the same scorecard: one row per player, both innings added
// together, everyone out. A re-read may replace exactly that, and nothing that was changed since.
func TestRereadOnlyReplacesUntouchedRows(t *testing.T) {
	res := pdfparser.ParseText(twoInnings)
	bat, bowl := squadRows(res, []string{"Asad"}, map[string]int{"asad": 7})
	oldBat := []battingStat{{PlayerID: 7, Innings: 1, Runs: 20, Balls: 15, Fours: 4, Sixes: 0, IsOut: true}}
	oldBowl := []bowlingStat{{PlayerID: 7, Innings: 1, Overs: 2.2, Maidens: 0, RunsConceded: 12, Wickets: 2}}
	if sameRows(oldBat, bat) || sameBowlRows(oldBowl, bowl) {
		t.Fatal("old rows are not yet what the scorecard says")
	}
	if !sameTotals(oldBat, bat) || !sameBowlTotals(oldBowl, bowl) {
		t.Fatal("old rows add up to the scorecard, so they may be replaced")
	}
	if !sameRows(bat, bat) || !sameBowlRows(bowl, bowl) {
		t.Fatal("a second re-read finds nothing to change")
	}
	edited := []battingStat{{PlayerID: 7, Innings: 1, Runs: 25, Balls: 15, Fours: 4, Sixes: 0, IsOut: true}}
	if sameTotals(edited, bat) {
		t.Fatal("rows somebody changed must be left alone")
	}
	other := []battingStat{{PlayerID: 9, Innings: 1, Runs: 20, Balls: 15, Fours: 4, Sixes: 0, IsOut: true}}
	if sameTotals(other, bat) {
		t.Fatal("rows of another player must be left alone")
	}
}

func TestResultFor(t *testing.T) {
	tied := pdfparser.ParseText("Asad v/s Hamid\nT20 · 20 overs · 2026-01-05\nAsad won the toss and opted to Bat first.\nMatch tied\nAsad 10-1 (2.0)\nBatsmanRB4s6sSR\n")
	if got := resultFor(tied, "Asad", "Hamid"); got != "Tied" {
		t.Fatalf("tie = %q", got)
	}
	won := pdfparser.ParseText("Asad v/s Hamid\nAsad won by 20 runs\nBatsmanRB4s6sSR\n")
	if resultFor(won, "Asad", "Hamid") != "Won" || resultFor(won, "Hamid", "Asad") != "Lost" {
		t.Fatal("win / loss")
	}
	if got := resultFor(pdfparser.ParseText("Asad v/s Hamid\nBatsmanRB4s6sSR\n"), "Asad", "Hamid"); got != "No Result" {
		t.Fatalf("unfinished = %q", got)
	}
}
