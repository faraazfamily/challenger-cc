package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestTTParseScore(t *testing.T) {
	good := []struct {
		line          string
		runs, balls   int
		innings       int
		allOut        bool
		quota20Charge int // balls charged for run rate in a 20-over game
	}{
		{"120-4 (20.0)", 120, 120, 1, false, 120},
		{"120/4 (20)", 120, 120, 1, false, 120},
		{" 87-10 (15.3) ", 87, 93, 1, true, 120},
		{"87 all out (15.3)", 87, 93, 1, true, 120},
		{"87 AO (15.3 ov)", 87, 93, 1, true, 120},
		{"121-3 (17.4)", 121, 106, 1, false, 106},
		{"0-0 (0.1)", 0, 1, 1, false, 1},
		{"45 (6.2)", 45, 38, 1, false, 38}, // no wickets written: not taken as all out
		{"95-10 (30.2) & 140-6 (41.0)", 235, 428, 2, false, 428},
		{"95-10 (30.2) & 80-10 (22.5)", 175, 319, 2, true, 319}, // two innings: never the quota
		{"250-10 (20.0)", 250, 120, 1, true, 120},
	}
	for _, c := range good {
		sc, ok := ttParseScore(c.line)
		if !ok {
			t.Errorf("ttParseScore(%q) not read", c.line)
			continue
		}
		if sc.Runs != c.runs || sc.Balls != c.balls || sc.Innings != c.innings || sc.AllOut != c.allOut {
			t.Errorf("ttParseScore(%q) = %+v, want runs %d balls %d innings %d allOut %v", c.line, sc, c.runs, c.balls, c.innings, c.allOut)
		}
		if got := ttRateBalls(sc, 20); got != c.quota20Charge {
			t.Errorf("ttRateBalls(%q, 20) = %d, want %d", c.line, got, c.quota20Charge)
		}
		if got := ttRateBalls(sc, 0); got != c.balls {
			t.Errorf("ttRateBalls(%q, no limit) = %d, want the balls faced %d", c.line, got, c.balls)
		}
	}
	bad := []string{
		"", "   ", "120-4", "120", "abc", "120-4 (20.7)", "120-4 (19.6)", "120-4 (0.0)",
		"120-4 (20.0) &", "120-4 (20.0) & ?", "-4 (20.0)", "120-4 (20.0) extra", "12345-4 (20.0)", "120-4 (20.12)",
		"DNB", "120-4 [20.0]", "1e3-4 (20.0)",
	}
	for _, line := range bad {
		if sc, ok := ttParseScore(line); ok {
			t.Errorf("ttParseScore(%q) read as %+v", line, sc)
		}
	}
}

func TestTTRateBallsLongerThanQuota(t *testing.T) {
	// all out after more overs than the limit says (a wrong limit): the balls faced stay
	sc, _ := ttParseScore("150-10 (24.3)")
	if got := ttRateBalls(sc, 20); got != 147 {
		t.Errorf("got %d, want 147", got)
	}
}

func TestTTNRR(t *testing.T) {
	// 300 runs in 40 overs, 280 conceded in 40 overs: 7.5 - 7.0
	if got := ttNRR(300, 240, 280, 240); got != 0.5 {
		t.Errorf("nrr = %v, want 0.5", got)
	}
	// overs are balls / 6: 100 off 19.4 (118 balls) is 5.0847..., not 100 / 19.4
	if got := ttNRR(100, 118, 0, 0); got != 5.085 {
		t.Errorf("nrr = %v, want 5.085", got)
	}
	if got := ttNRR(0, 0, 0, 0); got != 0 {
		t.Errorf("nrr of nothing = %v", got)
	}
	if got := ttNRR(100, 120, 130, 120); got != -1.5 {
		t.Errorf("nrr = %v, want -1.5", got)
	}
	for balls, want := range map[int]string{0: "0.0", 5: "0.5", 6: "1.0", 118: "19.4", 230: "38.2"} {
		if got := ttOversText(balls); got != want {
			t.Errorf("ttOversText(%d) = %q, want %q", balls, got, want)
		}
	}
	for v, want := range map[float64]string{0: "+0.000", 1.5: "+1.500", -0.25: "-0.250", 5.085: "+5.085"} {
		if got := ttNRRText(v); got != want {
			t.Errorf("ttNRRText(%v) = %q, want %q", v, got, want)
		}
	}
	negZero := ttNRR(0, 0, 0, 0) * -1
	if got := ttNRRText(negZero); got != "+0.000" {
		t.Errorf("ttNRRText(-0) = %q", got)
	}
}

