package server

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func avDay(s string) time.Time {
	d, err := time.Parse("2006-01-02", s)
	if err != nil {
		panic(err)
	}
	return d
}

func avAt(s string) time.Time {
	d, err := time.Parse("2006-01-02 15:04", s)
	if err != nil {
		panic(err)
	}
	return d
}

func TestCheckAvBody(t *testing.T) {
	for _, status := range []string{"in", "maybe", "out"} {
		if msg := checkAvBody(avRequest{PlayerID: 3, Status: status}, false); msg != "" {
			t.Errorf("%q refused: %s", status, msg)
		}
	}
	// only these three words, exactly as written
	for _, status := range []string{"", "In", "IN", " in", "yes", "no", "none", "in;drop table", "<b>in</b>", strings.Repeat("x", 100)} {
		if msg := checkAvBody(avRequest{PlayerID: 3, Status: status}, false); msg != errAvStatus {
			t.Errorf("%q: %q, want %q", status, msg, errAvStatus)
		}
	}
	for _, id := range []int{0, -1} {
		if msg := checkAvBody(avRequest{PlayerID: id, Status: "in"}, false); msg != errAvPick {
			t.Errorf("player %d: %q, want %q", id, msg, errAvPick)
		}
	}
	// only the admin can clear an answer; even the admin cannot invent a fourth value
	if msg := checkAvBody(avRequest{PlayerID: 3, Status: ""}, true); msg != "" {
		t.Errorf("admin clear refused: %s", msg)
	}
	if msg := checkAvBody(avRequest{PlayerID: 3, Status: "late"}, true); msg != errAvStatus {
		t.Errorf("admin bad status: %q", msg)
	}
}

func TestCheckAvMatch(t *testing.T) {
	known := map[int]bool{1: true, 2: true}
	fixture := avMatch{Result: "Upcoming", Date: avDay("2026-12-30")}
	before := avAt("2026-12-28 10:00")
	req := avRequest{PlayerID: 1, Status: "in"}

	if code, msg := checkAvMatch(req, true, fixture, known, before, false); code != 0 || msg != "" {
		t.Fatalf("a squad player and a coming fixture: %d %q", code, msg)
	}
	// a change of answer is the same request again with another word
	for _, status := range []string{"out", "maybe", "in"} {
		if _, msg := checkAvMatch(avRequest{PlayerID: 1, Status: status}, true, fixture, known, before, false); msg != "" {
			t.Errorf("change to %q refused: %s", status, msg)
		}
	}

	cases := []struct {
		name  string
		req   avRequest
		found bool
		m     avMatch
		now   time.Time
		admin bool
		code  int
		msg   string
	}{
		{"no such match", req, false, avMatch{}, before, false, http.StatusNotFound, errAvMatch},
		{"unknown player", avRequest{PlayerID: 9, Status: "in"}, true, fixture, before, false, http.StatusBadRequest, errAvPlayer},
		{"played match", req, true, avMatch{Result: "Won", Date: avDay("2026-12-30")}, before, false, http.StatusConflict, errAvPlayed},
		{"no result match", req, true, avMatch{Result: "No Result", Date: avDay("2026-12-30")}, before, false, http.StatusConflict, errAvPlayed},
		{"past match", req, true, fixture, avAt("2027-01-02 09:00"), false, http.StatusConflict, errAvOver},
		{"played wins over past", req, true, avMatch{Result: "Lost", Date: avDay("2026-12-01")}, before, false, http.StatusConflict, errAvPlayed},
		{"admin, played match", req, true, avMatch{Result: "Won", Date: avDay("2026-12-30")}, before, true, http.StatusConflict, errAvPlayed},
		{"admin, unknown player", avRequest{PlayerID: 9, Status: ""}, true, fixture, before, true, http.StatusBadRequest, errAvPlayer},
	}
	for _, c := range cases {
		code, msg := checkAvMatch(c.req, c.found, c.m, known, c.now, c.admin)
		if code != c.code || msg != c.msg {
			t.Errorf("%s: %d %q, want %d %q", c.name, code, msg, c.code, c.msg)
		}
	}

	// the admin may still tidy the list of a fixture whose day has passed (result awaited)
	if code, msg := checkAvMatch(req, true, fixture, known, avAt("2027-01-02 09:00"), true); code != 0 || msg != "" {
		t.Errorf("admin after the match day: %d %q", code, msg)
	}
}

// The match day ends 36 hours after its date began in UTC (it is over everywhere by then).
func TestAvDayOver(t *testing.T) {
	day := avDay("2026-12-30")
	open := []string{"2026-12-01 00:00", "2026-12-30 00:00", "2026-12-30 23:59", "2026-12-31 11:59"}
	for _, now := range open {
		if avDayOver(day, avAt(now)) {
			t.Errorf("%s: closed too early", now)
		}
	}
	for _, now := range []string{"2026-12-31 12:00", "2026-12-31 18:00", "2027-01-05 00:00"} {
		if !avDayOver(day, avAt(now)) {
			t.Errorf("%s: still open", now)
		}
	}
	// 23:30 on the match day in India is 18:00 UTC: still open there
	ist := time.FixedZone("IST", 5*3600+1800)
	if avDayOver(day, time.Date(2026, 12, 30, 23, 30, 0, 0, ist)) {
		t.Error("closed before the match day ended in India")
	}
}

