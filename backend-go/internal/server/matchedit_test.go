package server

import (
	"encoding/json"
	"strings"
	"testing"

	"challenger-cc-backend/internal/pdfparser"
)

func patch(t *testing.T, body string) map[string]json.RawMessage {
	t.Helper()
	var m map[string]json.RawMessage
	if err := json.Unmarshal([]byte(body), &m); err != nil {
		t.Fatal(err)
	}
	return m
}

func savedForTest() matchFields {
	tid := 4
	return matchFields{
		TournamentID: &tid, Opponent: "Hamid", MatchDate: "2026-12-01", Venue: "Azad Maidan",
		OurScore: "120-4 (20.0)", OpponentScore: "118-9 (20.0)", Result: "Won", ResultNote: "Asad won by 2 runs", MatchTime: "16:30",
	}
}

// The scorecard tab sends only the tournament: everything else must stay as it was saved.
func TestPatchWithOnlyTournamentKeepsTheRest(t *testing.T) {
	got, msg := applyMatchPatch(savedForTest(), patch(t, `{"tournament_id": 9}`))
	if msg != "" {
		t.Fatal(msg)
	}
	want := savedForTest()
	if got.TournamentID == nil || *got.TournamentID != 9 {
		t.Fatalf("tournament = %v", got.TournamentID)
	}
	got.TournamentID, want.TournamentID = nil, nil
	if got != want {
		t.Fatalf("other fields changed:\n got %+v\nwant %+v", got, want)
	}
}

// An older page still sends the whole match without result_note and match_time: those two stay.
func TestPatchFromOldPageKeepsNoteAndTime(t *testing.T) {
	got, msg := applyMatchPatch(savedForTest(), patch(t,
		`{"opponent":"Hamid","match_date":"2026-12-01","our_score":"","opponent_score":"","result":"Won","tournament_id":2,"venue":""}`))
	if msg != "" {
		t.Fatal(msg)
	}
	if got.ResultNote != "Asad won by 2 runs" || got.MatchTime != "16:30" {
		t.Fatalf("note/time wiped: %+v", got)
	}
	if got.Venue != "" || got.OurScore != "" || *got.TournamentID != 2 {
		t.Fatalf("sent fields not applied: %+v", got)
	}
}

func TestPatchEmptiesAndTidies(t *testing.T) {
	got, msg := applyMatchPatch(savedForTest(), patch(t,
		`{"tournament_id": null, "result_note": null, "match_time": "9:05", "opponent": "  Salman  ", "result": "Draw"}`))
	if msg != "" {
		t.Fatal(msg)
	}
	if got.TournamentID != nil || got.ResultNote != "" || got.MatchTime != "09:05" || got.Opponent != "Salman" || got.Result != "Draw" {
		t.Fatalf("got %+v", got)
	}
	for _, friendly := range []string{`{"tournament_id": 0}`, `{"tournament_id": ""}`} {
		if got, msg := applyMatchPatch(savedForTest(), patch(t, friendly)); msg != "" || got.TournamentID != nil {
			t.Fatalf("%s: %v %q", friendly, got.TournamentID, msg)
		}
	}
	if got, msg := applyMatchPatch(savedForTest(), patch(t, `{"tournament_id": "7"}`)); msg != "" || *got.TournamentID != 7 {
		t.Fatalf("typed id: %v %q", got.TournamentID, msg)
	}
}