func TestTTTeamNameMatching(t *testing.T) {
	teams := []ttTeam{
		{ID: 0, Name: "The Challengers", Club: true},
		{ID: 4, Name: "Royal Strikers", Aliases: []ttAlias{{ID: 1, Name: "Royal Strikers CC"}, {ID: 2, Name: "RS"}}},
		{ID: 9, Name: "Lions XI"},
	}
	hits := map[string]int{
		"Royal Strikers": 4, "royal strikers": 4, "  ROYAL   strikers ": 4, "royal strikers cc": 4, "rs": 4,
		"Lions XI": 9, "lions\txi": 9, "the challengers": 0,
	}
	for name, want := range hits {
		if id, ok := ttFindTeam(teams, name); !ok || id != want {
			t.Errorf("ttFindTeam(%q) = %d, %v; want %d", name, id, ok, want)
		}
	}
	for _, name := range []string{"", "  ", "Royal", "Royal Strikerz", "Lions", "Lions XI B"} {
		if id, ok := ttFindTeam(teams, name); ok {
			t.Errorf("ttFindTeam(%q) matched team %d", name, id)
		}
	}

	// a spelling no team has becomes a team of its own, once
	more, id1 := ttResolveOpponent(teams, "Sunday Smashers")
	if id1 != -1 || len(more) != 4 || !more[3].Implicit || more[3].Name != "Sunday Smashers" {
		t.Fatalf("first unknown opponent: id %d, teams %+v", id1, more)
	}
	more, id2 := ttResolveOpponent(more, "sunday  SMASHERS")
	if id2 != -1 || len(more) != 4 {
		t.Errorf("same spelling again: id %d, %d teams", id2, len(more))
	}
	more, id3 := ttResolveOpponent(more, "Other Lot")
	if id3 != -2 || len(more) != 5 {
		t.Errorf("second unknown opponent: id %d, %d teams", id3, len(more))
	}
	if _, id := ttResolveOpponent(more, "RS"); id != 4 {
		t.Errorf("alias resolved to %d, want 4", id)
	}
	// a name is preferred over another team's alias
	clash := []ttTeam{{ID: 1, Name: "A", Aliases: []ttAlias{{Name: "B"}}}, {ID: 2, Name: "B"}}
	if id, _ := ttFindTeam(clash, "b"); id != 2 {
		t.Errorf("name against alias: got team %d, want 2", id)
	}
}

func rowOf(t *testing.T, rows []ttRow, id int) ttRow {
	t.Helper()
	for _, r := range rows {
		if r.TeamID == id {
			return r
		}
	}
	t.Fatalf("no row for team %d", id)
	return ttRow{}
}

