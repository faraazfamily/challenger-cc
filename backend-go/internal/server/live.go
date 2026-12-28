package server

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
)

// Live score link. The scorer app (public, no login) can put a match "live" so anyone can
// follow it on the club website at /live/<id>.
//
// How it is kept tight:
//   - Without a code anyone gets an "open link": seen only by people who have the link, never
//     listed on the club's site, with limits and a cap of its own.
//   - The admin sets a "live scoring code" (Admin > Club). Only its bcrypt hash is stored.
//     With the code a match is a club match and shows on the home page.
//   - The code is guarded (5 wrong tries per 10 minutes per address, and a cap
//     for liveEveryone together). The answer carries a random token that only that phone keeps;
//     the database stores its SHA-256. Every later push must carry the token.
//   - A push is one small JSON document (at most 64 KB) of a fixed shape. It is decoded into
//     liveSnapshot, every text is cleaned and length-checked, every number range-checked, and
//     what is stored is the cleaned copy, never the bytes that came in.
//   - At most 5 matches are live at once. One with no push for 12 hours counts as ended, and
//     old ones are deleted after 7 days (inside the "start" call: there is no background job).
//
// Every refusal is a fixed English sentence that is also in translations.txt.

const (
	maxLiveBody     = 64 << 10 // one snapshot
	maxLiveStart    = 4 << 10  // the "start" request: code, title, two team names
	maxLiveMatches  = 5
	maxOpenLive     = 40                 // open links, all teams together (also in sp_live_push)
	liveQuietAfter  = 12 * time.Hour     // no push for this long: treated as ended
	liveDeleteAfter = 7 * 24 * time.Hour // deleted when the next live match starts
	minLiveCode     = 6
	maxLiveCode     = 64
	liveCodeCost    = 10 // bcrypt: the code is checked only when a match goes live

	maxLiveName    = 60  // team and player names
	maxLiveTitle   = 130 // "<team> v/s <team>"
	maxLiveHow     = 120 // "c Asad b Hamid"
	maxLiveNote    = 200 // a result typed by hand ("Abandoned: rain")
	maxLiveFormat  = 12
	maxLiveInnings = 4
	maxLiveRows    = 40 // batters, bowlers, fall of wickets in one innings
	maxLiveOver    = 40 // balls of the current over (wides and no-balls make it long)
	maxLiveRecent  = 12
	maxLiveNumber  = 99999
	maxLiveRules   = 8  // local rules that are on in the match
	maxLiveRule    = 80 // "Retire at 30 runs (may bat again at the end)"

	errLiveCode     = "Live scoring is off, or the code is wrong."
	errLiveTooMany  = "Too many tries. Please wait 10 minutes."
	errLiveFull     = "Too many matches are live right now. Stop one first."
	errLiveBad      = "This live score could not be read."
	errLiveBig      = "This live score is too large."
	errLiveOver     = "This live match has ended."
	errLiveToken    = "This phone cannot update that live match."
	errLiveCodeLen  = "The live scoring code needs 6 to 64 letters or numbers."
	errLiveSave     = "Could not save. Please try again."
	errLiveNotFound = "Not found"
)

// ---------------------------------------------------------------- limits per address

// liveLimiter counts events per key inside a time window, in memory (like loginGuard). It
// resets on a server restart, which is fine on this scale.
type liveLimiter struct {
	mu     sync.Mutex
	hits   map[string]*failCount
	max    int
	window time.Duration
	now    func() time.Time
}

func newLiveLimiter(max int, window time.Duration) *liveLimiter {
	return &liveLimiter{hits: map[string]*failCount{}, max: max, window: window, now: time.Now}
}

// full reports whether the key has used up its tries.
func (l *liveLimiter) full(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	f := l.hits[key]
	if f == nil {
		return false
	}
	if l.now().Sub(f.first) > l.window {
		delete(l.hits, key)
		return false
	}
	return f.n >= l.max
}

func (l *liveLimiter) add(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	f := l.hits[key]
	if f == nil || l.now().Sub(f.first) > l.window {
		if len(l.hits) > 10000 { // many addresses must not grow this forever
			l.hits = map[string]*failCount{}
		}
		l.hits[key] = &failCount{n: 1, first: l.now()}
		return
	}
	f.n++
}

