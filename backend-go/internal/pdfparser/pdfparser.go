package pdfparser

import (
	"bytes"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/ledongthuc/pdf"
)

type BattingRow struct {
	Name       string
	Runs       int
	BallsFaced int
	Fours      int
	Sixes      int
	Innings    int    // the side's 1st or 2nd innings (always 1 outside two-innings matches)
	NotOut     bool   // "not out" or "retired hurt"
	HowOut     string // the dismissal text as printed, "" when the PDF does not give it
	// Glued text cannot tell "Farhanc Ubaidullah b Salman" (Farhan, caught Ubaidullah) from a
	// batsman really called "Marc Khan" who was bowled. Name holds the first reading and
	// GluedName the second; whoever knows the squad picks (see SquadBatsman).
	GluedName string
}

type BowlingRow struct {
	Name         string
	Overs        float64
	Maidens      int
	RunsConceded int
	Wickets      int
	Innings      int
}

type Fixture struct {
	SideA  string
	SideB  string
	ScoreA string
	ScoreB string
	Winner string
}

// Meta is what the top of the scorecard says about the match itself.
type Meta struct {
	Date       string // "2026-11-16", "" when the PDF has no date
	Venue      string
	ResultNote string // the result line, e.g. "Asad won by 20 runs"
	Tied       bool
	Drawn      bool
}

type ParseResult struct {
	RawText          string
	SuggestedBatting []BattingRow
	SuggestedBowling []BowlingRow
	Fixture          Fixture
	Meta             Meta
}

var versusRe = regexp.MustCompile(`([A-Za-z][A-Za-z]*)\s+v/s\s+([A-Za-z][A-Za-z]*)`)
var teamScoreRe = regexp.MustCompile(`([A-Za-z]+)\s*(\d+-\d+)\s*\(([^)]+)\)`)
var chaseWinRe = regexp.MustCompile(`([A-Za-z][A-Za-z]*)\s+need\s+0\s+runs`)

// "Asad won by 12 runs" / "Asad won by 3 wickets": also covers a side that won defending a total.
var wonByRe = regexp.MustCompile(`([A-Za-z][A-Za-z]*)\s+won\s+by\s`)

// "Asad won" on a line of its own: a result the scorer picked by hand.
var teamWonRe = regexp.MustCompile(`(?m)([A-Za-z][A-Za-z]*)[ \t]+won[ \t]*\.?[ \t]*$`)
var dateRe = regexp.MustCompile(`\b(20\d{2}-\d{2}-\d{2})\b`)

// Bowling first: "Name 4.0 0 28 2" or "Name 4 0 28 2 7.00"
var bowlingLine = regexp.MustCompile(`(?i)^([A-Za-z][A-Za-z .'\-]{1,40}?)\s+(\d{1,2}(?:\.\d)?)\s+(\d{1,2})\s+(\d{1,3})\s+(\d{1,2})(?:\s+\d+(?:\.\d+)?){0,3}\s*$`)

// Batting: "Name 45 (32) 4 2" or "Name c Fielder b Bowler 45 32 4 2 140.62"
var battingLine = regexp.MustCompile(`(?i)^([A-Za-z][A-Za-z .'\-]{1,40}?)(?:\s+(?:not out|retired(?: hurt)?|run out|lbw|stumped|st|caught|c|b)\b.*?)?\s+(\d{1,3})\s+\(?(\d{1,3})\)?\s+(\d{1,2})\s+(\d{1,2})(?:\s+\d+(?:\.\d+)?)?\s*$`)

var dismissalCut = regexp.MustCompile(`(?i)\s+(not out|retired(?: hurt)?|run out|lbw|stumped|st|caught|c|b)\b.*$`)