func TestTTBuildPointsAndNRR(t *testing.T) {
	teams := []ttTeam{{ID: 0, Name: "Club", Club: true}, {ID: 1, Name: "Alpha"}, {ID: 2, Name: "Beta"}, {ID: 3, Name: "Gamma"}}
	games := []ttGame{
		// Club 160-5 (20.0) beat Alpha 100 all out in 15.0: Alpha is charged 20 overs
		{A: 0, B: 1, Date: "2026-01-01", ScoreA: "160-5 (20.0)", ScoreB: "100-10 (15.0)", Result: ttResA},
		// Beta chased 121 in 17.4 against Club 120-8 (20.0)
		{A: 0, B: 2, Date: "2026-01-02", ScoreA: "120-8 (20.0)", ScoreB: "121-3 (17.4)", Result: ttResB},
		// tie
		{A: 1, B: 2, Date: "2026-01-03", ScoreA: "140-6 (20.0)", ScoreB: "140-9 (20.0)", Result: ttResTie},
		// washed out: points only
		{A: 0, B: 3, Date: "2026-01-04", ScoreA: "30-1 (4.0)", ScoreB: "", Result: ttResNR},
		// unreadable line: points only
		{A: 3, B: 1, Date: "2026-01-05", ScoreA: "won easily", ScoreB: "90-10 (18.0)", Result: ttResA},
	}
	rows, status := ttBuild(teams, games, ttDefaultRules, 20, 2)
	if want := []string{ttStatusOK, ttStatusOK, ttStatusOK, ttStatusNR, ttStatusBad}; !reflect.DeepEqual(status, want) {
		t.Fatalf("status = %v, want %v", status, want)
	}

	club := rowOf(t, rows, 0)
	if club.Played != 3 || club.Won != 1 || club.Lost != 1 || club.Tied != 0 || club.NoResult != 1 || club.Points != 3 {
		t.Errorf("club row = %+v", club)
	}
	// for: 160 + 120 in 240 balls; against: 100 in 120 (all out, quota) + 121 in 106
	if club.RunsFor != 280 || club.BallsFor != 240 || club.RunsAgainst != 221 || club.BallsAgainst != 226 {
		t.Errorf("club runs/balls = %d/%d against %d/%d", club.RunsFor, club.BallsFor, club.RunsAgainst, club.BallsAgainst)
	}
	if want := ttNRR(280, 240, 221, 226); club.NRR != want || want != 1.133 {
		t.Errorf("club nrr = %v, want %v (1.133)", club.NRR, want)
	}
	if want := []string{"W", "L", "N"}; !reflect.DeepEqual(club.Form, want) {
		t.Errorf("club form = %v, want %v", club.Form, want)
	}

	alpha := rowOf(t, rows, 1)
	if alpha.Played != 3 || alpha.Lost != 2 || alpha.Tied != 1 || alpha.Points != 1 {
		t.Errorf("alpha row = %+v", alpha)
	}
	// the unreadable game adds nothing: for 100 (charged 120 balls) + 140 in 120
	if alpha.RunsFor != 240 || alpha.BallsFor != 240 || alpha.RunsAgainst != 300 || alpha.BallsAgainst != 240 {
		t.Errorf("alpha runs/balls = %d/%d against %d/%d", alpha.RunsFor, alpha.BallsFor, alpha.RunsAgainst, alpha.BallsAgainst)
	}

	beta := rowOf(t, rows, 2)
	if beta.Points != 3 || beta.Won != 1 || beta.Tied != 1 || beta.BallsFor != 106+120 {
		t.Errorf("beta row = %+v", beta)
	}
	gamma := rowOf(t, rows, 3)
	if gamma.Points != 3 || gamma.Won != 1 || gamma.NoResult != 1 || gamma.RunsFor != 0 || gamma.BallsAgainst != 0 || gamma.NRR != 0 {
		t.Errorf("gamma row = %+v", gamma)
	}

	// three teams on 3 points: net run rate decides (club +1.133, beta +0.429, gamma 0), Alpha last
	order := []int{rows[0].TeamID, rows[1].TeamID, rows[2].TeamID, rows[3].TeamID}
	if want := []int{0, 2, 3, 1}; !reflect.DeepEqual(order, want) {
		t.Errorf("order = %v, want %v (rows %+v)", order, want, rows)
	}
	for i, r := range rows {
		if r.Rank != i+1 || r.Qualifies != (i < 2) {
			t.Errorf("row %d: rank %d qualifies %v", i, r.Rank, r.Qualifies)
		}
	}

	// without an overs limit the all-out side is charged what it faced
	rows, _ = ttBuild(teams, games[:1], ttDefaultRules, 0, 0)
	if a := rowOf(t, rows, 1); a.BallsFor != 90 || a.Qualifies {
		t.Errorf("no limit: alpha balls %d, qualifies %v", a.BallsFor, a.Qualifies)
	}
}