// has reports whether the key has counted anything inside the window.
func (l *liveLimiter) has(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	f := l.hits[key]
	return f != nil && l.now().Sub(f.first) <= l.window && f.n > 0
}

// giveBack takes one counted event off again (a try that turned out to be right).
func (l *liveLimiter) giveBack(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if f := l.hits[key]; f != nil && f.n > 0 {
		f.n--
	}
}

// take counts one more event and reports whether it was still allowed.
func (l *liveLimiter) take(key string) bool {
	if l.full(key) {
		return false
	}
	l.add(key)
	return true
}

const liveEveryone = "*" // the key that counts all addresses together

var (
	liveCodeFails    = newLiveLimiter(5, 10*time.Minute)  // wrong codes per address
	liveCodeFailsAll = newLiveLimiter(60, 10*time.Minute) // wrong codes from everywhere: an attacker changing address still stops here
	liveStarts       = newLiveLimiter(10, time.Hour)      // live matches started per address
	liveOpenStarts   = newLiveLimiter(5, time.Hour)       // open links started per address
	liveOpenAll      = newLiveLimiter(100, time.Hour)     // open links started by everyone together
	livePushes       = newLiveLimiter(120, time.Minute)   // pushes per live match
	liveTokenFails   = newLiveLimiter(20, 10*time.Minute) // wrong tokens per address
)

// ---------------------------------------------------------------- code and token

// Compared against when no code is set, so "off" takes as long as "wrong".
var liveDummyHash, _ = bcrypt.GenerateFromPassword([]byte("no-live-code-placeholder"), liveCodeCost)

// cleanLiveCode trims the code the admin typed. "" means: switch live scoring off.
func cleanLiveCode(raw string) (string, bool) {
	code := strings.TrimSpace(raw)
	if code == "" {
		return "", true
	}
	n := utf8.RuneCountInString(code)
	if n < minLiveCode || n > maxLiveCode || len(code) > 72 { // bcrypt only uses the first 72 bytes
		return "", false
	}
	for _, r := range code {
		if r < 0x21 || r == 0x7f { // no spaces or control characters inside
			return "", false
		}
	}
	return code, true
}

// liveCodeOK checks a typed code against the stored hash ("" = no code set = always wrong).
func liveCodeOK(hash, code string) bool {
	code = strings.TrimSpace(code)
	if len(code) > 72 {
		code = code[:72]
	}
	if hash == "" || code == "" {
		_ = bcrypt.CompareHashAndPassword(liveDummyHash, []byte(code))
		return false
	}
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(code)) == nil
}

var liveTokenShape = regexp.MustCompile(`^[0-9a-f]{64}$`)

// newLiveToken makes the secret a phone keeps for one live match: 32 random bytes as hex.
func newLiveToken() (token, hash string, err error) {
	raw := make([]byte, 32)
	if _, err = rand.Read(raw); err != nil {
		return "", "", err
	}
	token = hex.EncodeToString(raw)
	return token, liveTokenHash(token), nil
}

func liveTokenHash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// liveTokenOK compares the token a phone sent with the stored SHA-256 of the real one.
func liveTokenOK(storedHash, token string) bool {
	if storedHash == "" || !liveTokenShape.MatchString(token) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(storedHash), []byte(liveTokenHash(token))) == 1
}

// ---------------------------------------------------------------- the snapshot

// liveSnapshot is everything a phone may send about a match. Names are sent as typed; the
// website adds all the words. Unknown fields are refused.
type liveSnapshot struct {
	V       int           `json:"v"`
	Title   string        `json:"title"`
	Teams   []string      `json:"teams"`
	Format  string        `json:"format"`
	Overs   *int          `json:"overs"` // overs per innings; null: no limit
	Bpo     int           `json:"bpo"`   // balls per over
	Status  string        `json:"status"`
	Toss    *liveToss     `json:"toss"`
	Innings []liveInnings `json:"innings"`
	Now     *liveNow      `json:"now"`
	Result  *liveResult   `json:"result"`
	// Local rules that are on (street / club cricket), as short English names. The scorer leaves
	// the field out for a match without any, and so does the stored copy.
	Rules []string `json:"rules,omitempty"`
}

type liveToss struct {
	Winner  int    `json:"winner"`
	Elected string `json:"elected"`
}

