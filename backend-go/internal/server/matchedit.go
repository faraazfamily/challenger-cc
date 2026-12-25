package server

import (
	"encoding/json"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Checks behind the admin's match editor and the fixture form: what may be saved for a match
// (PUT /api/matches/:id) and for its batting and bowling rows (PUT /api/matches/:id/stats).
// Everything here is plain logic with no database, so it is covered by unit tests.
// The messages are fixed sentences: the website translates them by their English wording.

// matchFields is everything about a match the admin can change.
type matchFields struct {
	TournamentID  *int
	Opponent      string
	MatchDate     string // "2006-01-02"
	Venue         string
	OurScore      string
	OpponentScore string
	Result        string
	ResultNote    string
	MatchTime     string // "HH:MM" on the 24-hour clock, "" when not set
}

var matchResults = map[string]bool{"Won": true, "Lost": true, "Tied": true, "Draw": true, "No Result": true, "Upcoming": true}

var matchTimeRe = regexp.MustCompile(`^(\d{1,2}):(\d{2})$`)

// cleanMatchTime turns "9:05" or "09:05" into "09:05". ok is false for anything that is not a time of day.
func cleanMatchTime(s string) (string, bool) {
	s = strings.TrimSpace(s)
	if s == "" {
		return "", true
	}
	m := matchTimeRe.FindStringSubmatch(s)
	if m == nil {
		return "", false
	}
	h, _ := strconv.Atoi(m[1])
	min, _ := strconv.Atoi(m[2])
	if h > 23 || min > 59 {
		return "", false
	}
	return pad2(h) + ":" + pad2(min), true
}

func pad2(n int) string {
	if n < 10 {
		return "0" + strconv.Itoa(n)
	}
	return strconv.Itoa(n)
}

// applyMatchPatch lays the fields a request sent over the saved match. A field that is not in
// the request keeps its saved value (so sending only tournament_id changes only the tournament);
// a field sent as null or "" is emptied. It returns an error sentence when the body is not usable.
func applyMatchPatch(cur matchFields, body map[string]json.RawMessage) (matchFields, string) {
	out := cur
	text := func(key string, dst *string, max int) bool {
		raw, sent := body[key]
		if !sent {
			return true
		}
		if string(raw) == "null" {
			*dst = ""
			return true
		}
		var v string
		if err := json.Unmarshal(raw, &v); err != nil {
			return false
		}
		*dst = clip(v, max)
		return true
	}
	ok := text("opponent", &out.Opponent, 150) &&
		text("match_date", &out.MatchDate, 10) &&
		text("venue", &out.Venue, 150) &&
		text("our_score", &out.OurScore, 50) &&
		text("opponent_score", &out.OpponentScore, 50) &&
		text("result", &out.Result, 20) &&
		text("result_note", &out.ResultNote, 200) &&
		text("match_time", &out.MatchTime, 5)
	if !ok {
		return cur, "Invalid request body"
	}
	if raw, sent := body["tournament_id"]; sent {
		// a number, a number typed into a form ("3"), or null / 0 / "" for a friendly
		v := strings.Trim(string(raw), `"`)
		switch v {
		case "null", "", "0":
			out.TournamentID = nil
		default:
			id, err := strconv.Atoi(v)
			if err != nil || id < 0 {
				return cur, "Invalid request body"
			}
			out.TournamentID = &id
		}
	}
	if msg := checkMatchFields(&out); msg != "" {
		return cur, msg
	}
	if cur.Result != "" && cur.Result != "Upcoming" && out.Result == "Upcoming" {
		return cur, "A played match cannot be changed back to upcoming."
	}
	return out, ""
}

// checkMatchFields tidies the fields in place and says what is wrong, "" when all is fine.
func checkMatchFields(f *matchFields) string {
	f.Opponent = strings.TrimSpace(f.Opponent)
	if f.Opponent == "" {
		return "Enter the opponent's name."
	}
	if _, err := time.Parse("2006-01-02", f.MatchDate); err != nil {
		return "Enter the match date."
	}
	if !matchResults[f.Result] {
		return "Pick a valid result."
	}
	clean, ok := cleanMatchTime(f.MatchTime)
	if !ok {
		return "Time must be on the 24-hour clock, like 16:30."
	}
	f.MatchTime = clean
	return ""
}

// The most a single scorecard line can sensibly hold; anything above is a typing slip.
const statMax = 9999

// checkStats checks the batting and bowling rows before they replace a match's saved rows:
// every row has a squad player, a player appears once per innings, no number is negative, and
// overs are in cricket notation (3.4 is 3 overs 4 balls, so the part after the dot is 0 to 5).
// It also fills the defaults in place: innings 1 when none is given, out unless told otherwise.
// known holds the ids of the players on the squad. It returns "" when the rows can be saved.
func checkStats(req *saveStatsRequest, known map[int]bool) string {
	type key struct{ player, innings int }
	inRange := func(nums ...int) (negative, tooBig bool) {
		for _, n := range nums {
			negative = negative || n < 0
			tooBig = tooBig || n > statMax
		}
		return
	}

	seen := map[key]bool{}
	for i := range req.Batting {
		b := &req.Batting[i]
		if b.InningsNo == 0 {
			b.InningsNo = 1
		}
		b.DismissalType = clip(b.DismissalType, 50)
		if b.PlayerID <= 0 {
			return "Pick a player for every batting and bowling row."
		}
		if !known[b.PlayerID] {
			return "One of the players is not on the squad any more."
		}
		if b.InningsNo < 1 || b.InningsNo > 2 {
			return "Innings must be 1 or 2."
		}
		if neg, big := inRange(b.Runs, b.BallsFaced, b.Fours, b.Sixes); neg {
			return "Numbers cannot be negative."
		} else if big {
			return "One of the numbers is too large."
		}
		k := key{b.PlayerID, b.InningsNo}
		if seen[k] {
			return "A player is listed twice in the batting of the same innings."
		}
		seen[k] = true
	}

	seen = map[key]bool{}
	for i := range req.Bowling {
		b := &req.Bowling[i]
		if b.InningsNo == 0 {
			b.InningsNo = 1
		}
		if b.PlayerID <= 0 {
			return "Pick a player for every batting and bowling row."
		}
		if !known[b.PlayerID] {
			return "One of the players is not on the squad any more."
		}
		if b.InningsNo < 1 || b.InningsNo > 2 {
			return "Innings must be 1 or 2."
		}
		if neg, big := inRange(b.Maidens, b.RunsConceded, b.Wickets); neg || b.Overs < 0 {
			return "Numbers cannot be negative."
		} else if big || b.Overs > 999 {
			return "One of the numbers is too large."
		}
		if !validOvers(b.Overs) {
			return "Overs: the part after the dot is balls, 0 to 5 (3.4 is 3 overs and 4 balls)."
		}
		k := key{b.PlayerID, b.InningsNo}
		if seen[k] {
			return "A player is listed twice in the bowling of the same innings."
		}
		seen[k] = true
	}
	return ""
}

// validOvers: cricket notation has one digit after the dot and it counts balls, 0 to 5.
func validOvers(o float64) bool {
	tenths := math.Round(o * 10)
	if math.Abs(o*10-tenths) > 1e-6 {
		return false // 3.45 is not an over count
	}
	return int(tenths)%10 <= 5
}