func TestTTBuildTieBreaks(t *testing.T) {
	teams := []ttTeam{{ID: 1, Name: "zeta"}, {ID: 2, Name: "Alpha"}, {ID: 3, Name: "beta"}, {ID: 4, Name: "Delta"}, {ID: 5, Name: "Idle"}}
	// custom rules: win 3, tie 3, so a tie and a win give the same points and wins decide
	rules := ttRules{Win: 3, Tie: 3, NoResult: 1, Loss: 0}
	games := []ttGame{
		{A: 1, B: 5, Date: "2026-02-01", ScoreA: "x", ScoreB: "y", Result: ttResA},   // zeta: a win, no NRR
		{A: 2, B: 3, Date: "2026-02-01", ScoreA: "x", ScoreB: "y", Result: ttResTie}, // Alpha, beta: a tie, no NRR
		{A: 4, B: 5, Date: "2026-02-02", ScoreA: "x", ScoreB: "y", Result: ttResB},   // Idle beats Delta
	}
	rows, _ := ttBuild(teams, games, rules, 20, 0)
	got := []string{}
	for _, r := range rows {
		got = append(got, r.Name)
	}
	// 3 points each for zeta (1 win), Idle (1 win), Alpha, beta (0 wins); NRR all 0.
	// wins first, then the name without caring about capitals.
	if want := []string{"Idle", "zeta", "Alpha", "beta", "Delta"}; !reflect.DeepEqual(got, want) {
		t.Errorf("order = %v, want %v", got, want)
	}
	for _, r := range rows {
		if r.Qualifies {
			t.Errorf("%s qualifies with no line set", r.Name)
		}
	}
}

func TestTTBuildFormAndBadGames(t *testing.T) {
	teams := []ttTeam{{ID: 1, Name: "A"}, {ID: 2, Name: "B"}}
	games := []ttGame{}
	// seven games entered newest first: the form must still read oldest to newest, last five only
	results := []string{ttResA, ttResA, ttResB, ttResTie, ttResNR, ttResB, ttResA} // day 1 .. day 7
	for day := len(results); day >= 1; day-- {
		games = append(games, ttGame{A: 1, B: 2, Date: "2026-03-0" + string(rune('0'+day)), Seq: len(games), Result: results[day-1]})
	}
	// games that cannot count at all
	games = append(games,
		ttGame{A: 1, B: 1, Date: "2026-03-08", Result: ttResA},
		ttGame{A: 1, B: 99, Date: "2026-03-08", Result: ttResA},
		ttGame{A: 1, B: 2, Date: "2026-03-08", Result: "Won"},
	)
	rows, status := ttBuild(teams, games, ttDefaultRules, 0, 0)
	for i := 7; i < 10; i++ {
		if status[i] != ttStatusSkip {
			t.Errorf("game %d status = %q, want skipped", i, status[i])
		}
	}
	a, b := rowOf(t, rows, 1), rowOf(t, rows, 2)
	if a.Played != 7 || b.Played != 7 {
		t.Errorf("played %d / %d, want 7 / 7", a.Played, b.Played)
	}
	if want := []string{"L", "T", "N", "L", "W"}; !reflect.DeepEqual(a.Form, want) {
		t.Errorf("A form = %v, want %v", a.Form, want)
	}
	if want := []string{"W", "T", "N", "W", "L"}; !reflect.DeepEqual(b.Form, want) {
		t.Errorf("B form = %v, want %v", b.Form, want)
	}
	// same day: the order they were given in (Seq) decides
	same := []ttGame{
		{A: 1, B: 2, Date: "2026-04-01", Seq: 1, Result: ttResB},
		{A: 1, B: 2, Date: "2026-04-01", Seq: 0, Result: ttResA},
	}
	rows, _ = ttBuild(teams, same, ttDefaultRules, 0, 0)
	if got := rowOf(t, rows, 1).Form; !reflect.DeepEqual(got, []string{"W", "L"}) {
		t.Errorf("same-day form = %v", got)
	}
	// a team that has not played still has a row
	rows, _ = ttBuild(teams, nil, ttDefaultRules, 20, 1)
	if len(rows) != 2 || rows[0].Name != "A" || !rows[0].Qualifies || rows[1].Qualifies || rows[0].Form == nil {
		t.Errorf("empty table rows = %+v", rows)
	}
}

