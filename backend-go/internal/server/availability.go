package server

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// "Who is coming?": every squad player can say in / not sure / can't come for a fixture
// (a match whose result is still 'Upcoming').
//
// This is a trust-based club tool. Players have no accounts, so the public route lets anyone
// answer for anyone: the worst a visitor can do is flip a team-mate's answer, which the player
// or the admin flips back with one tap. The damage is kept small on purpose:
//   - only three values can ever be stored, and only for players on the squad;
//   - only for a match that is still 'Upcoming' and whose day is not over;
//   - the request body is tiny and every address gets a limited number of changes;
//   - nothing typed by a visitor is stored, so there is no text to abuse.
// Once a fixture becomes a played match (scorecard upload or a result typed in) its answers are
// no longer shown; sp_av_set clears those rows out the next time anyone answers for a fixture.
//
// Every refusal is a fixed English sentence that is also in translations.txt (k_av_err_...).

const (
	avIn    = "in"
	avMaybe = "maybe"
	avOut   = "out"

	maxAvBody = 512 // {"player_id": 123456789, "status": "maybe"} is under 50 bytes
	avMaxHits = 30  // changes one address may send ...
	avWindow  = 10 * time.Minute

	// The server does not know the club's time zone. A match day is treated as over 36 hours
	// after its date began in UTC: by then it has ended everywhere on earth. The website closes
	// the buttons earlier, by the visitor's own clock.
	avDayLength = 36 * time.Hour

	errAvStatus = "Choose one answer: I'm in, Not sure or Can't come."
	errAvPick   = "Pick your name from the squad first."
	errAvPlayer = "This player is not on the squad any more."
	errAvPlayed = "This match has already been played."
	errAvOver   = "This match day is over. Answers are closed."
	errAvLimit  = "Too many changes from this phone. Please wait a few minutes and try again."
	errAvSave   = "Could not save the answer. Please try again."
	errAvMatch  = "Match not found"
)

type avRequest struct {
	PlayerID int    `json:"player_id"`
	Status   string `json:"status"`
}

// avMatch is what the rules need to know about the match.
type avMatch struct {
	Result string
	Date   time.Time // the match day, midnight UTC
}

type avPlayer struct {
	ID     int
	Name   string
	Photo  sql.NullString
	Status string // "" = no answer yet
}

// avDayOver: has the match day ended (see avDayLength)?
func avDayOver(matchDate, now time.Time) bool {
	day := time.Date(matchDate.Year(), matchDate.Month(), matchDate.Day(), 0, 0, 0, 0, time.UTC)
	return !now.UTC().Before(day.Add(avDayLength))
}

// checkAvBody checks what was sent, before the database is asked anything. The admin may also
// send an empty status, which clears the answer. It returns "" when the body is fine.
func checkAvBody(req avRequest, admin bool) string {
	switch req.Status {
	case avIn, avMaybe, avOut:
	case "":
		if !admin {
			return errAvStatus
		}
	default:
		return errAvStatus
	}
	if req.PlayerID <= 0 {
		return errAvPick
	}
	return ""
}

// checkAvMatch decides whether an answer may be saved for this match and player. found is false
// when there is no such match; known holds the ids of the squad. The admin may still correct the
// list after the match day (while the result is awaited), a visitor may not.
// It returns the HTTP status and the sentence to show, or 0 and "" when the answer can be saved.
func checkAvMatch(req avRequest, found bool, m avMatch, known map[int]bool, now time.Time, admin bool) (int, string) {
	if !found {
		return http.StatusNotFound, errAvMatch
	}
	if m.Result != "Upcoming" {
		return http.StatusConflict, errAvPlayed
	}
	if !admin && avDayOver(m.Date, now) {
		return http.StatusConflict, errAvOver
	}
	if !known[req.PlayerID] {
		return http.StatusBadRequest, errAvPlayer
	}
	return 0, ""
}

// ---------------------------------------------------------------- rate limit

// hitLimiter allows each key (an IP address) a fixed number of hits per window. It lives in
// memory and resets on a server restart, which is fine on this scale (see loginGuard).
type hitLimiter struct {
	mu     sync.Mutex
	hits   map[string]*failCount
	max    int
	window time.Duration
	now    func() time.Time
}

func newHitLimiter(max int, window time.Duration) *hitLimiter {
	return &hitLimiter{hits: map[string]*failCount{}, max: max, window: window, now: time.Now}
}

// allow counts one hit and says whether it is still inside the limit.
func (l *hitLimiter) allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	f := l.hits[key]
	if f == nil || now.Sub(f.first) >= l.window {
		if len(l.hits) > 10000 { // many addresses must not grow this forever
			for k, v := range l.hits {
				if now.Sub(v.first) >= l.window {
					delete(l.hits, k)
				}
			}
			if len(l.hits) > 10000 {
				l.hits = map[string]*failCount{}
			}
		}
		l.hits[key] = &failCount{n: 1, first: now}
		return true
	}
	f.n++
	return f.n <= l.max
}

var avGuard = newHitLimiter(avMaxHits, avWindow)

// ---------------------------------------------------------------- reading