// Parse is a best-effort scorecard reader. Scorer apps (CricHeroes, CricClubs,
// manual scorers) all format PDFs differently, so this does NOT try to be
// 100% automatic — it extracts text and suggests rows that the admin reviews
// and corrects in the UI before anything is saved to the database.
func Parse(fileBytes []byte, size int64) (*ParseResult, error) {
	reader := bytes.NewReader(fileBytes)
	r, err := pdf.NewReader(reader, size)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	for i := 1; i <= r.NumPage(); i++ {
		page := r.Page(i)
		if page.V.IsNull() {
			continue
		}
		text, err := page.GetPlainText(nil)
		if err != nil {
			continue
		}
		buf.WriteString(text)
		buf.WriteString("\n")
	}

	return ParseText(buf.String()), nil
}

// ParseText reads the rows and match details from text already taken out of a scorecard PDF.
func ParseText(rawText string) *ParseResult {
	battingRows, bowlingRows := parseLineFormat(rawText)
	if len(battingRows) == 0 && len(bowlingRows) == 0 {
		battingRows, bowlingRows = parseGlued(rawText)
	}
	if len(battingRows) == 0 && len(bowlingRows) == 0 {
		battingRows, bowlingRows = parseSpacedLines(rawText)
	}

	for i := range battingRows {
		if battingRows[i].Innings < 1 {
			battingRows[i].Innings = 1
		}
	}
	for i := range bowlingRows {
		if bowlingRows[i].Innings < 1 {
			bowlingRows[i].Innings = 1
		}
	}
	return &ParseResult{
		RawText: rawText, SuggestedBatting: battingRows, SuggestedBowling: bowlingRows,
		Fixture: ExtractFixture(rawText), Meta: ExtractMeta(rawText),
	}
}

// ExtractMeta reads the date, ground and result from the lines above the first batting table.
// Every part is optional: a PDF that does not print one simply leaves it empty.
func ExtractMeta(raw string) Meta {
	var meta Meta
	head := raw
	if i := strings.Index(raw, "Batsman"); i >= 0 {
		head = raw[:i]
	}
	if !strings.Contains(head, "\n") {
		// glued text: no separate lines to take a date, ground or result line from
		lower := strings.ToLower(head)
		meta.Tied = strings.Contains(lower, "match tied")
		meta.Drawn = strings.Contains(lower, "match drawn")
		return meta
	}
	for _, rawLine := range strings.Split(head, "\n") {
		line := strings.Join(strings.Fields(rawLine), " ")
		if line == "" {
			continue
		}
		if meta.Date == "" {
			if loc := dateRe.FindStringIndex(line); loc != nil {
				if _, err := time.Parse("2006-01-02", line[loc[0]:loc[1]]); err == nil {
					meta.Date = line[loc[0]:loc[1]]
					// The ground follows the date after a separator ("2026-11-16 · Eidgah");
					// text that runs straight on, like a time of day, is not a ground.
					if rest := strings.TrimSpace(line[loc[1]:]); rest != "" {
						if first := []rune(rest)[0]; !unicode.IsLetter(first) && !unicode.IsDigit(first) {
							meta.Venue = cleanVenue(rest)
						}
					}
					continue
				}
			}
		}
		l := strings.ToLower(line)
		// The result is a line of its own; a typed note that only mentions a tie is not one.
		meta.Tied = meta.Tied || l == "match tied"
		meta.Drawn = meta.Drawn || l == "match drawn"
		if meta.ResultNote == "" && len(line) <= 120 {
			if wonByRe.MatchString(line) || teamWonRe.MatchString(line) || l == "match tied" || l == "match drawn" || l == "no result" {
				meta.ResultNote = line
			}
		}
	}
	return meta
}

// cleanVenue drops the separator in front of the ground's name and anything that is not readable text.
func cleanVenue(s string) string {
	s = strings.TrimLeftFunc(s, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) && r != '(' })
	s = strings.TrimRightFunc(s, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) && r != ')' })
	if s == "" || strings.ContainsRune(s, unicode.ReplacementChar) {
		return ""
	}
	if r := []rune(s); len(r) > 150 {
		s = strings.TrimSpace(string(r[:150]))
	}
	return s
}