func TestTTAssemble(t *testing.T) {
	typed := []ttTeam{{ID: 7, Name: "Royal Strikers", Aliases: []ttAlias{{ID: 3, Name: "Royals"}}}, {ID: 8, Name: "Lions"}}
	matches := []ttMatchRow{
		{ID: 11, Opponent: "royals", Date: "2026-05-01", OurScore: "150-6 (20.0)", OppScore: "120-10 (18.0)", Result: "Won", InRecords: true},
		{ID: 12, Opponent: "Lions", Date: "2026-05-03", OurScore: "99-10 (17.0)", OppScore: "100-2 (12.0)", Result: "Lost", InRecords: false}, // not in the records
		{ID: 13, Opponent: "Street Kings", Date: "2026-05-04", OurScore: "88-3 (10.0)", OppScore: "87-9 (20.0)", Result: "Won", InRecords: true},
		{ID: 14, Opponent: "Lions", Date: "2026-06-01", Result: "Upcoming", InRecords: true, Time: "16:30", Venue: "Park"},
	}
	results := []ttResultRow{{ID: 5, A: 7, B: 8, Date: "2026-05-02", ScoreA: "130-7 (20.0)", ScoreB: "131-4 (19.1)", Result: ttResB}}
	out := ttAssemble("The Challengers", ttSettings{Rules: ttDefaultRules, Overs: 20, Qualify: 2}, typed, results, matches)

	if out["has_table"] != true || out["overs"] != 20 || out["qualify"] != 2 {
		t.Errorf("head = %v %v %v", out["has_table"], out["overs"], out["qualify"])
	}
	teams := out["teams"].([]gin.H)
	if len(teams) != 4 || teams[0]["club"] != true || teams[3]["implicit"] != true || teams[3]["name"] != "Street Kings" || teams[3]["id"] != -1 {
		t.Fatalf("teams = %+v", teams)
	}
	rows := out["rows"].([]gin.H)
	if rows[0]["name"] != "The Challengers" || rows[0]["points"] != 4 || rows[0]["played"] != 2 || rows[0]["qualifies"] != true {
		t.Errorf("first row = %+v", rows[0])
	}
	// Royals all out in 18.0 of a 20-over game: the club's bowling is charged 20 overs for them
	if rows[0]["overs_against"] != "40.0" || rows[0]["runs_against"] != 207 || rows[0]["overs_for"] != "30.0" {
		t.Errorf("club totals = %+v", rows[0])
	}
	games := out["games"].([]gin.H)
	if len(games) != 3 {
		t.Fatalf("games = %+v", games)
	}
	// newest first; the club's match links to its page, the typed one does not
	if games[0]["match_id"] != 13 || games[0]["kind"] != "club" || games[0]["name_b"] != "Street Kings" ||
		games[1]["kind"] != "other" || games[1]["id"] != 5 || games[1]["match_id"] != nil || games[1]["name_a"] != "Royal Strikers" ||
		games[2]["match_id"] != 11 || games[2]["team_b"] != 7 || games[2]["result"] != ttResA {
		t.Errorf("games = %+v", games)
	}
	fixtures := out["fixtures"].([]gin.H)
	if len(fixtures) != 1 || fixtures[0]["id"] != 14 || fixtures[0]["match_time"] != "16:30" {
		t.Errorf("fixtures = %+v", fixtures)
	}

	// no typed team: nothing to show as a table yet, and unset options are null
	empty := ttAssemble("Club", ttSettings{Rules: ttDefaultRules}, nil, nil, nil)
	if empty["has_table"] != false || empty["overs"] != nil || empty["qualify"] != nil || len(empty["rows"].([]gin.H)) != 1 {
		t.Errorf("empty = %+v", empty)
	}
	if _, err := json.Marshal(out); err != nil {
		t.Errorf("answer does not turn into JSON: %v", err)
	}
}