func TestPatchRejects(t *testing.T) {
	cases := map[string]string{
		`{"opponent": "  "}`:           "Enter the opponent's name.",
		`{"match_date": "01-12-2026"}`: "Enter the match date.",
		`{"match_date": ""}`:           "Enter the match date.",
		`{"result": "Win"}`:            "Pick a valid result.",
		`{"match_time": "25:00"}`:      "Time must be on the 24-hour clock, like 16:30.",
		`{"match_time": "4pm"}`:        "Time must be on the 24-hour clock, like 16:30.",
		`{"result": "Upcoming"}`:       "A played match cannot be changed back to upcoming.",
		`{"opponent": 5}`:              "Invalid request body",
		`{"tournament_id": "abc"}`:     "Invalid request body",
	}
	for body, want := range cases {
		got, msg := applyMatchPatch(savedForTest(), patch(t, body))
		if msg != want {
			t.Errorf("%s: message %q, want %q", body, msg, want)
		}
		if got != savedForTest() && (got.TournamentID == nil || *got.TournamentID != 4) {
			t.Errorf("%s: a rejected request changed the match", body)
		}
	}
	// a fixture stays a fixture, and gets its result
	fixture := matchFields{Opponent: "Hamid", MatchDate: "2026-12-30", Result: "Upcoming"}
	if _, msg := applyMatchPatch(fixture, patch(t, `{"match_time": "07:00", "venue": "Eidgah"}`)); msg != "" {
		t.Fatal(msg)
	}
	if got, msg := applyMatchPatch(fixture, patch(t, `{"result": "Lost"}`)); msg != "" || got.Result != "Lost" {
		t.Fatalf("%+v %q", got, msg)
	}
}

func TestCleanMatchTime(t *testing.T) {
	for in, want := range map[string]string{"": "", " 16:30 ": "16:30", "0:00": "00:00", "23:59": "23:59", "7:05": "07:05"} {
		if got, ok := cleanMatchTime(in); !ok || got != want {
			t.Errorf("%q = %q, %v", in, got, ok)
		}
	}
	for _, bad := range []string{"24:00", "12:60", "12", "12:5", "ab:cd", "12:30:00", "-1:00"} {
		if _, ok := cleanMatchTime(bad); ok {
			t.Errorf("%q accepted", bad)
		}
	}
}

func TestValidOvers(t *testing.T) {
	for _, o := range []float64{0, 0.1, 0.5, 3.4, 4, 19.5, 20, 8.3} {
		if !validOvers(o) {
			t.Errorf("%v rejected", o)
		}
	}
	for _, o := range []float64{0.6, 3.7, 3.9, 3.45, 2.25} {
		if validOvers(o) {
			t.Errorf("%v accepted", o)
		}
	}
}

