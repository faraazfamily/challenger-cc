package pdfparser

import "testing"

const sample = `Ubaidullah v/s AsadAsad need 0 runs to win.Ubaidullah50-10 (11.8)BatsmanRB4s6sSRRaziullahb Sahil10190152.63Faraazb Hamid26291289.66Extras(26)Total50-10 (11.8)BowlerOMRWERAsad3.00822.67Fall of wicketsAsad50-6 (10.3)BatsmanRB4s6sSRAbuzaidb Shaad180012.50`

func TestExtractFixture(t *testing.T) {
	fix := ExtractFixture(sample)
	if fix.SideA != "Ubaidullah" || fix.SideB != "Asad" {
		t.Fatalf("sides = %q v %q", fix.SideA, fix.SideB)
	}
	if fix.ScoreA != "50-10 (11.8)" || fix.ScoreB != "50-6 (10.3)" {
		t.Fatalf("scores = %q / %q", fix.ScoreA, fix.ScoreB)
	}
	if fix.Winner != "Asad" {
		t.Fatalf("winner = %q", fix.Winner)
	}
}

func TestSquadNameDoesNotMatchSubstring(t *testing.T) {
	squad := []string{"Asad", "Faraaz"}
	if _, ok := SquadName("Abuzaid", squad); ok {
		t.Fatal("Abuzaid must not match Asad")
	}
	got, ok := SquadName("faraaz", squad)
	if !ok || got != "Faraaz" {
		t.Fatalf("faraaz match = %q %v", got, ok)
	}
}

func TestOurSide(t *testing.T) {
	fix := ExtractFixture(sample)
	ours, opp, ok := OurSide(fix, []string{"Faraaz", "Asad"})
	if !ok || ours != "Asad" || opp != "Ubaidullah" {
		t.Fatalf("ours=%q opp=%q ok=%v", ours, opp, ok)
	}
}

func TestExtractFixtureMissingVersus(t *testing.T) {
	fix := ExtractFixture("no teams here")
	if _, _, ok := OurSide(fix, []string{"Asad"}); ok {
		t.Fatal("expected no fixture")
	}
}

// Text as read from a Challengers Scorer PDF (scorer/src/pdf.js): one row per line.
const scorerApp = "Asad v/s Ubaidullah\nCustom · 2 overs · 2026-11-16 · Eidgah\nAsad won the toss and opted to Bat first.\nAsad won by 20 runs\nAsad 23-2 (2.0)\nBatsmanRB4s6sSR\nAsad\nb Hamid\n 6 4 1 0 150.00\nFaraaz\nc Hamid b Shaad\n 0 2 0 0 0.00\nExtras (1)b 0, lb 0, wd 1, nb 0, p 0\nTotal 23-2 (2.0)RR 11.50\nBowlerOMRWER\nShaad 1.0 0 14 1 14.00\nFall of wickets\n6/1 (Faraaz, 0.4)\nUbaidullah 3-3 (1.2)\nBatsmanRB4s6sSR\nHamid\nnot out\n 0 0 0 0 0.00\nExtras (0)b 0, lb 0, wd 0, nb 0, p 0\nTotal 3-3 (1.2)RR 2.25\nBowlerOMRWER\nAsad 1.0 0 2 2 2.00\n"

func TestScorerAppPDFText(t *testing.T) {
	fix := ExtractFixture(scorerApp)
	if fix.SideA != "Asad" || fix.SideB != "Ubaidullah" || fix.ScoreA != "23-2 (2.0)" || fix.ScoreB != "3-3 (1.2)" {
		t.Fatalf("fixture = %+v", fix)
	}
	if fix.Winner != "Asad" {
		t.Fatalf("winner = %q (a side that defended a total)", fix.Winner)
	}
	bat, bowl := parseLineFormat(scorerApp)
	want := []BattingRow{{"Asad", 6, 4, 1, 0}, {"Faraaz", 0, 2, 0, 0}, {"Hamid", 0, 0, 0, 0}}
	if len(bat) != len(want) {
		t.Fatalf("batting = %+v", bat)
	}
	for i := range want {
		if bat[i] != want[i] {
			t.Fatalf("batting[%d] = %+v, want %+v", i, bat[i], want[i])
		}
	}
	if len(bowl) != 2 || bowl[0] != (BowlingRow{"Shaad", 1.0, 0, 14, 1}) || bowl[1] != (BowlingRow{"Asad", 1.0, 0, 2, 2}) {
		t.Fatalf("bowling = %+v", bowl)
	}
}

func TestChaseWinStillWins(t *testing.T) {
	// "won the toss" must not be read as the result
	fix := ExtractFixture("Asad v/s Hamid\nAsad won the toss and opted to Bat first.\nHamid won by 3 wickets\n")
	if fix.Winner != "Hamid" {
		t.Fatalf("winner = %q", fix.Winner)
	}
}