func TestCleanTTSettings(t *testing.T) {
	n := func(v int) *int { return &v }
	set, problem := cleanTTSettings(ttSettingsRequest{})
	if problem != "" || set.Rules != ttDefaultRules || set.Overs != 0 || set.Qualify != 0 {
		t.Errorf("defaults = %+v, %q", set, problem)
	}
	set, problem = cleanTTSettings(ttSettingsRequest{Win: n(3), Tie: n(1), NoResult: n(0), Loss: n(0), Overs: n(20), Qualify: n(4)})
	if problem != "" || set.Rules != (ttRules{3, 1, 0, 0}) || set.Overs != 20 || set.Qualify != 4 {
		t.Errorf("custom = %+v, %q", set, problem)
	}
	if set, problem = cleanTTSettings(ttSettingsRequest{Overs: n(0), Qualify: n(0)}); problem != "" || set.Overs != 0 || set.Qualify != 0 {
		t.Errorf("zero means not set: %+v, %q", set, problem)
	}
	bad := map[string]ttSettingsRequest{
		errTTPoints:  {Win: n(-1)},
		errTTOvers:   {Overs: n(101)},
		errTTQualify: {Qualify: n(31)},
	}
	for want, req := range bad {
		if _, got := cleanTTSettings(req); got != want {
			t.Errorf("%+v: %q, want %q", req, got, want)
		}
	}
	for _, req := range []ttSettingsRequest{{Loss: n(11)}, {Tie: n(-5)}, {NoResult: n(99)}} {
		if _, got := cleanTTSettings(req); got != errTTPoints {
			t.Errorf("points out of range accepted: %q", got)
		}
	}
	if _, got := cleanTTSettings(ttSettingsRequest{Overs: n(-2)}); got != errTTOvers {
		t.Errorf("negative overs: %q", got)
	}
	if _, got := cleanTTSettings(ttSettingsRequest{Qualify: n(-2)}); got != errTTQualify {
		t.Errorf("negative qualify: %q", got)
	}
}

func TestCleanTTName(t *testing.T) {
	if got, problem := cleanTTName("  Royal \n Strikers ", "The Challengers", errTTName); problem != "" || got != "Royal Strikers" {
		t.Errorf("got %q, %q", got, problem)
	}
	for _, in := range []string{"", "   ", "\n\t", strings.Repeat("x", 61)} {
		if _, problem := cleanTTName(in, "The Challengers", errTTName); problem != errTTName {
			t.Errorf("cleanTTName(%q) = %q", in, problem)
		}
		if _, problem := cleanTTName(in, "The Challengers", errTTAlias); problem != errTTAlias {
			t.Errorf("cleanTTName(%q) as a spelling = %q", in, problem)
		}
	}
	if _, problem := cleanTTName(strings.Repeat("क", 60), "", errTTName); problem != "" {
		t.Errorf("60 letters refused: %q", problem)
	}
	if _, problem := cleanTTName(" the  CHALLENGERS ", "The Challengers", errTTName); problem != errTTClubName {
		t.Errorf("club name accepted: %q", problem)
	}
}