// ExtractFixture reads "Ubaidullah v/s Asad" plus each side's total from glued scorecard text.
func ExtractFixture(raw string) Fixture {
	var fix Fixture
	if m := versusRe.FindStringSubmatch(raw); m != nil {
		fix.SideA, fix.SideB = undouble(m[1]), undouble(m[2])
	}
	scores := map[string]string{}
	// A two-innings match (the scorer prints "2nd innings") shows both of a side's scores.
	twoInnings := strings.Contains(raw, "\n2nd innings\n")
	for _, m := range teamScoreRe.FindAllStringSubmatch(raw, -1) {
		team, score := lastCapitalWord(m[1]), m[2]+" ("+m[3]+")"
		if prev := scores[team]; twoInnings && prev != "" && team != "Total" {
			score = prev + " & " + score
		}
		scores[team] = score
	}
	fix.ScoreA = scores[fix.SideA]
	fix.ScoreB = scores[fix.SideB]
	if m := chaseWinRe.FindStringSubmatch(raw); m != nil {
		fix.Winner = undouble(m[1])
	} else if m := wonByRe.FindStringSubmatch(raw); m != nil {
		fix.Winner = undouble(m[1])
	} else if m := teamWonRe.FindStringSubmatch(headOf(raw)); m != nil {
		fix.Winner = m[1]
	}
	return fix
}

// headOf is the text above the first batting table.
func headOf(raw string) string {
	if i := strings.Index(raw, "Batsman"); i >= 0 {
		return raw[:i]
	}
	return raw
}

func lastCapitalWord(letters string) string {
	start := 0
	for i := 0; i < len(letters); i++ {
		if letters[i] >= 'A' && letters[i] <= 'Z' {
			start = i
		}
	}
	if start == 0 && (len(letters) == 0 || letters[0] < 'A' || letters[0] > 'Z') {
		return letters
	}
	return letters[start:]
}

// undouble turns "AsadAsad" into "Asad" when a PDF glues the team name to itself.
func undouble(name string) string {
	if len(name)%2 == 0 {
		half := len(name) / 2
		if name[:half] == name[half:] {
			return name[:half]
		}
	}
	return name
}

// SquadBatsman picks the reading of a batting row that is on the squad. A glued row can be read
// two ways (see BattingRow.GluedName); the full name wins when the squad has it.
func SquadBatsman(row BattingRow, squad []string) (name, how string, ok bool) {
	if row.GluedName != "" {
		if s, matched := SquadName(row.GluedName, squad); matched {
			how = row.HowOut
			if i := strings.LastIndex(how, " b "); i >= 0 {
				how = how[i+1:]
			}
			return s, how, true
		}
	}
	s, matched := SquadName(row.Name, squad)
	return s, row.HowOut, matched
}

// SquadName returns the squad spelling when the scorecard name matches exactly, ignoring case.
func SquadName(name string, squad []string) (string, bool) {
	n := strings.ToLower(strings.TrimSpace(name))
	if n == "" {
		return "", false
	}
	for _, s := range squad {
		if strings.ToLower(strings.TrimSpace(s)) == n {
			return s, true
		}
	}
	return "", false
}

// OurSide is the versus name that is also a squad member. The other name is the opponent.
func OurSide(fix Fixture, squad []string) (ours, opponent string, ok bool) {
	if _, matched := SquadName(fix.SideA, squad); matched {
		return fix.SideA, fix.SideB, fix.SideA != "" && fix.SideB != ""
	}
	if _, matched := SquadName(fix.SideB, squad); matched {
		return fix.SideB, fix.SideA, fix.SideA != "" && fix.SideB != ""
	}
	return "", "", false
}