type liveInnings struct {
	Team     int        `json:"team"`
	No       int        `json:"no"` // this side's 1st or 2nd innings
	Runs     int        `json:"runs"`
	Wkts     int        `json:"wkts"`
	Balls    int        `json:"balls"` // legal balls bowled
	Overs    string     `json:"overs"` // cricket notation: "3.4"
	Declared bool       `json:"declared"`
	Complete bool       `json:"complete"`
	Extras   liveExtras `json:"extras"`
	Bat      []liveBat  `json:"bat"`
	Dnb      []string   `json:"dnb"`
	Bowl     []liveBowl `json:"bowl"`
	Fow      []liveFow  `json:"fow"`
}

type liveExtras struct {
	Wd  int `json:"wd"`
	Nb  int `json:"nb"`
	B   int `json:"b"`
	Lb  int `json:"lb"`
	Pen int `json:"pen"`
}

type liveBat struct {
	Name   string `json:"name"`
	Runs   int    `json:"runs"`
	Balls  int    `json:"balls"`
	Fours  int    `json:"fours"`
	Sixes  int    `json:"sixes"`
	Status string `json:"status"` // batting | out | retired
	How    string `json:"how"`
}

type liveBowl struct {
	Name    string `json:"name"`
	Overs   string `json:"overs"`
	Balls   int    `json:"balls"`
	Maidens int    `json:"maidens"`
	Runs    int    `json:"runs"`
	Wkts    int    `json:"wkts"`
	Wd      int    `json:"wd"`
	Nb      int    `json:"nb"`
}

type liveFow struct {
	Wkt   int    `json:"wkt"`
	Score int    `json:"score"`
	Name  string `json:"name"`
	Over  string `json:"over"`
}

type liveChip struct {
	T     string `json:"t"`
	Label string `json:"label"`
}

type liveNow struct {
	Target      *int        `json:"target"`
	Need        *int        `json:"need"`
	BallsLeft   *int        `json:"balls_left"`
	Striker     *liveBat    `json:"striker"`
	NonStriker  *liveBat    `json:"non_striker"`
	Bowler      *liveBowl   `json:"bowler"`
	Over        []liveChip  `json:"over"`
	Recent      []liveChip  `json:"recent"`
	LastWicket  *liveWicket `json:"last_wicket"`
	Partnership *livePair   `json:"partnership"`
	FreeHit     bool        `json:"free_hit"`
}

type liveWicket struct {
	Name  string `json:"name"`
	Runs  int    `json:"runs"`
	Balls int    `json:"balls"`
	How   string `json:"how"`
	Score int    `json:"score"`
	Wkt   int    `json:"wkt"`
	Over  string `json:"over"`
}

type livePair struct {
	Runs  int `json:"runs"`
	Balls int `json:"balls"`
}

type liveResult struct {
	Type   string `json:"type"`   // win | tie | draw | noresult
	Winner *int   `json:"winner"` // 0 or 1
	By     string `json:"by"`     // "" | runs | wickets | innings
	N      int    `json:"n"`
	Balls  int    `json:"balls"` // balls left when a chase was won
	Note   string `json:"note"`  // typed by the scorer; shown as it is
}

var (
	liveOvers     = regexp.MustCompile(`^[0-9]{1,4}\.[0-9]$`)
	liveChipLabel = regexp.MustCompile(`^[0-9A-Za-z+•]{1,8}$`)
	liveChipKinds = map[string]bool{"dot": true, "run": true, "four": true, "six": true, "w": true, "x": true}
)

// liveText tidies one text and reports whether it fits. need: it may not be empty.
func liveText(s *string, max int, need bool) bool {
	*s = oneLine(*s)
	n := utf8.RuneCountInString(*s)
	return n <= max && (!need || n > 0)
}

func liveNum(values ...int) bool {
	for _, v := range values {
		if v < 0 || v > maxLiveNumber {
			return false
		}
	}
	return true
}

func liveSide(v int) bool { return v == 0 || v == 1 }

func liveNumPtr(values ...*int) bool {
	for _, v := range values {
		if v != nil && !liveNum(*v) {
			return false
		}
	}
	return true
}

func cleanLiveBat(b *liveBat, card bool) bool {
	if !liveText(&b.Name, maxLiveName, true) || !liveText(&b.How, maxLiveHow, false) || !liveNum(b.Runs, b.Balls, b.Fours, b.Sixes) {
		return false
	}
	if card {
		return b.Status == "batting" || b.Status == "out" || b.Status == "retired"
	}
	b.Status, b.How = "", ""
	return true
}