func TestCleanTTResult(t *testing.T) {
	today := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC)
	ok := ttResultRequest{TeamA: 1, TeamB: 2, Date: " 2026-12-20 ", ScoreA: " 120-4\t(20.0) ", ScoreB: "", Result: ttResA}
	got, problem := cleanTTResult(ok, today)
	if problem != "" || got.Date != "2026-12-20" || got.ScoreA != "120-4 (20.0)" || got.ScoreB != "" {
		t.Errorf("got %+v, %q", got, problem)
	}
	change := func(f func(*ttResultRequest)) ttResultRequest {
		r := ok
		f(&r)
		return r
	}
	bad := []struct {
		req  ttResultRequest
		want string
	}{
		{change(func(r *ttResultRequest) { r.TeamB = 1 }), errTTSameTeam},
		{change(func(r *ttResultRequest) { r.TeamA = 0 }), errTTSameTeam},
		{change(func(r *ttResultRequest) { r.TeamB = -3 }), errTTSameTeam},
		{change(func(r *ttResultRequest) { r.Date = "" }), errTTDate},
		{change(func(r *ttResultRequest) { r.Date = "20-12-2026" }), errTTDate},
		{change(func(r *ttResultRequest) { r.Date = "2026-02-30" }), errTTDate},
		{change(func(r *ttResultRequest) { r.Date = "1700-01-01" }), errTTDate},
		{change(func(r *ttResultRequest) { r.Date = "2028-01-01" }), errTTDate},
		{change(func(r *ttResultRequest) { r.ScoreA = strings.Repeat("9", 51) }), errTTScoreLen},
		{change(func(r *ttResultRequest) { r.ScoreB = strings.Repeat("9", 51) }), errTTScoreLen},
		{change(func(r *ttResultRequest) { r.Result = "" }), errTTResult},
		{change(func(r *ttResultRequest) { r.Result = "Won" }), errTTResult},
		{change(func(r *ttResultRequest) { r.Result = "a" }), errTTResult},
	}
	for _, c := range bad {
		if _, got := cleanTTResult(c.req, today); got != c.want {
			t.Errorf("%+v: %q, want %q", c.req, got, c.want)
		}
	}
	for _, res := range []string{ttResA, ttResB, ttResTie, ttResNR} {
		if _, got := cleanTTResult(change(func(r *ttResultRequest) { r.Result = res }), today); got != "" {
			t.Errorf("result %q refused: %q", res, got)
		}
	}
	// an unreadable score line is let through on purpose (points still count)
	if _, got := cleanTTResult(change(func(r *ttResultRequest) { r.ScoreA = "won by forfeit" }), today); got != "" {
		t.Errorf("free text score refused: %q", got)
	}
}

func TestTTClubResult(t *testing.T) {
	want := map[string]string{"Won": ttResA, "Lost": ttResB, "Tied": ttResTie, "No Result": ttResNR}
	for in, res := range want {
		if got, ok := ttClubResult(in); !ok || got != res {
			t.Errorf("ttClubResult(%q) = %q, %v", in, got, ok)
		}
	}
	for _, in := range []string{"Upcoming", "", "won"} {
		if _, ok := ttClubResult(in); ok {
			t.Errorf("ttClubResult(%q) accepted", in)
		}
	}
}