// This club's scorer prints each batsman's row across three lines — name,
// then how they were dismissed, then "R B 4s 6s SR" — and each bowler on
// a single line ("Name O M R W ER"). Reading that layout directly is far
// more reliable for this app's PDFs than guessing at glued/spaced text.
// The scorer's page footer ("Challengers Scorer - page 1 of 2") lands between two rows when a
// table runs over the page; it is not a batsman.
var pageFooterRe = regexp.MustCompile(`(?i)-\s*page \d+ of \d+$`)

var battingStatLine = regexp.MustCompile(`^(\d{1,3})\s+(\d{1,3})\s+(\d{1,2})\s+(\d{1,2})\s+\d+\.\d{1,2}$`)
var bowlingStatLine = regexp.MustCompile(`(?i)^([A-Za-z][A-Za-z .'\-]{1,40}?)\s+(\d{1,2}\.\d)\s+(\d{1,2})\s+(\d{1,3})\s+(\d{1,2})\s+\d+\.\d{1,2}$`)

func parseLineFormat(rawText string) ([]BattingRow, []BowlingRow) {
	var lines []string
	for _, raw := range strings.Split(rawText, "\n") {
		line := strings.Join(strings.Fields(raw), " ")
		if line != "" {
			lines = append(lines, line)
		}
	}

	var battingRows []BattingRow
	var bowlingRows []BowlingRow
	inBatting, inBowling := false, false
	pendingName, pendingHow := "", ""
	innings := 1 // a two-innings match prints "1st innings" / "2nd innings" above each side's score

	for _, line := range lines {
		if pageFooterRe.MatchString(line) {
			continue
		}
		switch {
		case strings.EqualFold(line, "1st innings"):
			innings, inBatting, inBowling = 1, false, false
			continue
		case strings.EqualFold(line, "2nd innings"):
			innings, inBatting, inBowling = 2, false, false
			continue
		case strings.Contains(line, "Batsman") && strings.HasSuffix(line, "SR"):
			inBatting, inBowling, pendingName, pendingHow = true, false, "", ""
			continue
		case strings.Contains(line, "Bowler") && strings.HasSuffix(line, "ER"):
			inBatting, inBowling = false, true
			continue
		case strings.HasPrefix(line, "Extras"), strings.HasPrefix(line, "Fall of wickets"), strings.HasPrefix(line, "Powered by"):
			inBatting, inBowling = false, false
			continue
		}

		if inBatting {
			if m := battingStatLine.FindStringSubmatch(line); m != nil {
				if pendingName != "" {
					runs, _ := strconv.Atoi(m[1])
					balls, _ := strconv.Atoi(m[2])
					fours, _ := strconv.Atoi(m[3])
					sixes, _ := strconv.Atoi(m[4])
					battingRows = append(battingRows, BattingRow{
						Name: pendingName, Runs: runs, BallsFaced: balls, Fours: fours, Sixes: sixes,
						Innings: innings, NotOut: isNotOut(pendingHow), HowOut: pendingHow,
					})
				}
				pendingName, pendingHow = "", ""
			} else if pendingName == "" {
				// First line after a reset is the player's name.
				pendingName = cleanName(line)
			} else if pendingHow == "" {
				// The line under the name says how the batsman got out, or "not out".
				pendingHow = line
			}
			continue
		}

		if inBowling {
			if m := bowlingStatLine.FindStringSubmatch(line); m != nil {
				overs, _ := strconv.ParseFloat(m[2], 64)
				maidens, _ := strconv.Atoi(m[3])
				conceded, _ := strconv.Atoi(m[4])
				wickets, _ := strconv.Atoi(m[5])
				bowlingRows = append(bowlingRows, BowlingRow{Name: cleanName(m[1]), Overs: overs, Maidens: maidens, RunsConceded: conceded, Wickets: wickets, Innings: innings})
			}
		}
	}
	return battingRows, bowlingRows
}