func (s *Server) avMatch(id string) (avMatch, bool, error) {
	var m avMatch
	err := s.DB.QueryRow(`SELECT * FROM fn_av_match($1)`, id).Scan(&m.Result, &m.Date)
	if err == sql.ErrNoRows {
		return m, false, nil
	}
	return m, err == nil, err
}

func (s *Server) avSquad(id string) ([]avPlayer, error) {
	rows, err := s.DB.Query(`SELECT * FROM fn_av_list($1)`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	squad := []avPlayer{}
	for rows.Next() {
		var p avPlayer
		if err := rows.Scan(&p.ID, &p.Name, &p.Photo, &p.Status); err != nil {
			return nil, err
		}
		squad = append(squad, p)
	}
	return squad, rows.Err()
}

// avAnswer is the JSON for one match: the squad with each answer, the counts, and whether
// visitors can still answer. A played match shows no answers at all.
func avAnswer(matchID int, m avMatch, squad []avPlayer, now time.Time) gin.H {
	upcoming := m.Result == "Upcoming"
	counts := map[string]int{avIn: 0, avMaybe: 0, avOut: 0, "none": 0}
	players := []gin.H{}
	if upcoming {
		for _, p := range squad {
			if p.Status == "" {
				counts["none"]++
			} else {
				counts[p.Status]++
			}
			players = append(players, gin.H{"id": p.ID, "name": p.Name, "photo_url": nullableString(p.Photo), "status": p.Status})
		}
	}
	return gin.H{
		"match_id": matchID, "upcoming": upcoming, "open": upcoming && !avDayOver(m.Date, now),
		"counts": counts, "players": players,
	}
}

// GET /api/matches/:id/availability (public)
func (s *Server) GetAvailability(c *gin.Context) {
	id := c.Param("id")
	m, found, err := s.avMatch(id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch match"})
		return
	}
	if !found {
		c.JSON(http.StatusNotFound, gin.H{"error": errAvMatch})
		return
	}
	var squad []avPlayer
	if m.Result == "Upcoming" {
		if squad, err = s.avSquad(id); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch players"})
			return
		}
	}
	matchID, _ := strconv.Atoi(id)
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, avAnswer(matchID, m, squad, time.Now()))
}

// GET /api/availability (public): the counts of every fixture still to be played, for the
// "8 in" line on the cards and in the admin list.
func (s *Server) GetAvailabilitySummary(c *gin.Context) {
	rows, err := s.DB.Query(`SELECT * FROM fn_av_summary()`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch matches"})
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var matchID, in, maybe, no, squad int
		if err := rows.Scan(&matchID, &in, &maybe, &no, &squad); err != nil {
			continue
		}
		none := squad - in - maybe - no
		if none < 0 {
			none = 0
		}
		out = append(out, gin.H{"match_id": matchID, avIn: in, avMaybe: maybe, avOut: no, "none": none})
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, out)
}

// ---------------------------------------------------------------- writing

// PUT /api/matches/:id/availability (public) { player_id, status: "in" | "maybe" | "out" }
// No login: see the note at the top of this file.
func (s *Server) SetAvailability(c *gin.Context) {
	if !avGuard.allow(c.ClientIP()) {
		c.Header("Retry-After", strconv.Itoa(int(avWindow.Seconds())))
		c.JSON(http.StatusTooManyRequests, gin.H{"error": errAvLimit})
		return
	}
	s.saveAvailability(c, false)
}

// PUT /api/matches/:id/availability/admin (admin) { player_id, status: "in" | "maybe" | "out" | "" }
// For players who told the admin by phone; an empty status clears the answer.
func (s *Server) AdminSetAvailability(c *gin.Context) {
	s.saveAvailability(c, true)
}

func (s *Server) saveAvailability(c *gin.Context, admin bool) {
	var req avRequest
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxAvBody)
	if err := json.NewDecoder(c.Request.Body).Decode(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": errAvSave})
		return
	}
	if msg := checkAvBody(req, admin); msg != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": msg})
		return
	}

	id := c.Param("id")
	m, found, err := s.avMatch(id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errAvSave})
		return
	}
	var squad []avPlayer
	if found {
		if squad, err = s.avSquad(id); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": errAvSave})
			return
		}
	}
	known := map[int]bool{}
	for _, p := range squad {
		known[p.ID] = true
	}
	if code, msg := checkAvMatch(req, found, m, known, time.Now(), admin); msg != "" {
		c.JSON(code, gin.H{"error": msg})
		return
	}

	var affected int
	if req.Status == "" {
		err = s.DB.QueryRow(`CALL sp_av_clear($1, $2, 0)`, id, req.PlayerID).Scan(&affected)
	} else {
		err = s.DB.QueryRow(`CALL sp_av_set($1, $2, $3, 0)`, id, req.PlayerID, req.Status).Scan(&affected)
		if err == nil && affected == 0 {
			// the match was played, or the player removed, between the check and the save
			c.JSON(http.StatusConflict, gin.H{"error": errAvPlayed})
			return
		}
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errAvSave})
		return
	}
	s.GetAvailability(c)
}
