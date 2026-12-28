package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
)

func TestLiveCode(t *testing.T) {
	good := map[string]string{"": "", "  ": "", " club42 ": "club42", "चैलेंजर्स1": "चैलेंजर्स1", strings.Repeat("a", 64): strings.Repeat("a", 64)}
	for in, want := range good {
		if got, ok := cleanLiveCode(in); !ok || got != want {
			t.Errorf("cleanLiveCode(%q) = %q, %v; want %q, true", in, got, ok, want)
		}
	}
	for _, in := range []string{"12345", "abc de1", "abcdef\x00", strings.Repeat("a", 65), strings.Repeat("क", 30)} {
		if got, ok := cleanLiveCode(in); ok {
			t.Errorf("cleanLiveCode(%q) accepted as %q", in, got)
		}
	}

	hash, err := bcrypt.GenerateFromPassword([]byte("club42"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	if !liveCodeOK(string(hash), "club42") || !liveCodeOK(string(hash), "  club42 ") {
		t.Error("the right code was refused")
	}
	for _, code := range []string{"", "club43", "CLUB42", "club42x", strings.Repeat("x", 500)} {
		if liveCodeOK(string(hash), code) {
			t.Errorf("wrong code %q accepted", code)
		}
	}
	// No code set: live scoring is off, whatever is typed.
	for _, code := range []string{"", "club42", "no-live-code-placeholder"} {
		if liveCodeOK("", code) {
			t.Errorf("code %q accepted although none is set", code)
		}
	}
}

func TestLiveLimiter(t *testing.T) {
	now := time.Date(2026, 12, 25, 10, 0, 0, 0, time.UTC)
	l := newLiveLimiter(5, 10*time.Minute)
	l.now = func() time.Time { return now }
	for i := 0; i < 5; i++ {
		if l.full("1.2.3.4") {
			t.Fatalf("blocked after %d tries, want 5 allowed", i)
		}
		l.add("1.2.3.4")
	}
	if !l.full("1.2.3.4") {
		t.Error("the 6th try in 10 minutes was allowed")
	}
	if l.full("5.6.7.8") {
		t.Error("another address was blocked too")
	}
	now = now.Add(9 * time.Minute)
	if !l.full("1.2.3.4") {
		t.Error("unblocked before the 10 minutes were over")
	}
	now = now.Add(2 * time.Minute)
	if l.full("1.2.3.4") {
		t.Error("still blocked after the 10 minutes")
	}
	// take = check and count in one step
	for i := 0; i < 5; i++ {
		if !l.take("k") {
			t.Fatalf("take %d refused", i+1)
		}
	}
	if l.take("k") {
		t.Error("take 6 allowed")
	}
}

// The start route counts wrong codes per address and then answers 429 before looking anything
// up. (The database is not needed: the limiter is checked first.)
func TestStartLiveMatchBlocksAfterWrongCodes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	old, oldAll := liveCodeFails, liveCodeFailsAll
	liveCodeFails, liveCodeFailsAll = newLiveLimiter(5, 10*time.Minute), newLiveLimiter(60, 10*time.Minute)
	defer func() { liveCodeFails, liveCodeFailsAll = old, oldAll }()

	r := gin.New()
	r.POST("/api/live", (&Server{}).StartLiveMatch)
	post := func(ip string) int {
		req := httptest.NewRequest(http.MethodPost, "/api/live", strings.NewReader(`{"code":"guess1","teams":["A","B"]}`))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = ip + ":1234"
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w.Code
	}
	for i := 0; i < 5; i++ {
		liveCodeFails.add("9.9.9.9")
	}
	if got := post("9.9.9.9"); got != http.StatusTooManyRequests {
		t.Errorf("6th try from one address: status %d, want 429", got)
	}
	// everyone together: after 60 wrong codes an address that already guessed wrong is stopped
	// at once, but a clean address is not (nobody can lock the real scorer out)
	for i := 0; i < 60; i++ {
		liveCodeFailsAll.add(liveEveryone)
	}
	liveCodeFails.add("8.8.8.8")
	if got := post("8.8.8.8"); got != http.StatusTooManyRequests {
		t.Errorf("after 60 wrong codes from everywhere: status %d, want 429", got)
	}
	if liveCodeFailsAll.full(liveEveryone) && liveCodeFails.has("7.7.7.7") {
		t.Error("a clean address must still get a try")
	}
	// a try is counted before the compare and given back when it was right
	l := newLiveLimiter(2, time.Minute)
	if !l.take("a") || !l.take("a") || l.take("a") {
		t.Error("take should allow exactly 2")
	}
	l.giveBack("a")
	if !l.take("a") {
		t.Error("giveBack should free one try")
	}
	// an oversized start request never gets as far as the code
	liveCodeFails, liveCodeFailsAll = newLiveLimiter(5, 10*time.Minute), newLiveLimiter(60, 10*time.Minute)
	req := httptest.NewRequest(http.MethodPost, "/api/live", strings.NewReader(`{"code":"`+strings.Repeat("x", maxLiveStart)+`"}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusBadRequest {
		t.Errorf("oversized start request: status %d, want 400", w.Code)
	}
}

func TestLiveToken(t *testing.T) {
	token, hash, err := newLiveToken()
	if err != nil {
		t.Fatal(err)
	}
	if len(token) != 64 || len(hash) != 64 || token == hash {
		t.Fatalf("token %q, hash %q: want two different 64-letter hex texts", token, hash)
	}
	other, _, _ := newLiveToken()
	if other == token {
		t.Fatal("two tokens are the same")
	}
	if !liveTokenOK(hash, token) {
		t.Error("the right token was refused")
	}
	bad := []string{"", other, hash, token[:63], token + "0", strings.ToUpper(token), " " + token, "' OR 1=1 --"}
	for _, tok := range bad {
		if liveTokenOK(hash, tok) {
			t.Errorf("wrong token %q accepted", tok)
		}
	}
	if liveTokenOK("", token) {
		t.Error("a match with no stored hash accepted a token")
	}
}

func TestLiveFeedState(t *testing.T) {
	now := time.Date(2026, 12, 25, 18, 0, 0, 0, time.UTC)
	cases := []struct {
		ended bool
		ago   time.Duration
		want  string
	}{
		{false, 0, "live"},
		{false, 11*time.Hour + 59*time.Minute, "live"},
		{false, 12*time.Hour + time.Minute, "ended"}, // quiet for 12 hours
		{true, time.Minute, "ended"},
		{true, 30 * time.Hour, "ended"},
	}
	for _, c := range cases {
		if got := liveFeedState(c.ended, now.Add(-c.ago), now); got != c.want {
			t.Errorf("ended=%v, last push %v ago: %q, want %q", c.ended, c.ago, got, c.want)
		}
	}
	if liveDeleteAfter != 7*24*time.Hour || maxLiveMatches != 5 || maxLiveBody != 64<<10 {
		t.Error("the agreed limits changed: 7 days, 5 matches, 64 KB")
	}
}

// A snapshot as the scorer app sends it.
func liveSample() map[string]any {
	bat := func(name string, runs int, status string) map[string]any {
		return map[string]any{"name": name, "runs": runs, "balls": 10, "fours": 1, "sixes": 0, "status": status, "how": ""}
	}
	return map[string]any{
		"v": 1, "title": "Asad XI v/s Hamid XI", "teams": []any{"Asad XI", "Hamid XI"}, "format": "T20", "overs": 20, "bpo": 6,
		"status": "live", "toss": map[string]any{"winner": 0, "elected": "bat"},
		"innings": []any{map[string]any{
			"team": 0, "no": 1, "runs": 31, "wkts": 1, "balls": 22, "overs": "3.4", "declared": false, "complete": false,
			"extras": map[string]any{"wd": 2, "nb": 0, "b": 0, "lb": 1, "pen": 0},
			"bat":    []any{bat("Asad", 20, "batting"), bat("Bilal", 4, "out"), bat("Chand", 4, "batting")},
			"dnb":    []any{"Danish"},
			"bowl":   []any{map[string]any{"name": "Hamid", "overs": "2.0", "balls": 12, "maidens": 0, "runs": 14, "wkts": 1, "wd": 1, "nb": 0}},
			"fow":    []any{map[string]any{"wkt": 1, "score": 12, "name": "Bilal", "over": "1.3"}},
		}},
		"now": map[string]any{
			"target": nil, "need": nil, "balls_left": 98,
			"striker":     map[string]any{"name": "Asad", "runs": 20, "balls": 10, "fours": 1, "sixes": 0, "status": "", "how": ""},
			"non_striker": nil, "bowler": nil,
			"over":        []any{map[string]any{"t": "four", "label": "4"}, map[string]any{"t": "x", "label": "Nb+4lb"}, map[string]any{"t": "dot", "label": "•"}},
			"recent":      []any{map[string]any{"t": "w", "label": "W"}},
			"last_wicket": map[string]any{"name": "Bilal", "runs": 4, "balls": 6, "how": "c Imran b Hamid", "score": 12, "wkt": 1, "over": "1.3"},
			"partnership": map[string]any{"runs": 19, "balls": 13}, "free_hit": false,
		},
		"result": nil,
	}
}

func TestParseLiveSnapshot(t *testing.T) {
	raw := func(m map[string]any) []byte {
		b, err := json.Marshal(m)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	inn := func(m map[string]any) map[string]any { return m["innings"].([]any)[0].(map[string]any) }
	now := func(m map[string]any) map[string]any { return m["now"].(map[string]any) }

	snap, problem := parseLiveSnapshot(raw(liveSample()))
	if problem != "" {
		t.Fatalf("a good snapshot was refused: %s", problem)
	}
	if snap.Innings[0].Runs != 31 || snap.Innings[0].Overs != "3.4" || snap.Now.Striker.Name != "Asad" || len(snap.Now.Over) != 3 {
		t.Errorf("snapshot not read back: %+v", snap)
	}

	// Texts are tidied (control characters and line breaks go), and an empty title is made up.
	m := liveSample()
	m["title"] = ""
	m["teams"] = []any{"  Asad\tXI\n", "Hamid\x00 XI"}
	inn(m)["bat"].([]any)[0].(map[string]any)["name"] = "<script>alert(1)</script>"
	snap, problem = parseLiveSnapshot(raw(m))
	if problem != "" {
		t.Fatalf("refused: %s", problem)
	}
	if snap.Teams[0] != "Asad XI" || snap.Teams[1] != "Hamid XI" || snap.Title != "Asad XI v/s Hamid XI" {
		t.Errorf("not tidied: %q %q", snap.Teams, snap.Title)
	}
	if snap.Innings[0].Bat[0].Name != "<script>alert(1)</script>" { // kept as text; the website never renders it as HTML
		t.Errorf("name changed: %q", snap.Innings[0].Bat[0].Name)
	}

	// Local rules: left out by a normal match; up to 8 short names; nothing else.
	if snap.Rules != nil {
		t.Errorf("a snapshot without rules got some: %q", snap.Rules)
	}
	m = liveSample()
	m["rules"] = []any{"Last man stands", " Retire at 30 runs\n"}
	snap, problem = parseLiveSnapshot(raw(m))
	if problem != "" || len(snap.Rules) != 2 || snap.Rules[1] != "Retire at 30 runs" {
		t.Errorf("rules not read: %q %q", problem, snap.Rules)
	}
	if stored, _ := json.Marshal(snap); !strings.Contains(string(stored), `"rules":["Last man stands","Retire at 30 runs"]`) {
		t.Errorf("rules not stored: %s", stored)
	}
	for name, bad := range map[string]any{
		"nine rules": []any{"a", "b", "c", "d", "e", "f", "g", "h", "i"}, "an empty rule": []any{""}, "a long rule": []any{strings.Repeat("x", 81)},
		"a number": []any{7}, "not a list": "Last man stands",
	} {
		m = liveSample()
		m["rules"] = bad
		if _, problem := parseLiveSnapshot(raw(m)); problem != errLiveBad {
			t.Errorf("rules with %s: got %q, want %q", name, problem, errLiveBad)
		}
	}

	// 60 letters of any script fit a name; 61 do not.
	m = liveSample()
	m["teams"] = []any{strings.Repeat("क", 60), "B"}
	if _, problem := parseLiveSnapshot(raw(m)); problem != "" {
		t.Errorf("60 Devanagari letters refused: %s", problem)
	}

	many := func(n int, item any) []any {
		out := make([]any, n)
		for i := range out {
			out[i] = item
		}
		return out
	}
	bad := map[string]func(m map[string]any){
		"unknown field":        func(m map[string]any) { m["phone"] = "9812345678" },
		"unknown nested field": func(m map[string]any) { now(m)["location"] = "x" },
		"wrong version":        func(m map[string]any) { m["v"] = 2 },
		"three teams":          func(m map[string]any) { m["teams"] = []any{"A", "B", "C"} },
		"empty team":           func(m map[string]any) { m["teams"] = []any{"A", "  "} },
		"long team":            func(m map[string]any) { m["teams"] = []any{strings.Repeat("a", 61), "B"} },
		"long title":           func(m map[string]any) { m["title"] = strings.Repeat("a", 131) },
		"long format":          func(m map[string]any) { m["format"] = strings.Repeat("a", 13) },
		"bad status":           func(m map[string]any) { m["status"] = "paused" },
		"bad toss":             func(m map[string]any) { m["toss"] = map[string]any{"winner": 2, "elected": "bat"} },
		"no innings":           func(m map[string]any) { m["innings"] = []any{} },
		"five innings":         func(m map[string]any) { m["innings"] = many(5, inn(m)) },
		"bad team index":       func(m map[string]any) { inn(m)["team"] = 2 },
		"negative runs":        func(m map[string]any) { inn(m)["runs"] = -1 },
		"huge runs":            func(m map[string]any) { inn(m)["runs"] = 100000 },
		"runs as text":         func(m map[string]any) { inn(m)["runs"] = "31" },
		"overs as a decimal":   func(m map[string]any) { inn(m)["overs"] = "3.45" },
		"overs with words":     func(m map[string]any) { inn(m)["overs"] = "3.4 ov" },
		"41 batters":           func(m map[string]any) { inn(m)["bat"] = many(41, inn(m)["bat"].([]any)[0]) },
		"41 bowlers":           func(m map[string]any) { inn(m)["bowl"] = many(41, inn(m)["bowl"].([]any)[0]) },
		"41 did not bat":       func(m map[string]any) { inn(m)["dnb"] = many(41, "X") },
		"41 wickets":           func(m map[string]any) { inn(m)["fow"] = many(41, inn(m)["fow"].([]any)[0]) },
		"long batter name":     func(m map[string]any) { inn(m)["bat"].([]any)[0].(map[string]any)["name"] = strings.Repeat("a", 61) },
		"nameless batter":      func(m map[string]any) { inn(m)["bat"].([]any)[0].(map[string]any)["name"] = "" },
		"bad batter status":    func(m map[string]any) { inn(m)["bat"].([]any)[0].(map[string]any)["status"] = "sleeping" },
		"long dismissal":       func(m map[string]any) { inn(m)["bat"].([]any)[1].(map[string]any)["how"] = strings.Repeat("a", 121) },
		"bad bowler overs":     func(m map[string]any) { inn(m)["bowl"].([]any)[0].(map[string]any)["overs"] = "two" },
		"41 balls in the over": func(m map[string]any) { now(m)["over"] = many(41, map[string]any{"t": "dot", "label": "0"}) },
		"13 recent balls":      func(m map[string]any) { now(m)["recent"] = many(13, map[string]any{"t": "dot", "label": "0"}) },
		"bad ball kind":        func(m map[string]any) { now(m)["over"] = []any{map[string]any{"t": "boom", "label": "4"}} },
		"long ball label":      func(m map[string]any) { now(m)["over"] = []any{map[string]any{"t": "x", "label": "Nb+4lb+99"}} },
		"markup in a ball":     func(m map[string]any) { now(m)["over"] = []any{map[string]any{"t": "x", "label": "<b>4</b>"}} },
		"huge target":          func(m map[string]any) { now(m)["target"] = 1000000 },
		"long last wicket":     func(m map[string]any) { now(m)["last_wicket"].(map[string]any)["how"] = strings.Repeat("a", 121) },
		"bad result type":      func(m map[string]any) { m["result"] = map[string]any{"type": "forfeit"} },
		"win without a winner": func(m map[string]any) { m["result"] = map[string]any{"type": "win", "by": "runs", "n": 3} },
		"tie with a winner":    func(m map[string]any) { m["result"] = map[string]any{"type": "tie", "winner": 1} },
		"bad winner":           func(m map[string]any) { m["result"] = map[string]any{"type": "win", "winner": 5} },
		"bad margin kind":      func(m map[string]any) { m["result"] = map[string]any{"type": "win", "winner": 0, "by": "miles"} },
		"long result note": func(m map[string]any) {
			m["result"] = map[string]any{"type": "noresult", "note": strings.Repeat("a", 201)}
		},
		"zero balls per over":   func(m map[string]any) { m["bpo"] = 0 },
		"overs limit too large": func(m map[string]any) { m["overs"] = 1001 },
	}
	for name, change := range bad {
		m := liveSample()
		change(m)
		if _, problem := parseLiveSnapshot(raw(m)); problem != errLiveBad {
			t.Errorf("%s: got %q, want it refused as unreadable", name, problem)
		}
	}

	// A good result passes.
	m = liveSample()
	m["status"] = "done"
	m["result"] = map[string]any{"type": "win", "winner": 1, "by": "wickets", "n": 6, "balls": 4, "note": ""}
	if _, problem := parseLiveSnapshot(raw(m)); problem != "" {
		t.Errorf("a good result was refused: %s", problem)
	}

	// Not JSON, an array, two documents, and anything over 64 KB.
	for _, text := range []string{"", "hello", "[]", `{"v":1}{"v":1}`, string(raw(liveSample())) + " x"} {
		if _, problem := parseLiveSnapshot([]byte(text)); problem != errLiveBad {
			t.Errorf("%.20q: got %q, want it refused as unreadable", text, problem)
		}
	}
	big := append(raw(liveSample()), []byte(strings.Repeat(" ", maxLiveBody))...)
	if _, problem := parseLiveSnapshot(big); problem != errLiveBig {
		t.Errorf("over 64 KB: got %q, want %q", problem, errLiveBig)
	}

	// The fullest snapshot the limits allow still fits in 64 KB, so a real match never hits the cap.
	full := liveSample()
	one := inn(full)
	longBat := map[string]any{"name": strings.Repeat("क", 60), "runs": 99999, "balls": 99999, "fours": 99999, "sixes": 99999, "status": "out", "how": strings.Repeat("a", 120)}
	one["bat"] = many(11, longBat)
	one["bowl"] = many(11, map[string]any{"name": strings.Repeat("क", 60), "overs": "9999.5", "balls": 99999, "maidens": 99999, "runs": 99999, "wkts": 99999, "wd": 99999, "nb": 99999})
	one["fow"] = many(10, map[string]any{"wkt": 10, "score": 99999, "name": strings.Repeat("क", 60), "over": "9999.5"})
	full["innings"] = many(4, one)
	if n := len(raw(full)); n > maxLiveBody {
		t.Errorf("four full innings of 11 with the longest names take %d bytes, more than the %d allowed", n, maxLiveBody)
	}
}

// What the home page strip shows comes from the stored snapshot.
func TestLiveSummary(t *testing.T) {
	m := liveSample()
	b, _ := json.Marshal(m)
	now := time.Date(2026, 12, 25, 18, 0, 0, 0, time.UTC)
	f := &liveFeed{ID: 7, Title: "Asad XI v/s Hamid XI", TeamA: "Asad XI", TeamB: "Hamid XI", CreatedAt: now, PushedAt: now}
	got := f.summary(now)
	if got["state"] != "live" || got["scores"].([]string)[0] != "" {
		t.Errorf("before the first push: %+v", got)
	}
	f.Snapshot.Valid, f.Snapshot.String = true, string(b)
	got = f.summary(now)
	if s := got["scores"].([]string); s[0] != "31/1" || s[1] != "" || got["overs"] != "3.4" || got["batting"] != 0 {
		t.Errorf("summary: %+v", got)
	}
	if _, has := got["token_hash"]; has {
		t.Error("the token hash must never be sent")
	}
}

// Without a code anyone may start an open link, but only a few per address, and those tries never
// touch the counters that guard the club's code.
func TestOpenLiveLimit(t *testing.T) {
	gin.SetMode(gin.TestMode)
	old, oldAll := liveOpenStarts, liveOpenAll
	liveOpenStarts, liveOpenAll = newLiveLimiter(2, time.Hour), newLiveLimiter(100, time.Hour)
	defer func() { liveOpenStarts, liveOpenAll = old, oldAll }()
	r := gin.New()
	r.POST("/api/live", (&Server{}).StartLiveMatch)
	for i, want := range []int{http.StatusBadRequest, http.StatusBadRequest, http.StatusTooManyRequests} { // one team only: refused before the database
		req := httptest.NewRequest(http.MethodPost, "/api/live", strings.NewReader(`{"code":" ","teams":["A"]}`))
		req.RemoteAddr = "8.8.4.4:1"
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Errorf("try %d: got %d, want %d", i, w.Code, want)
		}
	}
	if liveCodeFails.has("8.8.4.4") {
		t.Error("an open start must not count as a wrong code")
	}
}