// A batsman who was not out, went off hurt, or retired at a local run limit ("retired (limit)",
// a street-cricket rule in the scorer app) has not lost his wicket.
func isNotOut(how string) bool {
	h := strings.ToLower(strings.Join(strings.Fields(how), " "))
	return h == "not out" || h == "retired hurt" || h == "retired (limit)"
}

func parseSpacedLines(rawText string) ([]BattingRow, []BowlingRow) {
	lines := strings.Split(rawText, "\n")
	var battingRows []BattingRow
	var bowlingRows []BowlingRow

	for _, raw := range lines {
		line := strings.Join(strings.Fields(raw), " ")
		if line == "" {
			continue
		}
		if m := bowlingLine.FindStringSubmatch(line); m != nil && strings.Contains(m[2], ".") {
			overs, _ := strconv.ParseFloat(m[2], 64)
			maidens, _ := strconv.Atoi(m[3])
			conceded, _ := strconv.Atoi(m[4])
			wickets, _ := strconv.Atoi(m[5])
			bowlingRows = append(bowlingRows, BowlingRow{
				Name: cleanName(m[1]), Overs: overs, Maidens: maidens, RunsConceded: conceded, Wickets: wickets,
			})
			continue
		}
		if m := battingLine.FindStringSubmatch(line); m != nil {
			runs, _ := strconv.Atoi(m[2])
			balls, _ := strconv.Atoi(m[3])
			fours, _ := strconv.Atoi(m[4])
			sixes, _ := strconv.Atoi(m[5])
			if balls > 0 && runs > balls*8 {
				continue
			}
			battingRows = append(battingRows, BattingRow{
				Name: cleanName(m[1]), Runs: runs, BallsFaced: balls, Fours: fours, Sixes: sixes,
			})
			continue
		}
		if m := bowlingLine.FindStringSubmatch(line); m != nil {
			overs, _ := strconv.ParseFloat(m[2], 64)
			maidens, _ := strconv.Atoi(m[3])
			conceded, _ := strconv.Atoi(m[4])
			wickets, _ := strconv.Atoi(m[5])
			bowlingRows = append(bowlingRows, BowlingRow{
				Name: cleanName(m[1]), Overs: overs, Maidens: maidens, RunsConceded: conceded, Wickets: wickets,
			})
		}
	}
	return battingRows, bowlingRows
}

// CricHeroes-style PDFs (TCPDF) glue each cell to the next: "Raziullahb Sahil10190152.63".
func parseGlued(raw string) ([]BattingRow, []BowlingRow) {
	text := strings.ReplaceAll(raw, "\n", "")
	var batting []BattingRow
	var bowling []BowlingRow
	for _, chunk := range sections(text, "BatsmanRB4s6sSR", []string{"Extras", "BowlerOMRWER"}) {
		batting = append(batting, parseBattingChunk(chunk)...)
	}
	for _, chunk := range sections(text, "BowlerOMRWER", []string{"Fall of wickets", "Powered by", "BatsmanRB4s6sSR"}) {
		bowling = append(bowling, parseBowlingChunk(chunk)...)
	}
	return batting, bowling
}

func sections(s, start string, ends []string) []string {
	var out []string
	rest := s
	for {
		i := strings.Index(rest, start)
		if i < 0 {
			break
		}
		rest = rest[i+len(start):]
		end := len(rest)
		for _, e := range ends {
			if j := strings.Index(rest, e); j >= 0 && j < end {
				end = j
			}
		}
		out = append(out, rest[:end])
		rest = rest[end:]
	}
	return out
}

var batRowRe = regexp.MustCompile(`([A-Z][A-Za-z]+(?:\s[A-Z][A-Za-z]+)?)\s*(not out|retired(?: hurt)?|absent|hit wicket|c\s?&\s?b\s+[A-Z][A-Za-z]+|c\s+[A-Z][A-Za-z]+(?:\s[A-Z][A-Za-z]+)?\s+b\s+[A-Z][A-Za-z]+|lbw\s+b\s+[A-Z][A-Za-z]+|run\s*out|st\s+[A-Z][A-Za-z]+(?:\s[A-Z][A-Za-z]+)?\s+b\s+[A-Z][A-Za-z]+|b\s+[A-Z][A-Za-z]+)`)