func cleanLiveBowl(b *liveBowl) bool {
	return liveText(&b.Name, maxLiveName, true) && liveOvers.MatchString(b.Overs) &&
		liveNum(b.Balls, b.Maidens, b.Runs, b.Wkts, b.Wd, b.Nb)
}

func cleanLiveChips(list []liveChip, max int) bool {
	if len(list) > max {
		return false
	}
	for _, c := range list {
		if !liveChipKinds[c.T] || !liveChipLabel.MatchString(c.Label) {
			return false
		}
	}
	return true
}

// cleanLiveTeams checks the two team names of a "start" request or a snapshot.
func cleanLiveTeams(teams []string) ([]string, bool) {
	if len(teams) != 2 {
		return nil, false
	}
	out := []string{teams[0], teams[1]}
	for i := range out {
		if !liveText(&out[i], maxLiveName, true) {
			return nil, false
		}
	}
	return out, true
}

// parseLiveSnapshot reads a pushed snapshot. It returns the cleaned copy (the only thing that
// is stored), or the sentence to send back.
func parseLiveSnapshot(raw []byte) (*liveSnapshot, string) {
	if len(raw) > maxLiveBody {
		return nil, errLiveBig
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	var s liveSnapshot
	if err := dec.Decode(&s); err != nil {
		return nil, errLiveBad
	}
	if _, err := dec.Token(); err != io.EOF { // nothing may follow the document
		return nil, errLiveBad
	}
	if !cleanLiveSnapshot(&s) {
		return nil, errLiveBad
	}
	return &s, ""
}

func cleanLiveSnapshot(s *liveSnapshot) bool {
	if s.V != 1 {
		return false
	}
	teams, ok := cleanLiveTeams(s.Teams)
	if !ok {
		return false
	}
	s.Teams = teams
	if !liveText(&s.Title, maxLiveTitle, false) || !liveText(&s.Format, maxLiveFormat, false) {
		return false
	}
	if s.Title == "" {
		s.Title = teams[0] + " v/s " + teams[1]
	}
	if s.Bpo < 1 || s.Bpo > 10 || (s.Overs != nil && (*s.Overs < 1 || *s.Overs > 1000)) {
		return false
	}
	if s.Status != "live" && s.Status != "break" && s.Status != "done" {
		return false
	}
	if s.Toss != nil && (!liveSide(s.Toss.Winner) || (s.Toss.Elected != "bat" && s.Toss.Elected != "bowl")) {
		return false
	}
	if len(s.Innings) < 1 || len(s.Innings) > maxLiveInnings {
		return false
	}
	if len(s.Rules) > maxLiveRules {
		return false
	}
	for i := range s.Rules {
		if !liveText(&s.Rules[i], maxLiveRule, true) {
			return false
		}
	}
	for i := range s.Innings {
		in := &s.Innings[i]
		if !liveSide(in.Team) || (in.No != 1 && in.No != 2) || !liveOvers.MatchString(in.Overs) ||
			!liveNum(in.Runs, in.Wkts, in.Balls, in.Extras.Wd, in.Extras.Nb, in.Extras.B, in.Extras.Lb, in.Extras.Pen) {
			return false
		}
		if len(in.Bat) > maxLiveRows || len(in.Dnb) > maxLiveRows || len(in.Bowl) > maxLiveRows || len(in.Fow) > maxLiveRows {
			return false
		}
		for k := range in.Bat {
			if !cleanLiveBat(&in.Bat[k], true) {
				return false
			}
		}
		for k := range in.Dnb {
			if !liveText(&in.Dnb[k], maxLiveName, true) {
				return false
			}
		}
		for k := range in.Bowl {
			if !cleanLiveBowl(&in.Bowl[k]) {
				return false
			}
		}
		for k := range in.Fow {
			f := &in.Fow[k]
			if !liveText(&f.Name, maxLiveName, true) || !liveOvers.MatchString(f.Over) || !liveNum(f.Wkt, f.Score) {
				return false
			}
		}
		// empty lists are stored as [], never null, so the website can loop without checking
		if in.Bat == nil {
			in.Bat = []liveBat{}
		}
		if in.Dnb == nil {
			in.Dnb = []string{}
		}
		if in.Bowl == nil {
			in.Bowl = []liveBowl{}
		}
		if in.Fow == nil {
			in.Fow = []liveFow{}
		}
	}
	if n := s.Now; n != nil {
		if !liveNumPtr(n.Target, n.Need, n.BallsLeft) || !cleanLiveChips(n.Over, maxLiveOver) || !cleanLiveChips(n.Recent, maxLiveRecent) {
			return false
		}
		for _, b := range []*liveBat{n.Striker, n.NonStriker} {
			if b != nil && !cleanLiveBat(b, false) {
				return false
			}
		}
		if n.Bowler != nil && !cleanLiveBowl(n.Bowler) {
			return false
		}
		if w := n.LastWicket; w != nil {
			if !liveText(&w.Name, maxLiveName, true) || !liveText(&w.How, maxLiveHow, false) ||
				!liveOvers.MatchString(w.Over) || !liveNum(w.Runs, w.Balls, w.Score, w.Wkt) {
				return false
			}
		}
		if n.Partnership != nil && !liveNum(n.Partnership.Runs, n.Partnership.Balls) {
			return false
		}
		if n.Over == nil {
			n.Over = []liveChip{}
		}
		if n.Recent == nil {
			n.Recent = []liveChip{}
		}
	}
	if r := s.Result; r != nil {
		if r.Type != "win" && r.Type != "tie" && r.Type != "draw" && r.Type != "noresult" {
			return false
		}
		if r.By != "" && r.By != "runs" && r.By != "wickets" && r.By != "innings" {
			return false
		}
		if (r.Winner != nil && !liveSide(*r.Winner)) || (r.Type == "win") != (r.Winner != nil) {
			return false
		}
		if !liveNum(r.N, r.Balls) || !liveText(&r.Note, maxLiveNote, false) {
			return false
		}
	}
	return true
}

// ---------------------------------------------------------------- stored rows

type liveFeed struct {
	ID        int
	TokenHash string
	Title     string
	TeamA     string
	TeamB     string
	Snapshot  sql.NullString
	Ended     bool
	Rev       int
	CreatedAt time.Time
	PushedAt  time.Time
	EndedAt   sql.NullTime
}

// liveFeedState says what visitors see: "live", or "ended" (stopped, finished, or quiet for
// 12 hours).
func liveFeedState(ended bool, pushedAt, now time.Time) string {
	if ended || now.Sub(pushedAt) > liveQuietAfter {
		return "ended"
	}
	return "live"
}

func liveStamp(t time.Time) string { return t.UTC().Format(time.RFC3339) }

// scores gives "<runs>/<wickets>" texts per team for the small list, from the stored snapshot.
func (f *liveFeed) summary(now time.Time) gin.H {
	out := gin.H{
		"id": f.ID, "title": f.Title, "teams": []string{f.TeamA, f.TeamB},
		"state": liveFeedState(f.Ended, f.PushedAt, now), "started_at": liveStamp(f.CreatedAt), "updated_at": liveStamp(f.PushedAt),
		"scores": []string{"", ""}, "overs": "", "batting": nil,
	}
	var s liveSnapshot
	if !f.Snapshot.Valid || json.Unmarshal([]byte(f.Snapshot.String), &s) != nil || len(s.Innings) == 0 {
		return out
	}
	scores := []string{"", ""}
	for _, in := range s.Innings {
		if !liveSide(in.Team) {
			continue
		}
		text := strconv.Itoa(in.Runs) + "/" + strconv.Itoa(in.Wkts)
		if in.Declared {
			text += "d"
		}
		if scores[in.Team] != "" {
			text = scores[in.Team] + " & " + text
		}
		scores[in.Team] = text
	}
	last := s.Innings[len(s.Innings)-1]
	out["scores"], out["overs"], out["batting"] = scores, last.Overs, last.Team
	return out
}

func scanLiveFeed(row interface{ Scan(...any) error }) (*liveFeed, error) {
	var f liveFeed
	err := row.Scan(&f.ID, &f.TokenHash, &f.Title, &f.TeamA, &f.TeamB, &f.Snapshot, &f.Ended, &f.Rev, &f.CreatedAt, &f.PushedAt, &f.EndedAt)
	return &f, err
}

// A short memory of public reads: a page that many people follow asks every 5 seconds, and the
// database should not be asked once per visitor. Writes through this server clear it.
type liveMemory struct {
	mu    sync.Mutex
	feeds map[int]liveKept
	list  []*liveFeed
	at    time.Time
}

type liveKept struct {
	feed *liveFeed // nil: there is no such match
	at   time.Time
}

const (
	liveFeedFresh = 2 * time.Second
	liveListFresh = 5 * time.Second
)

var liveMem = &liveMemory{feeds: map[int]liveKept{}}

func (m *liveMemory) forget(id int) {
	m.mu.Lock()
	delete(m.feeds, id)
	m.list, m.at = nil, time.Time{}
	m.mu.Unlock()
}

func (m *liveMemory) forgetAll() {
	m.mu.Lock()
	m.feeds = map[int]liveKept{}
	m.list, m.at = nil, time.Time{}
	m.mu.Unlock()
}

// liveFeedByID reads one live match (nil, nil: no such match). fresh skips the short memory.
func (s *Server) liveFeedByID(id int, fresh bool) (*liveFeed, error) {
	if !fresh {
		liveMem.mu.Lock()
		kept, ok := liveMem.feeds[id]
		liveMem.mu.Unlock()
		if ok && time.Since(kept.at) < liveFeedFresh {
			return kept.feed, nil
		}
	}
	f, err := scanLiveFeed(s.DB.QueryRow(`SELECT * FROM fn_live_feed($1)`, id))
	if err == sql.ErrNoRows {
		f, err = nil, nil
	}
	if err != nil {
		return nil, err
	}
	liveMem.mu.Lock()
	if len(liveMem.feeds) > 500 { // unknown ids asked for by a crawler must not pile up
		liveMem.feeds = map[int]liveKept{}
	}
	liveMem.feeds[id] = liveKept{feed: f, at: time.Now()}
	liveMem.mu.Unlock()
	return f, nil
}

// liveFeeds lists matches: only those live now, or (all) every stored one for the admin.
func (s *Server) liveFeeds(all bool) ([]*liveFeed, error) {
	if !all {
		liveMem.mu.Lock()
		list, at := liveMem.list, liveMem.at
		liveMem.mu.Unlock()
		if list != nil && time.Since(at) < liveListFresh {
			return list, nil
		}
	}
	var after interface{}
	if !all {
		after = time.Now().Add(-liveQuietAfter)
	}
	rows, err := s.DB.Query(`SELECT * FROM fn_live_feeds($1)`, after)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []*liveFeed{}
	for rows.Next() {
		f, err := scanLiveFeed(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, f)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if !all {
		liveMem.mu.Lock()
		liveMem.list, liveMem.at = list, time.Now()
		liveMem.mu.Unlock()
	}
	return list, nil
}

func (s *Server) liveCodeHash() (string, error) {
	var hash sql.NullString
	if err := s.DB.QueryRow(`SELECT fn_live_code_hash()`).Scan(&hash); err != nil {
		return "", err
	}
	return hash.String, nil
}

// ---------------------------------------------------------------- public reads

// GET /api/live: the matches that are live now (at most 5, small).
func (s *Server) GetLiveMatches(c *gin.Context) {
	list, err := s.liveFeeds(false)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Request failed"})
		return
	}
	now := time.Now()
	out := []gin.H{}
	for _, f := range list {
		if liveFeedState(f.Ended, f.PushedAt, now) == "live" {
			out = append(out, f.summary(now))
		}
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, out)
}

// GET /api/live/:id: one match with its snapshot. With ?rev=<n> of the copy the page already
// has, an unchanged match answers with a few bytes instead of the whole scorecard.
func (s *Server) GetLiveMatch(c *gin.Context) {
	id, _ := strconv.Atoi(c.Param("id"))
	f, err := s.liveFeedByID(id, false)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Request failed"})
		return
	}
	if f == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": errLiveNotFound})
		return
	}
	c.Header("Cache-Control", "no-store")
	state := liveFeedState(f.Ended, f.PushedAt, time.Now())
	if have := c.Query("rev"); have != "" && have == strconv.Itoa(f.Rev) {
		c.JSON(http.StatusOK, gin.H{"id": f.ID, "rev": f.Rev, "state": state, "unchanged": true})
		return
	}
	var snapshot interface{}
	if f.Snapshot.Valid {
		snapshot = json.RawMessage(f.Snapshot.String)
	}
	ended := interface{}(nil)
	if f.EndedAt.Valid {
		ended = liveStamp(f.EndedAt.Time)
	}
	c.JSON(http.StatusOK, gin.H{
		"id": f.ID, "rev": f.Rev, "state": state, "title": f.Title, "teams": []string{f.TeamA, f.TeamB},
		"started_at": liveStamp(f.CreatedAt), "updated_at": liveStamp(f.PushedAt), "ended_at": ended, "snapshot": snapshot,
	})
}