// Everything the handlers refuse before the database is asked: these run with no database.
func TestTTHandlersRefuseBadInput(t *testing.T) {
	gin.SetMode(gin.TestMode)
	s := &Server{}
	r := gin.New()
	r.Use(ValidIDs())
	r.PUT("/api/tournaments/:id/table-settings", s.SaveTournamentTableSettings)
	r.POST("/api/tournaments/:id/teams", s.CreateTournamentTeam)
	r.PUT("/api/tournament-teams/:id", s.RenameTournamentTeam)
	r.POST("/api/tournament-teams/:id/aliases", s.CreateTournamentTeamAlias)
	r.POST("/api/tournaments/:id/results", s.CreateTournamentResult)
	r.PUT("/api/tournament-results/:id", s.UpdateTournamentResult)
	r.GET("/api/tournaments/:id/table", s.GetTournamentTable)

	call := func(method, path, body string) (int, string) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		var out struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(w.Body.Bytes(), &out)
		return w.Code, out.Error
	}
	long := strings.Repeat("n", 61)
	cases := []struct {
		method, path, body string
		code               int
		msg                string
	}{
		{http.MethodPut, "/api/tournaments/1/table-settings", `not json`, 400, errTTPoints},
		{http.MethodPut, "/api/tournaments/1/table-settings", `{"win":11}`, 400, errTTPoints},
		{http.MethodPut, "/api/tournaments/1/table-settings", `{"win":2,"overs":500}`, 400, errTTOvers},
		{http.MethodPut, "/api/tournaments/1/table-settings", `{"qualify":-1}`, 400, errTTQualify},
		{http.MethodPut, "/api/tournaments/1/table-settings", `{"win":"two"}`, 400, errTTPoints},
		{http.MethodPost, "/api/tournaments/1/teams", `{"name":"   "}`, 400, errTTName},
		{http.MethodPost, "/api/tournaments/1/teams", `{"name":"` + long + `"}`, 400, errTTName},
		{http.MethodPost, "/api/tournaments/1/teams", `[]`, 400, errTTName},
		{http.MethodPut, "/api/tournament-teams/1", `{"name":""}`, 400, errTTName},
		{http.MethodPost, "/api/tournament-teams/1/aliases", `{"name":""}`, 400, errTTAlias},
		{http.MethodPost, "/api/tournament-teams/1/aliases", `{"name":"` + long + `"}`, 400, errTTAlias},
		{http.MethodPost, "/api/tournaments/1/results", `{}`, 400, errTTSameTeam},
		{http.MethodPost, "/api/tournaments/1/results", `{"team_a":1,"team_b":1,"date":"2026-01-01","result":"A"}`, 400, errTTSameTeam},
		{http.MethodPost, "/api/tournaments/1/results", `{"team_a":1,"team_b":2,"date":"soon","result":"A"}`, 400, errTTDate},
		{http.MethodPost, "/api/tournaments/1/results", `{"team_a":1,"team_b":2,"date":"2026-01-01","result":"X"}`, 400, errTTResult},
		{http.MethodPut, "/api/tournament-results/1", `{"team_a":1,"team_b":2,"date":"2026-01-01","result":"A","score_a":"` + strings.Repeat("1", 51) + `"}`, 400, errTTScoreLen},
		{http.MethodPut, "/api/tournament-results/1", `{"team_a":"x"}`, 400, errTTResult},
		// a malformed id never reaches a handler
		{http.MethodGet, "/api/tournaments/abc/table", ``, 404, "Not found"},
		{http.MethodGet, "/api/tournaments/1;drop/table", ``, 404, "Not found"},
		{http.MethodPost, "/api/tournaments/99999999999/teams", `{"name":"A"}`, 404, "Not found"},
	}
	for _, c := range cases {
		code, msg := call(c.method, c.path, c.body)
		if code != c.code || msg != c.msg {
			t.Errorf("%s %s %s = %d %q, want %d %q", c.method, c.path, c.body, code, msg, c.code, c.msg)
		}
	}
}

// The admin writes sit behind the login: without a token none of them is reached.
func TestTTAdminRoutesNeedLogin(t *testing.T) {
	gin.SetMode(gin.TestMode)
	s := &Server{JWTSecret: "test-secret-test-secret-test-secret"}
	r := gin.New()
	s.RegisterRoutes(r)
	for _, c := range [][2]string{
		{http.MethodPut, "/api/tournaments/1/table-settings"},
		{http.MethodPost, "/api/tournaments/1/teams"},
		{http.MethodPut, "/api/tournament-teams/1"},
		{http.MethodDelete, "/api/tournament-teams/1"},
		{http.MethodPost, "/api/tournament-teams/1/aliases"},
		{http.MethodDelete, "/api/tournament-aliases/1"},
		{http.MethodPost, "/api/tournaments/1/results"},
		{http.MethodPut, "/api/tournament-results/1"},
		{http.MethodDelete, "/api/tournament-results/1"},
	} {
		req := httptest.NewRequest(c[0], c[1], strings.NewReader(`{"name":"A"}`))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusUnauthorized {
			t.Errorf("%s %s without a login = %d, want 401", c[0], c[1], w.Code)
		}
	}
}

func TestDrawCountsAsNoResultAndShortSideAllOut(t *testing.T) {
	if got, ok := ttClubResult("Draw"); !ok || got != ttResNR {
		t.Errorf("Draw = %q %v, want no result", got, ok)
	}
	if s, ok := ttParseScore("85-11 (12.3)"); !ok || !s.AllOut || s.Runs != 85 {
		t.Errorf("85-11 (12.3) = %+v %v", s, ok)
	}
}