func parseBattingChunk(chunk string) []BattingRow {
	locs := batRowRe.FindAllStringSubmatchIndex(chunk, -1)
	var rows []BattingRow
	for i, loc := range locs {
		name := chunk[loc[2]:loc[3]]
		end := len(chunk)
		if i+1 < len(locs) {
			end = locs[i+1][0]
		}
		tail := chunk[loc[1]:end]
		runs, balls, fours, sixes, ok := bestBatting(tail)
		if !ok || name == "" {
			continue
		}
		glued := name
		name, how := unglueDismissal(name, chunk[loc[4]:loc[5]])
		if glued == name || !gluedCatchRe.MatchString(glued) {
			glued = ""
		}
		rows = append(rows, BattingRow{Name: name, Runs: runs, BallsFaced: balls, Fours: fours, Sixes: sixes, NotOut: isNotOut(how), HowOut: how, GluedName: glued})
	}
	return rows
}

// Glued text runs the batsman's name into how he got out: "Farhanc Ubaidullah b Salman" is
// Farhan, caught Ubaidullah bowled Salman, but reads as a two-word name bowled by Salman.
// Likewise "Farhanst Ubaidullah b Salman" (stumped) and "Farhanlbw b Salman".
var gluedCatchRe = regexp.MustCompile(`^([A-Z][A-Za-z]*[a-z])(c|st) ([A-Z][A-Za-z]+)$`)

func unglueDismissal(name, how string) (string, string) {
	if !strings.HasPrefix(how, "b ") {
		return name, how
	}
	if m := gluedCatchRe.FindStringSubmatch(name); m != nil {
		return m[1], m[2] + " " + m[3] + " " + how
	}
	if strings.HasSuffix(name, "lbw") && len(name) > 4 {
		return strings.TrimSuffix(name, "lbw"), "lbw " + how
	}
	return name, how
}

var bowlStartRe = regexp.MustCompile(`([A-Z][A-Za-z]+(?:\s[A-Z][A-Za-z]+)?)\s*(\d{1,2}\.\d)`)
var srRe = regexp.MustCompile(`\d+\.\d{2}`)

func parseBowlingChunk(chunk string) []BowlingRow {
	locs := bowlStartRe.FindAllStringSubmatchIndex(chunk, -1)
	var rows []BowlingRow
	for _, loc := range locs {
		name := chunk[loc[2]:loc[3]]
		overs, _ := strconv.ParseFloat(chunk[loc[4]:loc[5]], 64)
		tail := chunk[loc[1]:]
		maidens, runs, wickets, ok := bestBowling(overs, tail)
		if !ok {
			continue
		}
		rows = append(rows, BowlingRow{Name: name, Overs: overs, Maidens: maidens, RunsConceded: runs, Wickets: wickets})
	}
	return rows
}

func bestBatting(tail string) (runs, balls, fours, sixes int, ok bool) {
	best := 1e9
	for _, pair := range rateSplits(tail) {
		r, b, f, s, good := splitBatting(pair.digits, pair.rate)
		if !good {
			continue
		}
		diff := abs(float64(r)/float64(b)*100 - pair.rate)
		if diff < best {
			best = diff
			runs, balls, fours, sixes, ok = r, b, f, s, true
		}
	}
	return
}