func TestHitLimiter(t *testing.T) {
	clock := avAt("2026-12-25 10:00")
	l := newHitLimiter(30, 10*time.Minute)
	l.now = func() time.Time { return clock }

	for i := 1; i <= 30; i++ {
		if !l.allow("1.1.1.1") {
			t.Fatalf("change %d refused", i)
		}
	}
	if l.allow("1.1.1.1") || l.allow("1.1.1.1") {
		t.Fatal("change 31 allowed")
	}
	if !l.allow("2.2.2.2") {
		t.Fatal("another address is blocked too")
	}
	clock = clock.Add(9 * time.Minute)
	if l.allow("1.1.1.1") {
		t.Fatal("allowed again before the window ended")
	}
	clock = clock.Add(61 * time.Second)
	if !l.allow("1.1.1.1") {
		t.Fatal("still blocked after the window")
	}

	// a flood of addresses does not grow the table forever
	for i := 0; i < 10050; i++ {
		l.allow("flood-" + string(rune('a'+i%26)) + "-" + time.Duration(i).String())
	}
	if len(l.hits) > 10002 {
		t.Fatalf("table grew to %d", len(l.hits))
	}
}

func TestAvAnswer(t *testing.T) {
	squad := []avPlayer{
		{ID: 1, Name: "Asad", Status: "in", Photo: sql.NullString{String: "/uploads/a.jpg", Valid: true}},
		{ID: 2, Name: "Hamid", Status: "in"},
		{ID: 3, Name: "Salman", Status: "maybe"},
		{ID: 4, Name: "Imran", Status: "out"},
		{ID: 5, Name: "Zaid"},
		{ID: 6, Name: "Omar"},
	}
	fixture := avMatch{Result: "Upcoming", Date: avDay("2026-12-30")}
	got := avAnswer(7, fixture, squad, avAt("2026-12-28 10:00"))
	counts := got["counts"].(map[string]int)
	if counts["in"] != 2 || counts["maybe"] != 1 || counts["out"] != 1 || counts["none"] != 2 {
		t.Fatalf("counts = %v", counts)
	}
	players := got["players"].([]gin.H)
	if got["open"] != true || got["upcoming"] != true || got["match_id"] != 7 || len(players) != 6 {
		t.Fatalf("answer = %v", got)
	}
	if players[0]["photo_url"] != "/uploads/a.jpg" || players[1]["photo_url"] != nil || players[4]["status"] != "" {
		t.Fatalf("players = %v", players)
	}

	// the day has passed and the result is awaited: still listed, but closed
	late := avAnswer(7, fixture, squad, avAt("2027-01-03 10:00"))
	if late["open"] != false || late["upcoming"] != true || len(late["players"].([]gin.H)) != 6 {
		t.Fatalf("late = %v", late)
	}

	// a played match shows no answers, even if rows are still in the table
	played := avAnswer(7, avMatch{Result: "Won", Date: avDay("2026-12-30")}, squad, avAt("2026-12-28 10:00"))
	if played["open"] != false || played["upcoming"] != false || len(played["players"].([]gin.H)) != 0 {
		t.Fatalf("played = %v", played)
	}
	if c := played["counts"].(map[string]int); c["in"]+c["maybe"]+c["out"]+c["none"] != 0 {
		t.Fatalf("played counts = %v", c)
	}
}

// Everything refused before the database is asked: these run with no database at all.
func TestSetAvailabilityRefusals(t *testing.T) {
	gin.SetMode(gin.TestMode)
	avGuard = newHitLimiter(avMaxHits, avWindow)
	defer func() { avGuard = newHitLimiter(avMaxHits, avWindow) }()

	s := &Server{}
	r := gin.New()
	r.PUT("/api/matches/:id/availability", s.SetAvailability)
	put := func(body string) (int, string) {
		req := httptest.NewRequest(http.MethodPut, "/api/matches/5/availability", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = "9.9.9.9:1234"
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		var out struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(w.Body.Bytes(), &out)
		return w.Code, out.Error
	}

	cases := []struct {
		body string
		code int
		msg  string
	}{
		{`{"player_id": 3, "status": "yes"}`, http.StatusBadRequest, errAvStatus},
		{`{"player_id": 3, "status": ""}`, http.StatusBadRequest, errAvStatus},
		{`{"player_id": 3}`, http.StatusBadRequest, errAvStatus},
		{`{"status": "in"}`, http.StatusBadRequest, errAvPick},
		{`{"player_id": -4, "status": "in"}`, http.StatusBadRequest, errAvPick},
		{`{"player_id": "3", "status": "in"}`, http.StatusBadRequest, errAvSave},
		{`not json`, http.StatusBadRequest, errAvSave},
		{``, http.StatusBadRequest, errAvSave},
		{`{"player_id": 3, "status": "in", "note": "` + strings.Repeat("a", 2000) + `"}`, http.StatusBadRequest, errAvSave}, // over the size limit
	}
	for _, c := range cases {
		code, msg := put(c.body)
		if code != c.code || msg != c.msg {
			t.Errorf("%.60s: %d %q, want %d %q", c.body, code, msg, c.code, c.msg)
		}
	}

	// the 31st change from one address inside ten minutes is turned away, whatever it says
	for i := len(cases); i < avMaxHits; i++ {
		if code, _ := put(`{"player_id": 3, "status": "yes"}`); code != http.StatusBadRequest {
			t.Fatalf("change %d: %d", i+1, code)
		}
	}
	if code, msg := put(`{"player_id": 3, "status": "yes"}`); code != http.StatusTooManyRequests || msg != errAvLimit {
		t.Fatalf("change 31: %d %q", code, msg)
	}
}