// ---------------------------------------------------------------- writes from the scorer app

// POST /api/live { code, title, teams: [a, b] } -> { id, token }
// Public, so: small body, the club's code, limits per address, at most 5 live at once.
func (s *Server) StartLiveMatch(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxLiveStart)
	var req struct {
		Code  string   `json:"code"`
		Title string   `json:"title"`
		Teams []string `json:"teams"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": errLiveBad})
		return
	}
	ip := c.ClientIP()
	if strings.TrimSpace(req.Code) == "" {
		if !liveOpenStarts.take(ip) || !liveOpenAll.take(liveEveryone) {
			c.JSON(http.StatusTooManyRequests, gin.H{"error": errLiveTooMany})
			return
		}
		s.createLive(c, req.Title, req.Teams, `CALL sp_live_create_open($1, $2, $3, $4, $5, $6, $7, 0)`, maxOpenLive)
		return
	}
	// The cap for everyone together only stops addresses that already guessed wrong: a scorer
	// with the right code on a clean address always gets a try, whoever else is hammering.
	// Each try is counted BEFORE the slow compare (a burst cannot slip past) and given back when right.
	if (liveCodeFailsAll.full(liveEveryone) && liveCodeFails.has(ip)) || !liveCodeFails.take(ip) {
		c.JSON(http.StatusTooManyRequests, gin.H{"error": errLiveTooMany})
		return
	}
	hash, err := s.liveCodeHash()
	if err != nil {
		liveCodeFails.giveBack(ip)
		c.JSON(http.StatusInternalServerError, gin.H{"error": errLiveSave})
		return
	}
	if !liveCodeOK(hash, req.Code) {
		liveCodeFailsAll.add(liveEveryone)
		c.JSON(http.StatusForbidden, gin.H{"error": errLiveCode}) // the same answer for "off" and "wrong"
		return
	}
	liveCodeFails.giveBack(ip)
	if !liveStarts.take(ip) {
		c.JSON(http.StatusTooManyRequests, gin.H{"error": errLiveTooMany})
		return
	}
	s.createLive(c, req.Title, req.Teams, `CALL sp_live_create($1, $2, $3, $4, $5, $6, $7, 0)`, maxLiveMatches)
}

// createLive checks the names, makes the token and stores the match with one of the two routines.
func (s *Server) createLive(c *gin.Context, title string, names []string, call string, max int) {
	teams, ok := cleanLiveTeams(names)
	if !ok || !liveText(&title, maxLiveTitle, false) {
		c.JSON(http.StatusBadRequest, gin.H{"error": errLiveBad})
		return
	}
	if title == "" {
		title = teams[0] + " v/s " + teams[1]
	}
	token, tokenHash, err := newLiveToken()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errLiveSave})
		return
	}
	now := time.Now()
	var id int
	if err := s.DB.QueryRow(call, tokenHash, title, teams[0], teams[1],
		max, now.Add(-liveQuietAfter), now.Add(-liveDeleteAfter)).Scan(&id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errLiveSave})
		return
	}
	if id == 0 {
		c.JSON(http.StatusConflict, gin.H{"error": errLiveFull})
		return
	}
	liveMem.forgetAll() // old matches may have been deleted too
	c.JSON(http.StatusCreated, gin.H{"id": id, "token": token})
}

// liveOwner checks the X-Live-Token header against the match. ok=false: already answered.
func (s *Server) liveOwner(c *gin.Context) (id int, tokenHash string, ok bool) {
	id, _ = strconv.Atoi(c.Param("id"))
	ip := c.ClientIP()
	if liveTokenFails.full(ip) {
		c.JSON(http.StatusTooManyRequests, gin.H{"error": errLiveTooMany})
		return 0, "", false
	}
	token := c.GetHeader("X-Live-Token")
	f, err := s.liveFeedByID(id, true)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errLiveSave})
		return 0, "", false
	}
	if f == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": errLiveNotFound})
		return 0, "", false
	}
	if !liveTokenOK(f.TokenHash, token) {
		liveTokenFails.add(ip)
		c.JSON(http.StatusForbidden, gin.H{"error": errLiveToken})
		return 0, "", false
	}
	return id, f.TokenHash, true
}

// PUT /api/live/:id with header X-Live-Token and the snapshot as the body.
func (s *Server) PushLiveMatch(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	id, tokenHash, ok := s.liveOwner(c)
	if !ok {
		return
	}
	if !livePushes.take(strconv.Itoa(id)) {
		c.JSON(http.StatusTooManyRequests, gin.H{"error": errLiveTooMany})
		return
	}
	raw, err := io.ReadAll(io.LimitReader(c.Request.Body, maxLiveBody+1))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": errLiveBad})
		return
	}
	if len(raw) > maxLiveBody {
		c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": errLiveBig})
		return
	}
	snap, problem := parseLiveSnapshot(raw)
	if problem != "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": problem})
		return
	}
	clean, err := json.Marshal(snap)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errLiveSave})
		return
	}
	var result int
	if err := s.DB.QueryRow(`CALL sp_live_push($1, $2, $3, $4, $5, $6, $7, $8, 0)`, id, tokenHash, string(clean),
		snap.Title, snap.Teams[0], snap.Teams[1], maxLiveMatches, time.Now().Add(-liveQuietAfter)).Scan(&result); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errLiveSave})
		return
	}
	liveMem.forget(id)
	switch result {
	case 1:
		c.JSON(http.StatusOK, gin.H{"success": true})
	case 2: // quiet for 12 hours, or live scoring was switched off
		c.JSON(http.StatusGone, gin.H{"error": errLiveOver})
	case 3:
		c.JSON(http.StatusConflict, gin.H{"error": errLiveFull})
	default:
		c.JSON(http.StatusNotFound, gin.H{"error": errLiveNotFound})
	}
}

// POST /api/live/:id/end with header X-Live-Token: the match is finished or was stopped.
func (s *Server) EndLiveMatch(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	id, tokenHash, ok := s.liveOwner(c)
	if !ok {
		return
	}
	var affected int
	if err := s.DB.QueryRow(`CALL sp_live_end($1, $2, 0)`, id, tokenHash).Scan(&affected); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errLiveSave})
		return
	}
	liveMem.forget(id)
	if affected == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": errLiveNotFound})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}

// ---------------------------------------------------------------- admin

// GET /api/live-admin (admin only): is a code set, and every stored live match.
func (s *Server) GetLiveAdmin(c *gin.Context) {
	hash, err := s.liveCodeHash()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Request failed"})
		return
	}
	list, err := s.liveFeeds(true)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Request failed"})
		return
	}
	now := time.Now()
	matches := []gin.H{}
	for _, f := range list {
		matches = append(matches, f.summary(now))
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"code_set": hash != "", "matches": matches})
}

// PUT /api/live-admin/code (admin only) { code }: sets the code; "" switches live scoring off
// and ends every match that is live. The code itself is never stored or sent back.
func (s *Server) SetLiveCode(c *gin.Context) {
	var req struct {
		Code string `json:"code"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": errLiveCodeLen})
		return
	}
	code, ok := cleanLiveCode(req.Code)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": errLiveCodeLen})
		return
	}
	var hash interface{}
	if code != "" {
		made, err := bcrypt.GenerateFromPassword([]byte(code), liveCodeCost)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": errLiveSave})
			return
		}
		hash = string(made)
	}
	if _, err := s.DB.Exec(`CALL sp_live_code_set($1)`, hash); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errLiveSave})
		return
	}
	liveMem.forgetAll()
	c.JSON(http.StatusOK, gin.H{"code_set": code != ""})
}

// DELETE /api/live/:id (admin only): takes a live match off the website at once.
func (s *Server) DeleteLiveMatch(c *gin.Context) {
	id, _ := strconv.Atoi(c.Param("id"))
	var affected int
	if err := s.DB.QueryRow(`CALL sp_live_delete($1, 0)`, id).Scan(&affected); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": errLiveSave})
		return
	}
	liveMem.forget(id)
	if affected == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": errLiveNotFound})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}