func TestCheckStats(t *testing.T) {
	known := map[int]bool{1: true, 2: true}
	no := false
	ok := saveStatsRequest{
		Batting: []battingStatInput{
			{PlayerID: 1, Runs: 30, BallsFaced: 20, Fours: 3, Sixes: 1, IsOut: &no, DismissalType: strings.Repeat("x", 80)},
			{PlayerID: 1, Runs: 5, BallsFaced: 9, InningsNo: 2}, // same player, the other innings
			{PlayerID: 2},
		},
		Bowling: []bowlingStatInput{{PlayerID: 1, Overs: 3.4, RunsConceded: 20, Wickets: 2}, {PlayerID: 1, Overs: 2, InningsNo: 2}},
	}
	if msg := checkStats(&ok, known); msg != "" {
		t.Fatal(msg)
	}
	if ok.Batting[0].InningsNo != 1 || ok.Batting[1].InningsNo != 2 || ok.Bowling[0].InningsNo != 1 {
		t.Fatalf("innings defaults: %+v", ok)
	}
	if len([]rune(ok.Batting[0].DismissalType)) != 50 {
		t.Fatalf("dismissal not cut to the column: %d", len(ok.Batting[0].DismissalType))
	}
	if msg := checkStats(&saveStatsRequest{}, known); msg != "" {
		t.Fatalf("an empty scorecard must be allowed: %q", msg)
	}

	bad := []struct {
		req  saveStatsRequest
		want string
	}{
		{saveStatsRequest{Batting: []battingStatInput{{PlayerID: 0}}}, "Pick a player for every batting and bowling row."},
		{saveStatsRequest{Bowling: []bowlingStatInput{{PlayerID: 0}}}, "Pick a player for every batting and bowling row."},
		{saveStatsRequest{Batting: []battingStatInput{{PlayerID: 9}}}, "One of the players is not on the squad any more."},
		{saveStatsRequest{Bowling: []bowlingStatInput{{PlayerID: 9}}}, "One of the players is not on the squad any more."},
		{saveStatsRequest{Batting: []battingStatInput{{PlayerID: 1, InningsNo: 3}}}, "Innings must be 1 or 2."},
		{saveStatsRequest{Bowling: []bowlingStatInput{{PlayerID: 1, InningsNo: -1}}}, "Innings must be 1 or 2."},
		{saveStatsRequest{Batting: []battingStatInput{{PlayerID: 1, Runs: -1}}}, "Numbers cannot be negative."},
		{saveStatsRequest{Batting: []battingStatInput{{PlayerID: 1, Sixes: -2}}}, "Numbers cannot be negative."},
		{saveStatsRequest{Bowling: []bowlingStatInput{{PlayerID: 1, Overs: -1}}}, "Numbers cannot be negative."},
		{saveStatsRequest{Bowling: []bowlingStatInput{{PlayerID: 1, Wickets: -1}}}, "Numbers cannot be negative."},
		{saveStatsRequest{Batting: []battingStatInput{{PlayerID: 1, Runs: 10000}}}, "One of the numbers is too large."},
		{saveStatsRequest{Bowling: []bowlingStatInput{{PlayerID: 1, Overs: 1000}}}, "One of the numbers is too large."},
		{saveStatsRequest{Bowling: []bowlingStatInput{{PlayerID: 1, Overs: 3.6}}}, "Overs: the part after the dot is balls, 0 to 5 (3.4 is 3 overs and 4 balls)."},
		{saveStatsRequest{Batting: []battingStatInput{{PlayerID: 1}, {PlayerID: 2}, {PlayerID: 1, InningsNo: 1}}}, "A player is listed twice in the batting of the same innings."},
		{saveStatsRequest{Bowling: []bowlingStatInput{{PlayerID: 2, InningsNo: 2}, {PlayerID: 2, InningsNo: 2}}}, "A player is listed twice in the bowling of the same innings."},
	}
	for i, c := range bad {
		if got := checkStats(&c.req, known); got != c.want {
			t.Errorf("case %d: %q, want %q", i, got, c.want)
		}
	}
}

// The import saves Asad (on the squad) and must report Hamid's lines instead of dropping them.
func TestUnmatchedRows(t *testing.T) {
	res := pdfparser.ParseText(twoInnings)
	rows := unmatchedRows(res, []string{"Asad"})
	if len(rows) != 4 {
		t.Fatalf("rows = %+v", rows)
	}
	bat := rows[0]
	if bat["kind"] != "batting" || bat["name"] != "Hamid" || bat["innings"] != 1 || bat["runs"] != 9 || bat["balls"] != 8 ||
		bat["fours"] != 1 || bat["not_out"] != false || bat["dismissal"] != "b Asad" {
		t.Fatalf("1st innings batting = %+v", bat)
	}
	if rows[1]["innings"] != 2 || rows[1]["not_out"] != true || rows[1]["dismissal"] != "Not Out" {
		t.Fatalf("2nd innings batting = %+v", rows[1])
	}
	bowl := rows[2]
	if bowl["kind"] != "bowling" || bowl["name"] != "Hamid" || bowl["innings"] != 1 || bowl["overs"] != 2.0 || bowl["runs_conceded"] != 12 || bowl["wickets"] != 1 {
		t.Fatalf("bowling = %+v", bowl)
	}
	// every line is either saved or reported, none is lost and none is in both
	saved, savedBowl := squadRows(res, []string{"Asad"}, map[string]int{"asad": 7})
	if len(saved)+len(savedBowl)+len(rows) != len(res.SuggestedBatting)+len(res.SuggestedBowling) {
		t.Fatalf("saved %d+%d, unmatched %d, scorecard %d+%d", len(saved), len(savedBowl), len(rows), len(res.SuggestedBatting), len(res.SuggestedBowling))
	}
	if all := unmatchedRows(res, []string{"Asad", "hamid"}); len(all) != 0 {
		t.Fatalf("everyone is on the squad, got %+v", all)
	}
}
