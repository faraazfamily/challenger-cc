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
	want := []BattingRow{
		{"Asad", 6, 4, 1, 0, 1, false, "b Hamid", ""},
		{"Faraaz", 0, 2, 0, 0, 1, false, "c Hamid b Shaad", ""},
		{"Hamid", 0, 0, 0, 0, 1, true, "not out", ""},
	}
	if len(bat) != len(want) {
		t.Fatalf("batting = %+v", bat)
	}
	for i := range want {
		if bat[i] != want[i] {
			t.Fatalf("batting[%d] = %+v, want %+v", i, bat[i], want[i])
		}
	}
	if len(bowl) != 2 || bowl[0] != (BowlingRow{"Shaad", 1.0, 0, 14, 1, 1}) || bowl[1] != (BowlingRow{"Asad", 1.0, 0, 2, 2, 1}) {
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

func TestScorerAppMeta(t *testing.T) {
	meta := ExtractMeta(scorerApp)
	if meta.Date != "2026-11-16" || meta.Venue != "Eidgah" {
		t.Fatalf("date/venue = %q / %q", meta.Date, meta.Venue)
	}
	if meta.ResultNote != "Asad won by 20 runs" || meta.Tied || meta.Drawn {
		t.Fatalf("meta = %+v", meta)
	}
	// no ground typed in the scorer: the line ends at the date
	if m := ExtractMeta("A v/s B\nT20 · 20 overs · 2026-01-05\nA won the toss and opted to Bat first.\nMatch tied\nA 10-1 (2.0)\nBatsmanRB4s6sSR\n"); m.Date != "2026-01-05" || m.Venue != "" || !m.Tied || m.ResultNote != "Match tied" {
		t.Fatalf("meta = %+v", m)
	}
	// a date that is not a real day is ignored, and so is the ground after it
	if m := ExtractMeta("A v/s B\nT20 · 2026-13-45 · Somewhere\nBatsman\n"); m.Date != "" || m.Venue != "" {
		t.Fatalf("meta = %+v", m)
	}
}

func TestOldGluedTextHasNoMeta(t *testing.T) {
	res := ParseText(sample)
	if res.Meta != (Meta{}) {
		t.Fatalf("meta = %+v", res.Meta)
	}
	if len(res.SuggestedBatting) == 0 || res.SuggestedBatting[0].Name != "Raziullah" || res.SuggestedBatting[0].Innings != 1 || res.SuggestedBatting[0].NotOut {
		t.Fatalf("batting = %+v", res.SuggestedBatting)
	}
}

func TestGluedNotOut(t *testing.T) {
	rows := parseBattingChunk("Raziullahnot out10190152.63Faraazretired hurt26291289.66Asadb Hamid6410150.00")
	if len(rows) != 3 || !rows[0].NotOut || !rows[1].NotOut || rows[2].NotOut {
		t.Fatalf("rows = %+v", rows)
	}
}

// A two-innings match: each side's innings carries its own number, and a drawn match is a draw.
const testMatch = "Asad v/s Hamid\nTest · 2026-12-01 · Azad Maidan (Pitch 2)\nAsad won the toss and opted to Bat first.\nMatch drawn\n" +
	"1st innings\nAsad 20-1 (3.0)\nBatsmanRB4s6sSR\nAsad\nnot out\n 12 9 2 0 133.33\nFaraaz\nretired hurt\n 4 5 0 0 80.00\nExtras (4)b 0, lb 0, wd 4, nb 0, p 0\nTotal 20-1 (3.0)RR 6.67\nBowlerOMRWER\nHamid 2.0 0 12 1 6.00\n" +
	"1st innings\nHamid 15-2 (3.0)\nBatsmanRB4s6sSR\nHamid\nretired out\n 9 8 1 0 112.50\nExtras (0)b 0, lb 0, wd 0, nb 0, p 0\nTotal 15-2 (3.0)RR 5.00\nBowlerOMRWER\nAsad 1.4 0 7 2 4.20\n" +
	"2nd innings\nAsad 8-0 (1.0)\nBatsmanRB4s6sSR\nAsad\nlbw b Hamid\n 8 6 2 0 133.33\nExtras (0)b 0, lb 0, wd 0, nb 0, p 0\nTotal 8-0 (1.0)RR 8.00\nBowlerOMRWER\nHamid 1.0 0 8 1 8.00\n"

func TestTwoInningsMatch(t *testing.T) {
	res := ParseText(testMatch)
	if !res.Meta.Drawn || res.Meta.Venue != "Azad Maidan (Pitch 2)" || res.Meta.Date != "2026-12-01" || res.Fixture.Winner != "" {
		t.Fatalf("meta = %+v fixture = %+v", res.Meta, res.Fixture)
	}
	if res.Fixture.ScoreA != "20-1 (3.0) & 8-0 (1.0)" || res.Fixture.ScoreB != "15-2 (3.0)" {
		t.Fatalf("scores = %q / %q", res.Fixture.ScoreA, res.Fixture.ScoreB)
	}
	bat := res.SuggestedBatting
	if len(bat) != 4 {
		t.Fatalf("batting = %+v", bat)
	}
	if bat[0].Innings != 1 || !bat[0].NotOut || !bat[1].NotOut || bat[2].NotOut || bat[2].Innings != 1 {
		t.Fatalf("1st innings = %+v", bat[:3])
	}
	if bat[3].Name != "Asad" || bat[3].Innings != 2 || bat[3].NotOut || bat[3].HowOut != "lbw b Hamid" {
		t.Fatalf("2nd innings = %+v", bat[3])
	}
	bowl := res.SuggestedBowling
	if len(bowl) != 3 || bowl[0].Innings != 1 || bowl[1].Innings != 1 || bowl[2].Innings != 2 || bowl[2].Name != "Hamid" {
		t.Fatalf("bowling = %+v", bowl)
	}
}

func TestHandPickedWinner(t *testing.T) {
	fix := ExtractFixture("Asad v/s Hamid\nT20 · 20 overs · 2026-01-05\nAsad won the toss and opted to Bat first.\nHamid won\nAsad 10-1 (2.0)\nBatsmanRB4s6sSR\n")
	if fix.Winner != "Hamid" {
		t.Fatalf("winner = %q", fix.Winner)
	}
}

// Glued text: a caught, stumped or lbw batsman must not lose his name to the dismissal.
func TestGluedCaughtKeepsTheName(t *testing.T) {
	rows := parseBattingChunk("Gausb Raziullah02000.00Farhanc Ubaidullah b Salman2100020.00Kamranst Hamid b Shaad4410100.00Sahillbw b Shaad3110027.27Faraazb Hamid26291289.66")
	want := []BattingRow{
		{Name: "Gaus", Runs: 0, BallsFaced: 2, HowOut: "b Raziullah"},
		{Name: "Farhan", Runs: 2, BallsFaced: 10, HowOut: "c Ubaidullah b Salman", GluedName: "Farhanc Ubaidullah"},
		{Name: "Kamran", Runs: 4, BallsFaced: 4, Fours: 1, HowOut: "st Hamid b Shaad", GluedName: "Kamranst Hamid"},
		{Name: "Sahil", Runs: 3, BallsFaced: 11, HowOut: "lbw b Shaad"},
		{Name: "Faraaz", Runs: 26, BallsFaced: 29, Fours: 1, Sixes: 2, HowOut: "b Hamid"},
	}
	if len(rows) != len(want) {
		t.Fatalf("rows = %+v", rows)
	}
	for i := range want {
		if rows[i] != want[i] {
			t.Fatalf("row %d = %+v, want %+v", i, rows[i], want[i])
		}
	}
}

// "Marc Khan b Salman" reads the same as "Mar, caught Khan, bowled Salman": the squad decides.
func TestSquadDecidesAGluedName(t *testing.T) {
	rows := parseBattingChunk("Marc Khanb Salman2100020.00Farhanc Ubaidullah b Salman2100020.00Sahil Khanlbw b Shaad3110027.27")
	if len(rows) != 3 {
		t.Fatalf("rows = %+v", rows)
	}
	squad := []string{"Marc Khan", "Farhan", "Sahil Khan"}
	if name, how, ok := SquadBatsman(rows[0], squad); !ok || name != "Marc Khan" || how != "b Salman" {
		t.Fatalf("Marc Khan = %q %q %v", name, how, ok)
	}
	if name, how, ok := SquadBatsman(rows[1], squad); !ok || name != "Farhan" || how != "c Ubaidullah b Salman" {
		t.Fatalf("Farhan = %q %q %v", name, how, ok)
	}
	if name, how, ok := SquadBatsman(rows[2], squad); !ok || name != "Sahil Khan" || how != "lbw b Shaad" {
		t.Fatalf("Sahil Khan = %q %q %v", name, how, ok)
	}
	if _, _, ok := SquadBatsman(rows[0], []string{"Khan"}); ok {
		t.Fatal("nobody on this squad")
	}
}

// A page break inside a batting table puts the page footer between two batsmen.
func TestPageFooterIsNotABatsman(t *testing.T) {
	bat, _ := parseLineFormat("BatsmanRB4s6sSR\nAsad\nb Hamid\n 6 4 1 0 150.00\nChallengers Scorer  -  page 1 of 2\nFaraaz\nnot out\n 10 2 0 0 500.00\nExtras (0)\n")
	if len(bat) != 2 || bat[1].Name != "Faraaz" || !bat[1].NotOut || bat[1].Runs != 10 {
		t.Fatalf("batting = %+v", bat)
	}
}

func TestMetaIsNotFooled(t *testing.T) {
	// a time after the date is not a ground
	if m := ExtractMeta("Match Summary\nDate: 2026-11-16 09:30 AM\nGround: Eidgah\n"); m.Date != "2026-11-16" || m.Venue != "" {
		t.Fatalf("meta = %+v", m)
	}
	if m := ExtractMeta("A v/s B\nT20 · 20 overs · 2026-01-05 · (Old) Ground\nBatsman\n"); m.Venue != "(Old) Ground" {
		t.Fatalf("venue = %q", m.Venue)
	}
	// a typed note that mentions a tie is not a tie
	if m := ExtractMeta("A v/s B\nT20 · 2026-01-05\nMatch tied, Hamid won the super over\nBatsman\n"); m.Tied {
		t.Fatalf("meta = %+v", m)
	}
}
