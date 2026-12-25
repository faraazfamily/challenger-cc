package server

import (
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// Tournament points table: the arithmetic and the checks, with no database in sight.
// tournament_table.go reads the rows and hands them to ttBuild.
//
// Net run rate, the usual rule:
//
//	(runs scored / overs faced) - (runs conceded / overs bowled)
//
// with overs counted as balls / 6 (never as the decimal 19.4). A side that was ALL OUT counts as
// having faced its full quota of overs, which needs the tournament's "overs per innings"; when
// that is not set, the overs it really faced are used. No-result games stay out of it, and so
// does a game with a score line that cannot be read (it still counts for points).

const (
	ttMaxName    = 60
	ttMaxScore   = 50
	ttMaxPoints  = 10
	ttMaxOvers   = 100
	ttMaxQualify = 30
	ttMaxTeams   = 30  // typed teams per tournament (sp_tt_team_create enforces it)
	ttMaxResults = 300 // typed results per tournament (sp_tt_result_create enforces it)
	ttFormLen    = 5

	ttResA   = "A"   // the first team won
	ttResB   = "B"   // the second team won
	ttResTie = "Tie" // tied
	ttResNR  = "NR"  // no result

	errTTName      = "Enter the team name (up to 60 letters)."
	errTTDup       = "That team is already in this tournament."
	errTTClubName  = "That is the club's own name. The club is always in the table."
	errTTHasGames  = "This team has results. Delete its results first."
	errTTTeamsFull = "There are already 30 teams in this tournament."
	errTTPoints    = "Points must be whole numbers from 0 to 10."
	errTTOvers     = "Overs per innings must be between 1 and 100."
	errTTQualify   = "Teams that qualify must be between 1 and 30."
	errTTSameTeam  = "Choose two different teams."
	errTTDate      = "Choose the date of the game."
	errTTScoreLen  = "A score line is too long (up to 50 letters)."
	errTTResult    = "Choose the result of the game."
	errTTNotHere   = "Those teams are not in this tournament."
	errTTAlias     = "Enter the other spelling (up to 60 letters)."
	errTTAliasDup  = "That spelling is already used by a team in this tournament."
	errTTFull      = "There are already 300 results in this tournament."
	errTTNotFound  = "Tournament not found"
	errTTSave      = "Could not save. Please try again."
	ttDefaultClub  = "The Challengers"
	ttDateLayout   = "2006-01-02"
	ttFirstYear    = 1900
	ttStatusOK     = "ok"         // counted for points and net run rate
	ttStatusNR     = "no_result"  // points only: a no-result game has no run rate
	ttStatusBad    = "unreadable" // points only: a score line could not be read
	ttStatusSkip   = "skipped"    // not counted at all: a team is missing or plays itself
	ttFormWon      = "W"
	ttFormLost     = "L"
	ttFormTied     = "T"
	ttFormNoResult = "N"
)

// ---------------------------------------------------------------- score lines

// One innings as the site writes it: "120-4 (20.0)". Also read: "120/4 (20)", "120 all out (18.2)",
// "120-10 (18.2 ov)". The overs are needed, so "120-4" alone cannot be used for run rate.
var ttInningsRe = regexp.MustCompile(`(?i)^(\d{1,4})(?:\s*[-/]\s*(\d{1,2}))?\s*(all\s*out|a\.?o\.?)?\s*\(\s*(\d{1,3})(?:\.(\d))?\s*(?:ov|ovs|over|overs)?\.?\s*\)$`)

type ttScore struct {
	Runs    int
	Balls   int
	Innings int
	AllOut  bool // every innings of the line ended all out
}

// ttParseScore reads a score line. A two-innings line ("95-10 (30.2) & 140-6 (41.0)") is the
// sum of both innings. ok is false when any part cannot be read or no ball was bowled.
func ttParseScore(line string) (ttScore, bool) {
	var out ttScore
	line = strings.TrimSpace(line)
	if line == "" {
		return out, false
	}
	out.AllOut = true
	for _, part := range strings.Split(line, "&") {
		m := ttInningsRe.FindStringSubmatch(strings.TrimSpace(part))
		if m == nil {
			return ttScore{}, false
		}
		runs, _ := strconv.Atoi(m[1])
		overs, _ := strconv.Atoi(m[4])
		balls := 0
		if m[5] != "" {
			balls, _ = strconv.Atoi(m[5])
		}
		if balls > 5 { // 19.6 is not an over count anyone writes on purpose
			return ttScore{}, false
		}
		allOut := m[3] != ""
		if m[2] != "" {
			w, _ := strconv.Atoi(m[2])
			allOut = allOut || w >= 10
		}
		out.Runs += runs
		out.Balls += overs*6 + balls
		out.Innings++
		out.AllOut = out.AllOut && allOut
	}
	if out.Balls == 0 {
		return ttScore{}, false
	}
	return out, true
}

// ttRateBalls is how many balls a side is charged with for net run rate: its full quota when
// it was all out in a one-innings game with an overs limit, otherwise the balls it faced.
func ttRateBalls(sc ttScore, oversLimit int) int {
	if quota := oversLimit * 6; sc.Innings == 1 && sc.AllOut && quota > sc.Balls {
		return quota
	}
	return sc.Balls
}

// ttNRR is runs per over scored minus runs per over conceded, rounded to three places.
func ttNRR(runsFor, ballsFor, runsAgainst, ballsAgainst int) float64 {
	rate := func(runs, balls int) float64 {
		if balls <= 0 {
			return 0
		}
		return float64(runs) * 6 / float64(balls)
	}
	return math.Round((rate(runsFor, ballsFor)-rate(runsAgainst, ballsAgainst))*1000) / 1000
}

// ttOversText writes balls as cricket overs: 230 balls is "38.2".
func ttOversText(balls int) string {
	return strconv.Itoa(balls/6) + "." + strconv.Itoa(balls%6)
}

// ---------------------------------------------------------------- team names

// ttNorm is what two spellings are compared by: case and extra spaces do not matter.
func ttNorm(s string) string {
	return strings.ToLower(oneLine(s))
}

type ttAlias struct {
	ID   int
	Name string
}

type ttTeam struct {
	ID       int // 0 = the club, above 0 = typed by the admin, below 0 = found in the club's matches only
	Name     string
	Aliases  []ttAlias
	Club     bool
	Implicit bool
}

// ttFindTeam finds the team a name belongs to: its name or one of its other spellings.
func ttFindTeam(teams []ttTeam, name string) (int, bool) {
	want := ttNorm(name)
	if want == "" {
		return 0, false
	}
	for _, tm := range teams {
		if ttNorm(tm.Name) == want {
			return tm.ID, true
		}
	}
	for _, tm := range teams {
		for _, a := range tm.Aliases {
			if ttNorm(a.Name) == want {
				return tm.ID, true
			}
		}
	}
	return 0, false
}

// ttResolveOpponent is ttFindTeam for an opponent of the club. A name no team has becomes a
// team of its own (a negative id, marked Implicit), so the table still adds up; the admin
// screen offers to add it or to say which team that spelling is.
func ttResolveOpponent(teams []ttTeam, name string) ([]ttTeam, int) {
	if id, ok := ttFindTeam(teams, name); ok {
		return teams, id
	}
	lowest := 0
	for _, tm := range teams {
		if tm.ID < lowest {
			lowest = tm.ID
		}
	}
	shown := oneLine(name)
	if shown == "" {
		shown = "?"
	}
	return append(teams, ttTeam{ID: lowest - 1, Name: shown, Implicit: true}), lowest - 1
}

// ---------------------------------------------------------------- the table

type ttRules struct {
	Win, Tie, NoResult, Loss int
}

var ttDefaultRules = ttRules{Win: 2, Tie: 1, NoResult: 1, Loss: 0}

type ttGame struct {
	A, B   int    // team ids
	Date   string // YYYY-MM-DD
	Seq    int    // breaks a tie between games of the same day (older first)
	ScoreA string
	ScoreB string
	Result string // ttResA, ttResB, ttResTie or ttResNR
}

type ttRow struct {
	TeamID       int
	Name         string
	Club         bool
	Implicit     bool
	Rank         int
	Played       int
	Won          int
	Lost         int
	Tied         int
	NoResult     int
	Points       int
	RunsFor      int
	BallsFor     int
	RunsAgainst  int
	BallsAgainst int
	NRR          float64
	Form         []string // oldest first, at most the last five
	Qualifies    bool
}

// ttClubResult turns the club's own result word into a game result with the club as team A.
func ttClubResult(result string) (string, bool) {
	switch result {
	case "Won":
		return ttResA, true
	case "Lost":
		return ttResB, true
	case "Tied":
		return ttResTie, true
	case "Draw": // played, shares the no-result points, stays out of net run rate
		return ttResNR, true
	case "No Result":
		return ttResNR, true
	}
	return "", false
}

// ttBuild makes the table. Every team gets a row, also one that has not played. status[i] says
// how game i was used. Sorted by points, net run rate, wins, then name; the first qualify rows
// are marked when qualify is above zero.
func ttBuild(teams []ttTeam, games []ttGame, rules ttRules, oversLimit, qualify int) ([]ttRow, []string) {
	rows := make([]ttRow, len(teams))
	at := map[int]int{}
	for i, tm := range teams {
		rows[i] = ttRow{TeamID: tm.ID, Name: tm.Name, Club: tm.Club, Implicit: tm.Implicit, Form: []string{}}
		at[tm.ID] = i
	}

	// oldest first, so the form reads left to right
	order := make([]int, len(games))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(x, y int) bool {
		a, b := games[order[x]], games[order[y]]
		if a.Date != b.Date {
			return a.Date < b.Date
		}
		return a.Seq < b.Seq
	})

	status := make([]string, len(games))
	for _, gi := range order {
		g := games[gi]
		ia, okA := at[g.A]
		ib, okB := at[g.B]
		if !okA || !okB || g.A == g.B {
			status[gi] = ttStatusSkip
			continue
		}
		a, b := &rows[ia], &rows[ib]
		switch g.Result {
		case ttResA:
			a.Won, b.Lost = a.Won+1, b.Lost+1
			a.Points, b.Points = a.Points+rules.Win, b.Points+rules.Loss
			a.Form, b.Form = append(a.Form, ttFormWon), append(b.Form, ttFormLost)
		case ttResB:
			b.Won, a.Lost = b.Won+1, a.Lost+1
			b.Points, a.Points = b.Points+rules.Win, a.Points+rules.Loss
			b.Form, a.Form = append(b.Form, ttFormWon), append(a.Form, ttFormLost)
		case ttResTie:
			a.Tied, b.Tied = a.Tied+1, b.Tied+1
			a.Points, b.Points = a.Points+rules.Tie, b.Points+rules.Tie
			a.Form, b.Form = append(a.Form, ttFormTied), append(b.Form, ttFormTied)
		case ttResNR:
			a.NoResult, b.NoResult = a.NoResult+1, b.NoResult+1
			a.Points, b.Points = a.Points+rules.NoResult, b.Points+rules.NoResult
			a.Form, b.Form = append(a.Form, ttFormNoResult), append(b.Form, ttFormNoResult)
		default:
			status[gi] = ttStatusSkip
			continue
		}
		a.Played, b.Played = a.Played+1, b.Played+1
		if g.Result == ttResNR {
			status[gi] = ttStatusNR
			continue
		}
		sa, okSA := ttParseScore(g.ScoreA)
		sb, okSB := ttParseScore(g.ScoreB)
		if !okSA || !okSB {
			status[gi] = ttStatusBad
			continue
		}
		ballsA, ballsB := ttRateBalls(sa, oversLimit), ttRateBalls(sb, oversLimit)
		a.RunsFor, a.BallsFor, a.RunsAgainst, a.BallsAgainst = a.RunsFor+sa.Runs, a.BallsFor+ballsA, a.RunsAgainst+sb.Runs, a.BallsAgainst+ballsB
		b.RunsFor, b.BallsFor, b.RunsAgainst, b.BallsAgainst = b.RunsFor+sb.Runs, b.BallsFor+ballsB, b.RunsAgainst+sa.Runs, b.BallsAgainst+ballsA
		status[gi] = ttStatusOK
	}

	for i := range rows {
		r := &rows[i]
		r.NRR = ttNRR(r.RunsFor, r.BallsFor, r.RunsAgainst, r.BallsAgainst)
		if len(r.Form) > ttFormLen {
			r.Form = r.Form[len(r.Form)-ttFormLen:]
		}
	}
	sort.SliceStable(rows, func(x, y int) bool {
		a, b := rows[x], rows[y]
		if a.Points != b.Points {
			return a.Points > b.Points
		}
		if a.NRR != b.NRR {
			return a.NRR > b.NRR
		}
		if a.Won != b.Won {
			return a.Won > b.Won
		}
		if na, nb := ttNorm(a.Name), ttNorm(b.Name); na != nb {
			return na < nb
		}
		return a.Name < b.Name
	})
	for i := range rows {
		rows[i].Rank = i + 1
		rows[i].Qualifies = qualify > 0 && i < qualify
	}
	return rows, status
}