func bestBowling(overs float64, tail string) (maidens, runs, wickets int, ok bool) {
	best := 1e9
	for _, pair := range rateSplits(tail) {
		m, r, w, good := splitBowling(overs, pair.digits, pair.rate)
		if !good {
			continue
		}
		perOver := abs(float64(r) - pair.rate*overs)
		balls := int(overs)*6 + int((overs-float64(int(overs)))*10+0.5)
		perBall := perOver
		if balls > 0 {
			perBall = abs(float64(r) - pair.rate*float64(balls)/6)
		}
		diff := perOver
		if perBall < diff {
			diff = perBall
		}
		if diff < best {
			best = diff
			maidens, runs, wickets, ok = m, r, w, true
		}
	}
	return
}

type digitRate struct {
	digits string
	rate   float64
}

func rateSplits(tail string) []digitRate {
	var out []digitRate
	for i := 0; i+2 < len(tail); i++ {
		if tail[i] != '.' || !isDigit(tail[i+1]) || !isDigit(tail[i+2]) {
			continue
		}
		if i+3 < len(tail) && isDigit(tail[i+3]) {
			continue
		}
		for n := 1; n <= 3 && i-n >= 0; n++ {
			if !isDigit(tail[i-n]) {
				break
			}
			prefix := tail[:i-n]
			if !allDigits(prefix) {
				continue
			}
			rate, err := strconv.ParseFloat(tail[i-n:i+3], 64)
			if err != nil {
				continue
			}
			out = append(out, digitRate{digits: prefix, rate: rate})
		}
		break
	}
	return out
}

func isDigit(b byte) bool { return b >= '0' && b <= '9' }

func allDigits(s string) bool {
	if s == "" {
		return true
	}
	for i := 0; i < len(s); i++ {
		if !isDigit(s[i]) {
			return false
		}
	}
	return true
}

func splitBatting(digits string, sr float64) (runs, balls, fours, sixes int, ok bool) {
	for sixLen := 1; sixLen <= 2; sixLen++ {
		for fourLen := 1; fourLen <= 2; fourLen++ {
			if len(digits) < sixLen+fourLen+2 {
				continue
			}
			sixes, _ = strconv.Atoi(digits[len(digits)-sixLen:])
			fours, _ = strconv.Atoi(digits[len(digits)-sixLen-fourLen : len(digits)-sixLen])
			rest := digits[:len(digits)-sixLen-fourLen]
			for i := 1; i < len(rest); i++ {
				runs, _ = strconv.Atoi(rest[:i])
				balls, _ = strconv.Atoi(rest[i:])
				if balls == 0 || balls > 300 || runs > 400 {
					continue
				}
				if abs(float64(runs)/float64(balls)*100-sr) < 0.75 {
					return runs, balls, fours, sixes, true
				}
			}
		}
	}
	return 0, 0, 0, 0, false
}

func splitBowling(overs float64, digits string, econ float64) (maidens, runs, wickets int, ok bool) {
	if overs <= 0 {
		return 0, 0, 0, false
	}
	expected := econ * overs
	for mLen := 1; mLen <= 2; mLen++ {
		for wLen := 1; wLen <= 2; wLen++ {
			if len(digits) <= mLen+wLen {
				continue
			}
			maidens, _ = strconv.Atoi(digits[:mLen])
			wickets, _ = strconv.Atoi(digits[len(digits)-wLen:])
			runs, _ = strconv.Atoi(digits[mLen : len(digits)-wLen])
			if maidens > 20 || wickets > 10 || runs > 120 {
				continue
			}
			balls := int(overs)*6 + int((overs-float64(int(overs)))*10+0.5)
			perOver := abs(float64(runs) - expected)
			perBall := 1e9
			if balls > 0 {
				perBall = abs(float64(runs) - econ*float64(balls)/6)
			}
			if perOver < 0.75 || perBall < 0.75 {
				return maidens, runs, wickets, true
			}
		}
	}
	return 0, 0, 0, false
}

func abs(v float64) float64 {
	if v < 0 {
		return -v
	}
	return v
}

func cleanName(name string) string {
	name = strings.TrimSpace(dismissalCut.ReplaceAllString(name, ""))
	return strings.Trim(name, " .*")
}