// ---------------------------------------------------------------- checks on what the admin sends

type ttSettingsRequest struct {
	Win      *int `json:"win"`
	Tie      *int `json:"tie"`
	NoResult *int `json:"no_result"`
	Loss     *int `json:"loss"`
	Overs    *int `json:"overs"`   // overs per innings; null or 0 = not set
	Qualify  *int `json:"qualify"` // top N qualify; null or 0 = no line
}

type ttSettings struct {
	Rules   ttRules
	Overs   int // 0 = not set
	Qualify int // 0 = no line
}

// cleanTTSettings checks the points rules. A points field left out keeps the default.
func cleanTTSettings(req ttSettingsRequest) (ttSettings, string) {
	out := ttSettings{Rules: ttDefaultRules}
	for _, f := range []struct {
		in  *int
		out *int
	}{{req.Win, &out.Rules.Win}, {req.Tie, &out.Rules.Tie}, {req.NoResult, &out.Rules.NoResult}, {req.Loss, &out.Rules.Loss}} {
		if f.in == nil {
			continue
		}
		if *f.in < 0 || *f.in > ttMaxPoints {
			return out, errTTPoints
		}
		*f.out = *f.in
	}
	if req.Overs != nil && *req.Overs != 0 {
		if *req.Overs < 1 || *req.Overs > ttMaxOvers {
			return out, errTTOvers
		}
		out.Overs = *req.Overs
	}
	if req.Qualify != nil && *req.Qualify != 0 {
		if *req.Qualify < 1 || *req.Qualify > ttMaxQualify {
			return out, errTTQualify
		}
		out.Qualify = *req.Qualify
	}
	return out, ""
}

// cleanTTName tidies a team name or another spelling of one. clubName is refused: the club is
// always in the table and is never typed.
func cleanTTName(name, clubName, emptyProblem string) (string, string) {
	name = oneLine(name)
	if name == "" || utf8.RuneCountInString(name) > ttMaxName {
		return "", emptyProblem
	}
	if ttNorm(name) == ttNorm(clubName) {
		return "", errTTClubName
	}
	return name, ""
}

type ttResultRequest struct {
	TeamA  int    `json:"team_a"`
	TeamB  int    `json:"team_b"`
	Date   string `json:"date"`
	ScoreA string `json:"score_a"`
	ScoreB string `json:"score_b"`
	Result string `json:"result"`
}

// cleanTTResult checks a game between two other teams. The score lines may be anything short:
// one that cannot be read keeps the game out of net run rate, and the admin screen says so.
func cleanTTResult(req ttResultRequest, today time.Time) (ttResultRequest, string) {
	out := ttResultRequest{TeamA: req.TeamA, TeamB: req.TeamB, ScoreA: oneLine(req.ScoreA), ScoreB: oneLine(req.ScoreB), Result: req.Result}
	if out.TeamA <= 0 || out.TeamB <= 0 || out.TeamA == out.TeamB {
		return out, errTTSameTeam
	}
	day, err := time.Parse(ttDateLayout, strings.TrimSpace(req.Date))
	if err != nil || day.Year() < ttFirstYear || day.After(today.AddDate(1, 0, 0)) {
		return out, errTTDate
	}
	out.Date = day.Format(ttDateLayout)
	if utf8.RuneCountInString(out.ScoreA) > ttMaxScore || utf8.RuneCountInString(out.ScoreB) > ttMaxScore {
		return out, errTTScoreLen
	}
	switch out.Result {
	case ttResA, ttResB, ttResTie, ttResNR:
	default:
		return out, errTTResult
	}
	return out, ""
}
